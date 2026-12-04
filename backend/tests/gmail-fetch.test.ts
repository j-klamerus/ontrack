import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { gmail_v1 } from 'googleapis'
import { fetchEmailsById, isGmailRateLimitError, listRecentEmailIds } from '../src/services/gmail.js'

const message = (id: string) => ({
  data: {
    id,
    payload: { headers: [{ name: 'Subject', value: id }], mimeType: 'text/plain', body: { data: Buffer.from('Body').toString('base64url') } },
  },
})

test('lists only messages labeled as inbox', async () => {
  let request: { userId: string; maxResults: number; q?: string } | undefined
  const gmail = {
    users: {
      messages: {
        list: async (params: { userId: string; maxResults: number; q?: string }) => {
          request = params
          return { data: { messages: [{ id: 'inbox-message' }] } }
        },
      },
    },
  } as unknown as gmail_v1.Gmail

  const ids = await listRecentEmailIds(gmail, 50)

  assert.deepEqual(ids, ['inbox-message'])
  assert.deepEqual(request, { userId: 'me', maxResults: 50, q: 'in:inbox' })
})

test('downloads messages with bounded concurrency, keeps order, and retries a rate-limited fetch', async () => {
  let active = 0
  let peak = 0
  let limited = false
  const retries: string[] = []
  const gmail = {
    users: {
      messages: {
        get: async ({ id }: { id: string }) => {
          active += 1
          peak = Math.max(peak, active)
          await new Promise((resolve) => setTimeout(resolve, 5))
          active -= 1
          if (id === 'm-7' && !limited) {
            limited = true
            throw Object.assign(new Error("Quota exceeded for quota metric 'Total Query Cost'"), { code: 403 })
          }
          return message(id)
        },
      },
    },
  } as unknown as gmail_v1.Gmail

  const ids = Array.from({ length: 40 }, (_, index) => `m-${index}`)
  const emails = await fetchEmailsById(gmail, ids, () => retries.push('retry'))

  assert.deepEqual(emails.map((email) => email.id), ids)
  assert.ok(peak <= 10, `peak concurrency was ${peak}`)
  assert.equal(retries.length, 1)
})

test('only rate-limit failures are treated as retryable Gmail quota errors', () => {
  assert.equal(isGmailRateLimitError({ code: 429 }), true)
  assert.equal(isGmailRateLimitError({ code: 403, message: "Quota exceeded for quota metric 'Total Query Cost'" }), true)
  assert.equal(isGmailRateLimitError({ code: 403, errors: [{ reason: 'userRateLimitExceeded' }] }), true)
  assert.equal(isGmailRateLimitError({ code: 403, message: 'Insufficient Permission' }), false)
  assert.equal(isGmailRateLimitError(new Error('boom')), false)
})
