import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyzeEmails } from '../src/services/gemini.js'

test('uses the default batch size when blank and retries temporary unavailability', async () => {
  const originalFetch = globalThis.fetch
  const originalApiKey = process.env.GEMINI_API_KEY
  const originalModel = process.env.GEMINI_MODEL
  const originalBatchSize = process.env.GEMINI_BATCH_SIZE
  const batchSizes: number[] = []
  let failOnce = true
  process.env.GEMINI_API_KEY = 'test-key'
  process.env.GEMINI_MODEL = 'test-model'
  process.env.GEMINI_BATCH_SIZE = ''
  globalThis.fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as {
      contents: Array<{ parts: Array<{ text: string }> }>
    }
    const prompt = request.contents[0].parts[0].text
    const marker = 'Email data (JSON):\n'
    const emails = JSON.parse(prompt.slice(prompt.lastIndexOf(marker) + marker.length)) as Array<{ id: string }>
    batchSizes.push(emails.length)
    if (failOnce) {
      failOnce = false
      return new Response(JSON.stringify({ error: { status: 'UNAVAILABLE' } }), { status: 503 })
    }
    const analyses = emails.map(({ id }) => ({
      id,
      summary: 'Test summary',
      priority: 'Low',
      important: false,
      spamLikelihood: 0,
      signals: ['General'],
      commitments: []
    }))

    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(analyses) }] } }]
    }), { headers: { 'Content-Type': 'application/json' } })
  }

  try {
    const emails = Array.from({ length: 50 }, (_, index) => ({
      id: `message-${index}`,
      threadId: null,
      sender: 'sender@example.com',
      subject: `Message ${index}`,
      receivedAt: null,
      read: false,
      body: 'Test body'
    }))

    const analyses = await analyzeEmails(emails)

    assert.deepEqual(batchSizes, [10, 10, 10, 10, 10, 10])
    assert.equal(analyses.length, 50)
  } finally {
    globalThis.fetch = originalFetch
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = originalApiKey
    if (originalModel === undefined) delete process.env.GEMINI_MODEL
    else process.env.GEMINI_MODEL = originalModel
    if (originalBatchSize === undefined) delete process.env.GEMINI_BATCH_SIZE
    else process.env.GEMINI_BATCH_SIZE = originalBatchSize
  }
})

test('logs safe diagnostics for invalid or missing Gemini response text', async () => {
  const originalFetch = globalThis.fetch
  const originalError = console.error
  const originalApiKey = process.env.GEMINI_API_KEY
  const originalModel = process.env.GEMINI_MODEL
  const originalBatchSize = process.env.GEMINI_BATCH_SIZE
  const logs: unknown[][] = []
  process.env.GEMINI_API_KEY = 'test-key'
  process.env.GEMINI_MODEL = 'test-model'
  delete process.env.GEMINI_BATCH_SIZE
  console.error = (...args: unknown[]) => { logs.push(args) }
  const email = {
    id: 'message-1',
    threadId: null,
    sender: 'sender@example.com',
    subject: 'Private subject',
    receivedAt: null,
    read: false,
    body: 'Private email body'
  }

  try {
    for (const { text, finishReason, expectedError } of [
      { text: '{"private response":', finishReason: 'MAX_TOKENS', expectedError: /MAX_TOKENS/ },
      { text: undefined, finishReason: 'MAX_TOKENS', expectedError: /MAX_TOKENS/ },
      { text: '{"private response":', finishReason: 'STOP', expectedError: /invalid JSON/ },
      { text: undefined, finishReason: 'SAFETY', expectedError: /no analysis text/ }
    ]) {
      let requestCount = 0
      globalThis.fetch = async () => {
        requestCount += 1
        return new Response(JSON.stringify({
          candidates: [{
            finishReason,
            content: { parts: text === undefined ? [] : [{ text }] }
          }],
          usageMetadata: {
            promptTokenCount: 123,
            candidatesTokenCount: 456,
            thoughtsTokenCount: 789,
            totalTokenCount: 1368,
            unrelated: 'Private metadata'
          }
        }))
      }

      await assert.rejects(analyzeEmails([email]), expectedError)
      assert.equal(requestCount, 1)
    }

    assert.deepEqual(logs, ['MAX_TOKENS', 'MAX_TOKENS', 'STOP', 'SAFETY'].map((finishReason) => [
      'Gemini response diagnostics:',
      {
        batchSize: 1,
        maxOutputTokens: 8192,
        finishReason,
        promptTokenCount: 123,
        candidatesTokenCount: 456,
        thoughtsTokenCount: 789,
        totalTokenCount: 1368
      }
    ]))
  } finally {
    globalThis.fetch = originalFetch
    console.error = originalError
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = originalApiKey
    if (originalModel === undefined) delete process.env.GEMINI_MODEL
    else process.env.GEMINI_MODEL = originalModel
    if (originalBatchSize === undefined) delete process.env.GEMINI_BATCH_SIZE
    else process.env.GEMINI_BATCH_SIZE = originalBatchSize
  }
})

test('splits truncated and invalid batches and preserves the requested email order', async () => {
  const originalFetch = globalThis.fetch
  const originalWarn = console.warn
  const originalError = console.error
  const originalApiKey = process.env.GEMINI_API_KEY
  const originalModel = process.env.GEMINI_MODEL
  const originalBatchSize = process.env.GEMINI_BATCH_SIZE
  const requests: string[][] = []
  process.env.GEMINI_API_KEY = 'test-key'
  process.env.GEMINI_MODEL = 'test-model'
  process.env.GEMINI_BATCH_SIZE = '4'
  console.warn = () => {}
  console.error = () => {}

  globalThis.fetch = async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as {
      contents: Array<{ parts: Array<{ text: string }> }>
    }
    const prompt = request.contents[0].parts[0].text
    const marker = 'Email data (JSON):\n'
    const emails = JSON.parse(prompt.slice(prompt.lastIndexOf(marker) + marker.length)) as Array<{ id: string }>
    requests.push(emails.map((email) => email.id))
    if (emails.length === 4) {
      return new Response(JSON.stringify({
        candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '[]' }] } }]
      }))
    }
    if (emails.length === 2 && emails[0].id === 'message-0') {
      return new Response(JSON.stringify({
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '[' }] } }]
      }))
    }
    const analyses = [...emails].reverse().map(({ id }) => ({
      id,
      summary: 'Test summary',
      priority: 'Low',
      important: false,
      spamLikelihood: 0,
      signals: ['General'],
      commitments: []
    }))
    return new Response(JSON.stringify({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(analyses) }] } }]
    }))
  }

  try {
    const emails = Array.from({ length: 5 }, (_, index) => ({
      id: `message-${index}`,
      threadId: null,
      sender: 'sender@example.com',
      subject: 'Test',
      receivedAt: null,
      read: false,
      body: 'Test'
    }))
    const analyses = await analyzeEmails(emails)
    assert.deepEqual(requests, [
      ['message-0', 'message-1', 'message-2', 'message-3'],
      ['message-0', 'message-1'],
      ['message-0'],
      ['message-1'],
      ['message-2', 'message-3'],
      ['message-4']
    ])
    assert.deepEqual(analyses.map(({ id }) => id), emails.map(({ id }) => id))
  } finally {
    globalThis.fetch = originalFetch
    console.warn = originalWarn
    console.error = originalError
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = originalApiKey
    if (originalModel === undefined) delete process.env.GEMINI_MODEL
    else process.env.GEMINI_MODEL = originalModel
    if (originalBatchSize === undefined) delete process.env.GEMINI_BATCH_SIZE
    else process.env.GEMINI_BATCH_SIZE = originalBatchSize
  }
})

test('rejects invalid batch sizes before sending a request', async () => {
  const originalFetch = globalThis.fetch
  const originalApiKey = process.env.GEMINI_API_KEY
  const originalModel = process.env.GEMINI_MODEL
  const originalBatchSize = process.env.GEMINI_BATCH_SIZE
  process.env.GEMINI_API_KEY = 'test-key'
  process.env.GEMINI_MODEL = 'test-model'
  globalThis.fetch = async () => { throw new Error('Unexpected request') }

  try {
    for (const batchSize of ['0', '-1', '1.5', '9007199254740992']) {
      process.env.GEMINI_BATCH_SIZE = batchSize
      await assert.rejects(analyzeEmails([{
        id: 'message-1',
        threadId: null,
        sender: 'sender@example.com',
        subject: 'Test',
        receivedAt: null,
        read: false,
        body: 'Test'
      }]), /GEMINI_BATCH_SIZE must be a positive whole number/)
    }
  } finally {
    globalThis.fetch = originalFetch
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = originalApiKey
    if (originalModel === undefined) delete process.env.GEMINI_MODEL
    else process.env.GEMINI_MODEL = originalModel
    if (originalBatchSize === undefined) delete process.env.GEMINI_BATCH_SIZE
    else process.env.GEMINI_BATCH_SIZE = originalBatchSize
  }
})
