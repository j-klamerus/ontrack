/**
 * Browser client for authenticated Gmail analysis and archive APIs; validates service
 * responses and adapts saved analysis records to the Inbox's email model.
 */
import { getSupabaseClient } from './supabase'
import { MIN_EMAIL_SCAN_LIMIT, MAX_EMAIL_SCAN_LIMIT } from './emailScanLimit'
import type { EmailSignal, StudentEmail } from '../types/email'
import type { GmailScanSummary } from '../types/gmailScanSummary'

export type GmailAnalysis = {
  id: string
  threadId: string | null
  sender: string
  subject: string
  receivedAt: string | null
  read: boolean
  body: string
  summary: string
  priority: 'High' | 'Medium' | 'Low'
  important: boolean
  spamLikelihood: number
  signals: Array<'Assignment' | 'Deadline' | 'Exam' | 'Meeting' | 'Appointment' | 'General'>
  commitments: Array<{ title: string; dueAt: string; confidence: number; details?: string }>
  events?: Array<{
    title: string
    date: string
    time: string
    course: string
    category: 'Exam' | 'Meeting' | 'Appointment' | 'Other'
    description: string
  }>
}

export type GmailAnalysisProgress = {
  completed: number
  total: number
}

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '')

/** Hash a Gmail ID into a stable positive numeric Inbox ID. */
export function getStableGmailNumericId(value: string): number {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16777619)
  }
  return 1_000_000_000 + (hash >>> 0)
}

/** Add the current Supabase bearer token to a backend request. */
async function authenticatedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const { data: { session } } = await getSupabaseClient().auth.getSession()
  if (!session?.access_token) throw new Error('Sign in before connecting Gmail or analyzing email.')

  return fetch(`${apiBaseUrl}${path}`, {
    ...init,
    headers: {
      ...init.headers,
      Authorization: `Bearer ${session.access_token}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  })
}

/** Parse a JSON response and convert backend error payloads into thrown errors. */
async function readApiJson(response: Response): Promise<Record<string, unknown>> {
  const value: unknown = await response.json().catch(() => null)
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('The email service returned an unreadable response.')
  }
  const object = value as Record<string, unknown>
  if (!response.ok) {
    throw new Error(typeof object.error === 'string' ? object.error : 'The email service request failed.')
  }
  return object
}

/** Query whether the backend has a stored Gmail connection for the signed-in user. */
export async function getGmailConnectionStatus(): Promise<boolean> {
  const body = await readApiJson(await authenticatedFetch('/api/gmail/status'))
  if (typeof body.connected !== 'boolean') throw new Error('The Gmail connection status was invalid.')
  return body.connected
}

/** Delete the backend's Gmail connection without clearing archived analyses. */
export async function disconnectGmail(): Promise<void> {
  const body = await readApiJson(await authenticatedFetch('/api/gmail/connection', { method: 'DELETE' }))
  if (body.disconnected !== true) throw new Error('The Gmail disconnect response was invalid.')
}

/** Request the backend-generated Google authorization URL for Gmail. */
export async function startGmailConnection(): Promise<string> {
  const body = await readApiJson(await authenticatedFetch('/auth/google/start'))
  if (typeof body.authorizationUrl !== 'string') throw new Error('The Gmail authorization URL was missing.')
  return body.authorizationUrl
}

/** Dashboard counts for the emails currently saved in the inbox. */
export function summarizeGmailAnalyses(analyses: GmailAnalysis[]): GmailScanSummary {
  return {
    totalEmails: analyses.length,
    highPriorityEmails: analyses.filter((analysis) => analysis.priority === 'High').length
  }
}

/** Load and validate this user's saved backend email analyses. */
export async function getSavedGmailAnalyses(): Promise<GmailAnalysis[]> {
  const body = await readApiJson(await authenticatedFetch('/api/emails/archive'))
  if (!Array.isArray(body.emails) || !body.emails.every(isGmailAnalysis)) {
    throw new Error('The saved email archive response was invalid.')
  }
  return body.emails
}

/** Update 1-100 unique archived Gmail IDs and their Gmail read labels. */
export async function setGmailReadStates(ids: string[], read: boolean): Promise<void> {
  if (ids.length < 1 || ids.length > 100 || ids.some((id) => !id) || new Set(ids).size !== ids.length) {
    throw new Error('Provide between 1 and 100 unique Gmail message IDs.')
  }
  const body = await readApiJson(await authenticatedFetch('/api/emails/read-state', {
    method: 'PATCH',
    body: JSON.stringify({ ids, read }),
  }))
  if (body.updated !== ids.length) throw new Error('The email service did not update all read statuses.')
}

/** Permanently delete this user's saved, encrypted email analyses from the backend. */
export async function clearSavedGmailAnalyses(): Promise<void> {
  await readApiJson(await authenticatedFetch('/api/emails/archive', { method: 'DELETE' }))
}

/** Ask the backend to stop this user's running scan; it keeps the batches already finished. */
export async function stopGmailAnalysis(): Promise<void> {
  await readApiJson(await authenticatedFetch('/api/emails/analyze/stop', { method: 'POST' }))
}

/** Run a bounded Gmail scan, preferring the NDJSON stream when progress is requested. */
export async function analyzeGmail(
  maxResults = 20,
  onProgress?: (progress: GmailAnalysisProgress) => void,
  onActivity?: (message: string) => void,
  onStopped?: () => void,
): Promise<GmailAnalysis[]> {
  if (!Number.isInteger(maxResults) || maxResults < MIN_EMAIL_SCAN_LIMIT || maxResults > MAX_EMAIL_SCAN_LIMIT) {
    throw new Error(`Email scan limit must be a whole number from ${MIN_EMAIL_SCAN_LIMIT} to ${MAX_EMAIL_SCAN_LIMIT}.`)
  }

  const response = await authenticatedFetch('/api/emails/analyze', {
    method: 'POST',
    headers: onProgress ? { Accept: 'application/x-ndjson' } : {},
    body: JSON.stringify({ maxResults, ...(onActivity ? { includeActivity: true } : {}) }),
  })

  if (response.ok && onProgress && response.headers.get('content-type')?.includes('application/x-ndjson')) {
    return readGmailAnalysisStream(response, onProgress, onActivity, onStopped)
  }
  const body = await readApiJson(response)
  if (body.stopped === true) onStopped?.()

  if (!Array.isArray(body.emails) || !body.emails.every(isGmailAnalysis)) {
    throw new Error('The email analysis response was invalid.')
  }
  return body.emails
}

/** Consume activity/progress/result events and release the stream reader on completion or error. */
export async function readGmailAnalysisStream(
  response: Response,
  onProgress: (progress: GmailAnalysisProgress) => void,
  onActivity?: (message: string) => void,
  onStopped?: () => void,
): Promise<GmailAnalysis[]> {
  if (!response.body) throw new Error('The email analysis stream was unavailable.')

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let result: GmailAnalysis[] | undefined

  const readEvent = (line: string) => {
    if (!line.trim()) return
    let value: unknown
    try {
      value = JSON.parse(line) as unknown
    } catch {
      throw new Error('The email analysis stream contained invalid data.')
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value) || result) {
      throw new Error('The email analysis stream contained invalid data.')
    }
    const event = value as Record<string, unknown>
    if (event.type === 'error' && typeof event.error === 'string') throw new Error(event.error)
    if (event.type === 'activity' && typeof event.message === 'string' && event.message.length > 0) {
      onActivity?.(event.message)
      return
    }
    if (
      event.type === 'progress' &&
      typeof event.completed === 'number' && Number.isInteger(event.completed) &&
      typeof event.total === 'number' && Number.isInteger(event.total) &&
      event.total > 0 && event.completed >= 0 && event.completed <= event.total
    ) {
      onProgress({ completed: event.completed, total: event.total })
      return
    }
    if (event.type === 'result' && Array.isArray(event.emails) && event.emails.every(isGmailAnalysis)) {
      result = event.emails
      if (event.stopped === true) onStopped?.()
      return
    }
    throw new Error('The email analysis stream contained invalid data.')
  }

  try {
    while (true) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) readEvent(line)
      if (done) break
    }
    readEvent(buffer)
    if (!result) throw new Error('The email analysis stream ended before results were received.')
    return result
  } finally {
    reader.releaseLock()
  }
}

/** Converts Gmail analysis into the existing Inbox model. */
export function toStudentEmails(analyses: GmailAnalysis[]): StudentEmail[] {
  const usedIds = new Set<number>()

  return analyses.map((analysis) => {
    let id = getStableGmailNumericId(analysis.id)
    while (usedIds.has(id)) id += 1
    usedIds.add(id)

    const senderMatch = /^(.*?)\s*<([^<>]+)>$/.exec(analysis.sender.trim())
    const senderAddress = senderMatch?.[2].trim()
    const senderName = senderMatch?.[1].trim().replace(/^"|"$/g, '')
    const body = analysis.body

    return {
      id,
      sender: senderName || senderAddress || analysis.sender,
      email: senderAddress || analysis.sender,
      subject: analysis.subject,
      preview: body.replace(/\s+/g, ' ').trim().slice(0, 160),
      body,
      date: analysis.receivedAt ?? '',
      priority: analysis.priority,
      important: analysis.important,
      read: analysis.read,
      spam: false,
      signals: analysis.signals.map((signal): EmailSignal => signal === 'General' ? 'Other' : signal),
      summary: analysis.summary,
      source: 'gmail',
      gmailAnalysis: {
        spamLikelihood: analysis.spamLikelihood,
        commitments: analysis.commitments
      }
    }
  })
}

/** Validate the saved/API analysis shape before it reaches Inbox components. */
function isGmailAnalysis(value: unknown): value is GmailAnalysis {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const email = value as Record<string, unknown>
  const priorities = ['High', 'Medium', 'Low']
  const signals = ['Assignment', 'Deadline', 'Exam', 'Meeting', 'Appointment', 'General']
  return typeof email.id === 'string' &&
    (typeof email.threadId === 'string' || email.threadId === null) &&
    typeof email.sender === 'string' && typeof email.subject === 'string' &&
    (typeof email.receivedAt === 'string' || email.receivedAt === null) &&
    typeof email.read === 'boolean' &&
    typeof email.body === 'string' && typeof email.summary === 'string' &&
    priorities.includes(String(email.priority)) && typeof email.important === 'boolean' &&
    typeof email.spamLikelihood === 'number' && email.spamLikelihood >= 0 && email.spamLikelihood <= 1 &&
    Array.isArray(email.signals) && email.signals.every((signal) => signals.includes(String(signal))) &&
    Array.isArray(email.commitments) && email.commitments.every((item) => {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) return false
      const commitment = item as Record<string, unknown>
      return typeof commitment.title === 'string' && typeof commitment.dueAt === 'string' &&
        typeof commitment.confidence === 'number' && commitment.confidence >= 0 && commitment.confidence <= 1 &&
        (commitment.details === undefined ||
          (typeof commitment.details === 'string' && commitment.details.length <= 500))
    }) &&
    (email.events === undefined || (Array.isArray(email.events) && email.events.every((item) => {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) return false
      const event = item as Record<string, unknown>
      return typeof event.title === 'string' && typeof event.date === 'string' &&
        typeof event.time === 'string' && typeof event.course === 'string' &&
        ['Exam', 'Meeting', 'Appointment', 'Other'].includes(String(event.category)) &&
        typeof event.description === 'string' && event.description.length <= 500
    })))
}
