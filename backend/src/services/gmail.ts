/**
 * Fetches recent Gmail messages, extracts bounded text/plain content, and retries
 * rate-limited message reads while preserving the requested ID order.
 */
import type { gmail_v1 } from 'googleapis'

/** The compact Gmail shape passed to Gemini; it deliberately excludes Gmail's raw API object. */
export type EmailForAnalysis = {
  id: string
  threadId: string | null
  sender: string
  subject: string
  receivedAt: string | null
  read: boolean
  body: string
}

const MAX_BODY_CHARACTERS = 12_000

/** Gmail encodes MIME body data as base64url rather than ordinary base64. */
function decodeBody(data: string): string {
  return Buffer.from(data, 'base64url').toString('utf8')
}

/** Walk multipart messages and prefer text/plain, falling back to stripped text/html. */
function findBody(part: gmail_v1.Schema$MessagePart | undefined): { plain: string; html: string } {
  if (!part) return { plain: '', html: '' }

  const current = part.body?.data
    ? (part.mimeType === 'text/plain'
      ? { plain: decodeBody(part.body.data), html: '' }
      : part.mimeType === 'text/html'
        ? { plain: '', html: decodeBody(part.body.data) }
        : { plain: '', html: '' })
    : { plain: '', html: '' }

  return (part.parts ?? []).reduce(
    (combined, child) => {
      const found = findBody(child)
      return { plain: combined.plain || found.plain, html: combined.html || found.html }
    },
    current,
  )
}

/** Remove script/style markup, tags, and common entities from the HTML fallback body. */
function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

const FETCH_CONCURRENCY = 10
const RETRY_DELAYS_MS = [2000, 5000, 10000]

/** True for Gmail per-user or project quota/rate-limit rejections (HTTP 429, or 403 with a rate-limit reason). */
export function isGmailRateLimitError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const candidate = error as { code?: unknown; status?: unknown; message?: unknown; errors?: unknown; response?: { status?: unknown } }
  const status = Number(candidate.status ?? candidate.code ?? candidate.response?.status)
  if (status === 429) return true
  if (status !== 403) return false
  const reasons = Array.isArray(candidate.errors)
    ? candidate.errors.map((item) => (item as { reason?: unknown })?.reason)
    : []
  return reasons.some((reason) => typeof reason === 'string' && /ratelimit|quota/i.test(reason)) ||
    (typeof candidate.message === 'string' && /quota exceeded|rate limit/i.test(candidate.message))
}

/** Delay a retry and reject early if the optional abort signal fires. */
function wait(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve() }, milliseconds)
    const onAbort = () => { clearTimeout(timer); reject(signal?.reason) }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** List the newest message IDs without downloading any message content. */
export async function listRecentEmailIds(gmail: gmail_v1.Gmail, maxResults: number): Promise<string[]> {
  const listed = await gmail.users.messages.list({ userId: 'me', maxResults, q: 'in:inbox' })
  return (listed.data.messages ?? []).flatMap((message) => message.id ? [message.id] : [])
}

/** Fetch one full message, retrying quota failures before extracting its headers and body. */
async function fetchEmail(gmail: gmail_v1.Gmail, id: string, onRetry?: () => void): Promise<EmailForAnalysis> {
  let response
  for (let attempt = 0; ; attempt += 1) {
    try {
      response = await gmail.users.messages.get({ userId: 'me', id, format: 'full' })
      break
    } catch (error) {
      const retryDelay = RETRY_DELAYS_MS[attempt]
      if (!isGmailRateLimitError(error) || retryDelay === undefined) throw error
      onRetry?.()
      await wait(retryDelay)
    }
  }
  const message = response.data
  const headers = message.payload?.headers ?? []
  const header = (name: string) =>
    headers.find((item) => item.name?.toLowerCase() === name.toLowerCase())?.value ?? ''
  const bodyParts = findBody(message.payload)
  const body = bodyParts.plain || stripHtml(bodyParts.html)

  return {
    id,
    threadId: message.threadId ?? null,
    sender: header('From') || '(unknown sender)',
    subject: header('Subject') || '(no subject)',
    receivedAt: header('Date') || null,
    read: !(message.labelIds ?? []).includes('UNREAD'),
    body: body.slice(0, MAX_BODY_CHARACTERS),
  }
}

/**
 * Download the given messages a few at a time (Gmail throttles bursts), retrying rate-limited
 * requests with a short backoff. Results keep the order of `ids`.
 */
export async function fetchEmailsById(
  gmail: gmail_v1.Gmail,
  ids: string[],
  onRetry?: () => void,
): Promise<EmailForAnalysis[]> {
  const results: EmailForAnalysis[] = new Array(ids.length)
  let next = 0
  const worker = async () => {
    while (next < ids.length) {
      const index = next
      next += 1
      const id = ids[index]
      if (id === undefined) throw new Error('Email scan queue contained a missing Gmail ID.')
      results[index] = await fetchEmail(gmail, id, onRetry)
    }
  }
  await Promise.all(Array.from({ length: Math.min(FETCH_CONCURRENCY, ids.length) }, worker))
  return results
}

