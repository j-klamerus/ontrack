/**
 * Express API entry point for authenticated Gmail workflows, email-rule evaluation,
 * and Google Calendar route registration.
 */
import cors from 'cors'
import 'dotenv/config'
import express, { type NextFunction, type Request, type Response } from 'express'
import { createClient } from '@supabase/supabase-js'
import { google } from 'googleapis'
import { randomUUID } from 'node:crypto'
import { analyzeEmails, ANALYSIS_VERSION } from './services/gemini.js'
import { fetchEmailsById, isGmailRateLimitError, listRecentEmailIds } from './services/gmail.js'
import {
  evaluateEmailRules,
  type EmailPriorityRule,
  type EmailRule,
  type EmailSpamRule,
  type RuleEvaluationEmail,
} from './emailRuleEvaluator.js'
import googleCalendarRouter, { isRevokedGrantError } from './googleCalendar.js'
import { connectionStore, emailArchive } from './connections.js'

const {
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  GOOGLE_REDIRECT_URI,
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  FRONTEND_URL = 'http://localhost:5173',
  PORT = '3000',
} = process.env

const requiredEnvironment = {
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  GOOGLE_REDIRECT_URI,
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  GEMINI_MODEL: process.env.GEMINI_MODEL,
}

for (const [name, value] of Object.entries(requiredEnvironment)) {
  if (!value) {
    throw new Error(`Missing required backend environment variable: ${name}`)
  }
}

const frontendUrl = new URL(FRONTEND_URL)
const allowedFrontendOrigins = new Set([frontendUrl.origin])
if (frontendUrl.hostname === 'localhost') {
  const loopbackFrontendUrl = new URL(frontendUrl)
  loopbackFrontendUrl.hostname = '127.0.0.1'
  allowedFrontendOrigins.add(loopbackFrontendUrl.origin)
} else if (frontendUrl.hostname === '127.0.0.1') {
  const loopbackFrontendUrl = new URL(frontendUrl)
  loopbackFrontendUrl.hostname = 'localhost'
  allowedFrontendOrigins.add(loopbackFrontendUrl.origin)
}

const app = express()
const supabase = createClient(SUPABASE_URL!, SUPABASE_ANON_KEY!)
const googleScopes = ['https://www.googleapis.com/auth/gmail.modify']
const oauthPendingLifetimeMs = 10 * 60 * 1000
const port = Number(PORT)

// Pending OAuth state is process-local; Gmail refresh tokens persist in the encrypted connection store.
const pendingAuthorizations = new Map<string, { userId: string; expiresAt: number }>()

app.use(cors({ origin: [...allowedFrontendOrigins] }))
app.use(express.json({ limit: '1mb' }))
app.use(googleCalendarRouter)

type AuthenticatedRequest = Request & { userId?: string }

/** Verify the Supabase bearer token and attach the verified user ID to the request. */
async function requireSignedInUser(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) {
  const bearerToken = req.header('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!bearerToken) {
    res.status(401).json({ error: 'Sign in before connecting Gmail or analyzing email.' })
    return
  }

  const { data, error } = await supabase.auth.getUser(bearerToken)
  if (error || !data.user) {
    res.status(401).json({ error: 'Your sign-in session is invalid or expired.' })
    return
  }

  req.userId = data.user.id
  next()
}

app.get('/', (_req, res) => {
  res.json({ message: 'On Track backend is running.' })
})

// Validate the scan payload, evaluate its rules, and return backend-defined group ordering.
app.post('/api/email-rules/evaluate', (req, res) => {
  const body: unknown = req.body

  if (
    !isRecord(body) ||
    !Array.isArray(body.emails) ||
    !Array.isArray(body.rules) ||
    (body.priorityRules !== undefined && !Array.isArray(body.priorityRules)) ||
    (body.spamRules !== undefined && !Array.isArray(body.spamRules)) ||
    (body.blockedSenders !== undefined && !Array.isArray(body.blockedSenders))
  ) {
    res.status(400).json({ error: 'Request must include email and category rule arrays, with optional priority, spam rule, and blocked sender arrays.' })
    return
  }

  const priorityRules = Array.isArray(body.priorityRules) ? body.priorityRules : []
  const spamRules = Array.isArray(body.spamRules) ? body.spamRules : []
  const blockedSenders = Array.isArray(body.blockedSenders) ? body.blockedSenders : []
  if (
    body.emails.length > 100 ||
    body.rules.length > 50 ||
    priorityRules.length > 50 ||
    spamRules.length > 50 ||
    blockedSenders.length > 200
  ) {
    res.status(400).json({ error: 'Evaluation supports up to 100 emails, 50 rules per category, priority, or spam group, and 200 blocked senders.' })
    return
  }

  if (
    !body.emails.every(isRuleEvaluationEmail) ||
    !body.rules.every(isEmailRule) ||
    !priorityRules.every(isEmailPriorityRule) ||
    !spamRules.every(isEmailSpamRule) ||
    !blockedSenders.every(isBlockedSender)
  ) {
    res.status(400).json({ error: 'Email, rule, or blocked sender data has an invalid format.' })
    return
  }

  try {
    const results = evaluateEmailRules(body.emails, body.rules, priorityRules, spamRules, blockedSenders)
    res.json({ results })
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Unable to evaluate email rules.'
    })
  }
})

/** Return the verified user's Gmail connection state from encrypted local storage. */
app.get('/api/gmail/status', requireSignedInUser, async (req: AuthenticatedRequest, res) => {
  try {
    res.json({ connected: Boolean(req.userId && await connectionStore.has('gmail', req.userId)) })
  } catch (error) {
    console.error('Gmail connection lookup failed:', error)
    res.status(500).json({ error: 'Unable to check the Gmail connection.' })
  }
})

/** Start Google consent after proving which On Track user initiated it. */
app.get('/auth/google/start', requireSignedInUser, (req: AuthenticatedRequest, res) => {
  const userId = req.userId
  if (!userId) {
    res.status(401).json({ error: 'Sign in before connecting Gmail.' })
    return
  }

  const now = Date.now()
  for (const [state, pending] of pendingAuthorizations) {
    if (pending.expiresAt <= now) pendingAuthorizations.delete(state)
  }

  const state = randomUUID()
  pendingAuthorizations.set(state, { userId, expiresAt: now + oauthPendingLifetimeMs })

  const oauthClient = createOAuthClient()
  const authorizationUrl = oauthClient.generateAuthUrl({
    access_type: 'offline',
    include_granted_scopes: true,
    prompt: 'consent',
    scope: googleScopes,
    state,
  })

  res.json({ authorizationUrl })
})

/** Consume a single-use state before exchanging the Gmail OAuth code. */
app.get('/auth/google/callback', async (req, res) => {
  const { code, state, error } = req.query
  if (error) {
    res.redirect(`${FRONTEND_URL}/?gmail=denied`)
    return
  }
  if (typeof code !== 'string' || typeof state !== 'string') {
    res.status(400).send('Google did not return the expected authorization parameters.')
    return
  }

  const pending = pendingAuthorizations.get(state)
  pendingAuthorizations.delete(state)
  if (!pending || pending.expiresAt <= Date.now()) {
    res.status(400).send('This Gmail authorization request expired. Return to On Track and try again.')
    return
  }

  try {
    const oauthClient = createOAuthClient()
    const { tokens } = await oauthClient.getToken(code)
    const refreshToken = tokens.refresh_token ?? await connectionStore.get('gmail', pending.userId)
    if (!refreshToken) {
      res.status(400).send('Google did not provide offline access. Please reconnect and grant access.')
      return
    }

    await connectionStore.set('gmail', pending.userId, refreshToken)
    res.redirect(`${FRONTEND_URL}/?gmail=connected`)
  } catch (error) {
    console.error('Google OAuth code exchange failed:', error)
    res.status(502).send('Could not complete Gmail authorization. Please try again.')
  }
})

/** Load the signed-in user's encrypted analyzed-email archive without HTTP caching. */
app.get('/api/emails/archive', requireSignedInUser, async (req: AuthenticatedRequest, res) => {
  if (!req.userId) {
    res.status(401).json({ error: 'Sign in to load saved emails.' })
    return
  }
  res.set('Cache-Control', 'no-store')
  try {
    res.json({ emails: await emailArchive.get(req.userId) })
  } catch (error) {
    console.error('Email archive load failed:', error)
    res.status(500).json({ error: 'Unable to load saved emails. Check backend storage and the connection store key.' })
  }
})

/** Update read labels in Gmail and mirror the result into the saved email archive. */
app.patch('/api/emails/read-state', requireSignedInUser, async (req: AuthenticatedRequest, res) => {
  const userId = req.userId
  if (!userId) {
    res.status(401).json({ error: 'Sign in before updating email read status.' })
    return
  }
  res.set('Cache-Control', 'no-store')

  const { ids, read } = req.body ?? {}
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100 ||
      !ids.every((id: unknown) => typeof id === 'string' && id.length > 0 && id.length <= 200) ||
      new Set(ids).size !== ids.length || typeof read !== 'boolean') {
    res.status(400).json({ error: 'Provide between 1 and 100 unique Gmail message IDs and a read status.' })
    return
  }

  try {
    const archivedEmails = await emailArchive.get(userId)
    const archivedIds = new Set(archivedEmails.map((email) => email.id))
    if (!ids.every((id: string) => archivedIds.has(id))) {
      res.status(404).json({ error: 'One or more emails are no longer in the saved inbox.' })
      return
    }

    const refreshToken = await connectionStore.get('gmail', userId)
    if (!refreshToken) {
      res.status(409).json({ error: 'Connect Gmail before updating email read status.' })
      return
    }

    const gmail = createGmailClient(refreshToken)
    await gmail.users.messages.batchModify({
      userId: 'me',
      requestBody: read
        ? { ids, removeLabelIds: ['UNREAD'] }
        : { ids, addLabelIds: ['UNREAD'] }
    })
    const updatedEmails = archivedEmails
      .filter((email) => ids.includes(email.id))
      .map((email) => ({ ...email, read }))
    await emailArchive.merge(userId, updatedEmails)
    res.json({ updated: ids.length })
  } catch (error) {
    console.error('Gmail read status update failed:', error)
    if (isRevokedGrantError(error)) {
      await connectionStore.delete('gmail', userId).catch(() => undefined)
      res.status(401).json({ error: 'Gmail access was revoked or expired. Reconnect Gmail in Settings.' })
      return
    }
    const candidate = error as { code?: unknown; response?: { status?: unknown } }
    if (Number(candidate.code ?? candidate.response?.status) === 403) {
      res.status(403).json({ error: 'Reconnect Gmail in Settings to grant permission to update read status.' })
      return
    }
    res.status(502).json({ error: 'Unable to update Gmail read status.' })
  }
})

const activeEmailScans = new Map<string, AbortController>()

/** Delete the user's Gmail token, refusing while an email scan is active. */
app.delete('/api/gmail/connection', requireSignedInUser, async (req: AuthenticatedRequest, res) => {
  if (!req.userId) {
    res.status(401).json({ error: 'Sign in before disconnecting Gmail.' })
    return
  }
  res.set('Cache-Control', 'no-store')
  if (activeEmailScans.has(req.userId)) {
    res.status(409).json({ error: 'Stop the running scan before disconnecting Gmail.' })
    return
  }
  try {
    await connectionStore.delete('gmail', req.userId)
    res.json({ disconnected: true })
  } catch (error) {
    console.error('Gmail disconnection failed:', error)
    res.status(500).json({ error: 'Unable to disconnect Gmail.' })
  }
})

/** Clear the user's saved analyses, refusing while a scan could write new archive data. */
app.delete('/api/emails/archive', requireSignedInUser, async (req: AuthenticatedRequest, res) => {
  if (!req.userId) {
    res.status(401).json({ error: 'Sign in to clear saved emails.' })
    return
  }
  res.set('Cache-Control', 'no-store')
  if (activeEmailScans.has(req.userId)) {
    res.status(409).json({ error: 'Stop the running scan before clearing saved emails.' })
    return
  }
  try {
    await emailArchive.clear(req.userId)
    res.json({ cleared: true })
  } catch (error) {
    console.error('Email archive clear failed:', error)
    res.status(500).json({ error: 'Unable to clear saved emails. Check backend storage.' })
  }
})

/** Fetch a bounded Gmail batch and return Gemini's structured analysis. */
app.post('/api/emails/analyze', requireSignedInUser, async (req: AuthenticatedRequest, res) => {
  res.set('Cache-Control', 'no-store')
  const userId = req.userId
  if (!userId) {
    res.status(401).json({ error: 'Sign in before analyzing email.' })
    return
  }

  let refreshToken: string | null
  try {
    refreshToken = await connectionStore.get('gmail', userId)
  } catch (error) {
    console.error('Gmail connection lookup failed:', error)
    res.status(500).json({ error: 'Unable to read the Gmail connection.' })
    return
  }
  if (!refreshToken) {
    res.status(409).json({ error: 'Gmail is not connected. Connect Gmail in Settings first.' })
    return
  }

  const requestedLimit = req.body?.maxResults
  const maxResults = requestedLimit === undefined ? 20 : Number(requestedLimit)
  if (!Number.isInteger(maxResults) || maxResults < 10 || maxResults > 100) {
    res.status(400).json({ error: 'maxResults must be an integer from 10 to 100.' })
    return
  }

  if (activeEmailScans.has(userId)) {
    res.status(409).json({ error: 'An email scan is already running. Wait for it to finish or stop it first.' })
    return
  }

  const streamProgress = req.get('accept')?.includes('application/x-ndjson') ?? false
  if (streamProgress) {
    res.set({
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    })
    res.flushHeaders()
  }
  const sendEvent = (event: object) => res.write(`${JSON.stringify(event)}\n`)

  const scan = new AbortController()
  activeEmailScans.set(userId, scan)
  // A closed connection (tab closed, network lost) stops the scan the same way the Stop button does.
  res.on('close', () => {
    if (!res.writableEnded) scan.abort()
  })

  try {
    const gmail = createGmailClient(refreshToken)
    const ids = await listRecentEmailIds(gmail, maxResults)
    // Emails already in the archive keep their saved analysis and are not downloaded again.
    // Emails saved under an older prompt version are analyzed again so they get the current spam scoring.
    const archivedById = new Map((await emailArchive.get(userId))
      .filter((email) => email.analysisVersion === ANALYSIS_VERSION)
      .map((email) => [email.id, email]))
    const onActivity = streamProgress && req.body?.includeActivity === true
      ? (message: string) => { sendEvent({ type: 'activity', message }) }
      : undefined
    const newEmails = await fetchEmailsById(
      gmail,
      ids.filter((id) => !archivedById.has(id)),
      () => onActivity?.('Gmail is rate limiting requests. Waiting a few seconds, then retrying...'),
    )
    const newEmailsById = new Map(newEmails.map((email) => [email.id, email]))
    const analyses = newEmails.length === 0 ? [] : await analyzeEmails(
      newEmails,
      streamProgress ? (progress) => { sendEvent({ type: 'progress', ...progress }) } : undefined,
      onActivity,
      scan.signal,
    )
    const analysisById = new Map(analyses.map((analysis) => [analysis.id, analysis]))
    // A stopped scan keeps every batch that finished; unanalyzed emails are left for the next scan.
    const stopped = scan.signal.aborted && newEmails.some((email) => !analysisById.has(email.id))
    const analyzedEmails = ids.flatMap((id) => {
      const archived = archivedById.get(id)
      if (archived) return [archived]
      const email = newEmailsById.get(id)
      const analysis = analysisById.get(id)
      if (!email || !analysis) {
        if (stopped) return []
        throw new Error('Email analysis is incomplete.')
      }
      return [{ ...email, ...analysis, analysisVersion: ANALYSIS_VERSION }]
    })
    const freshEmails = analyzedEmails.filter((email) => !archivedById.has(email.id))
    if (freshEmails.length > 0) await emailArchive.merge(userId, freshEmails)
    const result = { emails: analyzedEmails, ...(stopped ? { stopped: true } : {}) }
    if (streamProgress) {
      sendEvent({ type: 'result', ...result })
      res.end()
    } else {
      res.json(result)
    }
  } catch (error) {
    console.error('Email analysis failed:', error)
    let message = error instanceof Error ? error.message : 'Could not fetch and analyze Gmail messages.'
    if (isRevokedGrantError(error)) {
      await connectionStore.delete('gmail', userId).catch(() => undefined)
      message = 'Gmail access was revoked or expired. Reconnect Gmail in Settings.'
    } else if (isGmailRateLimitError(error)) {
      message = 'Gmail is rate limiting requests. Wait a minute or two, then scan again. Messages already analyzed are kept.'
    }
    if (streamProgress) {
      sendEvent({ type: 'error', error: message })
      res.end()
    } else {
      res.status(502).json({ error: message })
    }
  } finally {
    if (activeEmailScans.get(userId) === scan) activeEmailScans.delete(userId)
  }
})

/** Ask the signed-in user's running scan to stop after discarding its unfinished batch. */
/** Abort this user's active scan; completed analysis batches remain eligible for saving. */
app.post('/api/emails/analyze/stop', requireSignedInUser, (req: AuthenticatedRequest, res) => {
  res.set('Cache-Control', 'no-store')
  const scan = req.userId ? activeEmailScans.get(req.userId) : undefined
  scan?.abort()
  res.json({ stopping: scan !== undefined })
})

/** Construct the Gmail OAuth client using backend-only credentials. */
function createOAuthClient() {
  return new google.auth.OAuth2(
    GOOGLE_CLIENT_ID!,
    GOOGLE_CLIENT_SECRET!,
    GOOGLE_REDIRECT_URI!,
  )
}

/** Create a Gmail API client authenticated with one user's stored refresh token. */
function createGmailClient(refreshToken: string) {
  const auth = createOAuthClient()
  auth.setCredentials({ refresh_token: refreshToken })
  return google.gmail({ version: 'v1', auth })
}

type JsonRecord = Record<string, unknown>

/** Type guard used to validate untrusted JSON request bodies. */
const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Validate a category rule's field, operator, pattern, and label bounds. */
const isEmailRule = (value: unknown): value is EmailRule =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  value.id.length > 0 &&
  value.id.length <= 100 &&
  typeof value.enabled === 'boolean' &&
  (value.field === 'sender' || value.field === 'email' || value.field === 'subject' || value.field === 'body' || value.field === 'subjectOrBody') &&
  (value.operator === 'contains' || value.operator === 'regex') &&
  typeof value.pattern === 'string' &&
  value.pattern.trim().length > 0 &&
  value.pattern.length <= 200 &&
  typeof value.label === 'string' &&
  value.label.trim().length > 0 &&
  value.label.length <= 60

/** Validate the same matcher fields plus a supported priority value. */
const isEmailPriorityRule = (value: unknown): value is EmailPriorityRule =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  value.id.length > 0 &&
  value.id.length <= 100 &&
  typeof value.enabled === 'boolean' &&
  (value.field === 'sender' || value.field === 'email' || value.field === 'subject' || value.field === 'body' || value.field === 'subjectOrBody') &&
  (value.operator === 'contains' || value.operator === 'regex') &&
  typeof value.pattern === 'string' &&
  value.pattern.trim().length > 0 &&
  value.pattern.length <= 200 &&
  (value.priority === 'High' || value.priority === 'Medium' || value.priority === 'Low')

/** Validate spam matchers before passing them to the rule evaluator. */
const isEmailSpamRule = (value: unknown): value is EmailSpamRule =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  value.id.length > 0 &&
  value.id.length <= 100 &&
  typeof value.enabled === 'boolean' &&
  (value.field === 'sender' || value.field === 'email' || value.field === 'subject' || value.field === 'body' || value.field === 'subjectOrBody') &&
  (value.operator === 'contains' || value.operator === 'regex') &&
  typeof value.pattern === 'string' &&
  value.pattern.trim().length > 0 &&
  value.pattern.length <= 200

/** Require bounded email-address strings for the blocked-sender list. */
const isBlockedSender = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= 320 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())

/** Bound message fields accepted by the unauthenticated rule-evaluation endpoint. */
const isRuleEvaluationEmail = (value: unknown): value is RuleEvaluationEmail =>
  isRecord(value) &&
  typeof value.id === 'number' &&
  Number.isSafeInteger(value.id) &&
  typeof value.sender === 'string' &&
  value.sender.length <= 500 &&
  typeof value.email === 'string' &&
  value.email.length <= 500 &&
  typeof value.subject === 'string' &&
  value.subject.length <= 1000 &&
  typeof value.body === 'string' &&
  value.body.length <= 20000 &&
  typeof value.date === 'string' &&
  value.date.length <= 100

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const message = error instanceof Error ? error.message : 'Unknown server error'
  console.error('Backend request failed:', message)
  res.status(500).json({
    error: 'The backend could not complete the request. Check the backend terminal for details.',
  })
})

app.listen(port, () => {
  console.log(`On Track backend listening on port ${PORT}`)
})
