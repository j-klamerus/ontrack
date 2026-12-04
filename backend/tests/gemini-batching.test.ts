import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyzeEmails } from '../src/services/gemini.js'

test('uses the default batch size when blank and retries temporary unavailability', async () => {
  const originalFetch = globalThis.fetch
  const originalApiKey = process.env.GEMINI_API_KEY
  const originalModel = process.env.GEMINI_MODEL
  const originalBatchSize = process.env.GEMINI_BATCH_SIZE
  const batchSizes: number[] = []
  const progress: Array<{ completed: number; total: number }> = []
  const activity: string[] = []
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

    const analyses = await analyzeEmails(emails, (event) => progress.push(event), (message) => activity.push(message))

    assert.deepEqual(batchSizes, [10, 10, 10, 10, 10, 10])
    assert.equal(analyses.length, 50)
    assert.deepEqual(progress, Array.from({ length: 6 }, (_, completed) => ({ completed, total: 5 })))
    assert.deepEqual(activity, ['Gemini is busy. Retrying request (1 of 2)...'])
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
  const progress: Array<{ completed: number; total: number }> = []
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
    const analyses = await analyzeEmails(emails, (event) => progress.push(event))
    assert.deepEqual(requests, [
      ['message-0', 'message-1', 'message-2', 'message-3'],
      ['message-0', 'message-1'],
      ['message-0'],
      ['message-1'],
      ['message-2', 'message-3'],
      ['message-4']
    ])
    assert.deepEqual(analyses.map(({ id }) => id), emails.map(({ id }) => id))
    assert.deepEqual(progress, [
      { completed: 0, total: 2 },
      { completed: 1, total: 2 },
      { completed: 2, total: 2 }
    ])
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

test('switches to the fallback for the rest of the scan, including split and omitted-email retries', async () => {
  const originalFetch = globalThis.fetch
  const originalWarn = console.warn
  const originalError = console.error
  const originalApiKey = process.env.GEMINI_API_KEY
  const originalModel = process.env.GEMINI_MODEL
  const originalFallback = process.env.GEMINI_FALLBACK_MODEL
  const originalBatchSize = process.env.GEMINI_BATCH_SIZE
  const requests: Array<{ model: string; ids: string[] }> = []
  const activity: string[] = []
  let omitted = false
  process.env.GEMINI_API_KEY = 'test-key'
  process.env.GEMINI_MODEL = 'primary-model'
  process.env.GEMINI_FALLBACK_MODEL = 'fallback-model'
  process.env.GEMINI_BATCH_SIZE = '2'
  console.warn = () => {}
  console.error = () => {}

  globalThis.fetch = async (input, init) => {
    const model = String(input).includes('/primary-model:') ? 'primary' : 'fallback'
    const request = JSON.parse(String(init?.body)) as {
      contents: Array<{ parts: Array<{ text: string }> }>
    }
    const prompt = request.contents[0].parts[0].text
    const marker = 'Email data (JSON):\n'
    const emails = JSON.parse(prompt.slice(prompt.lastIndexOf(marker) + marker.length)) as Array<{ id: string }>
    requests.push({ model, ids: emails.map(({ id }) => id) })
    if (model === 'primary') {
      return new Response(JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED' } }), { status: 429 })
    }
    if (emails.length === 2) {
      return new Response(JSON.stringify({
        candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '[' }] } }]
      }))
    }
    if (emails[0].id === 'message-0' && !omitted) {
      omitted = true
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '[]' }] } }] }))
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
    }))
  }

  try {
    const emails = Array.from({ length: 3 }, (_, index) => ({
      id: `message-${index}`,
      threadId: null,
      sender: 'sender@example.com',
      subject: 'Test',
      receivedAt: null,
      read: false,
      body: 'Test'
    }))
    const analyses = await analyzeEmails(emails, undefined, (message) => activity.push(message))
    assert.deepEqual(requests, [
      { model: 'primary', ids: ['message-0', 'message-1'] },
      { model: 'fallback', ids: ['message-0', 'message-1'] },
      { model: 'fallback', ids: ['message-0'] },
      { model: 'fallback', ids: ['message-0'] },
      { model: 'fallback', ids: ['message-1'] },
      { model: 'fallback', ids: ['message-2'] }
    ])
    assert.deepEqual(analyses.map(({ id }) => id), emails.map(({ id }) => id))
    assert.deepEqual(activity, [
      'Gemini reached a rate or quota limit. Switching to fallback model fallback-model...',
      'Gemini returned an incomplete or invalid response. Retrying in groups of 1 and 1 emails...',
      'Gemini omitted an email. Retrying that email individually...'
    ])
  } finally {
    globalThis.fetch = originalFetch
    console.warn = originalWarn
    console.error = originalError
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = originalApiKey
    if (originalModel === undefined) delete process.env.GEMINI_MODEL
    else process.env.GEMINI_MODEL = originalModel
    if (originalFallback === undefined) delete process.env.GEMINI_FALLBACK_MODEL
    else process.env.GEMINI_FALLBACK_MODEL = originalFallback
    if (originalBatchSize === undefined) delete process.env.GEMINI_BATCH_SIZE
    else process.env.GEMINI_BATCH_SIZE = originalBatchSize
  }
})

test('falls back after 503 retries, but not for invalid keys or an absent fallback', async () => {
  const originalFetch = globalThis.fetch
  const originalWarn = console.warn
  const originalError = console.error
  const originalApiKey = process.env.GEMINI_API_KEY
  const originalModel = process.env.GEMINI_MODEL
  const originalFallback = process.env.GEMINI_FALLBACK_MODEL
  const originalBatchSize = process.env.GEMINI_BATCH_SIZE
  process.env.GEMINI_API_KEY = 'test-key'
  process.env.GEMINI_MODEL = 'primary-model'
  delete process.env.GEMINI_BATCH_SIZE
  console.warn = () => {}
  console.error = () => {}
  const email = {
    id: 'message-1',
    threadId: null,
    sender: 'sender@example.com',
    subject: 'Test',
    receivedAt: null,
    read: false,
    body: 'Test'
  }

  try {
    for (const scenario of [
      { primaryStatus: 503, fallback: 'fallback-model', fallbackStatus: 200, expected: ['primary', 'primary', 'primary', 'fallback'] },
      { primaryStatus: 400, fallback: 'fallback-model', fallbackStatus: 200, expected: ['primary'] },
      { primaryStatus: 429, fallback: '', fallbackStatus: 200, expected: ['primary'] },
      { primaryStatus: 429, fallback: 'primary-model', fallbackStatus: 200, expected: ['primary'] },
      { primaryStatus: 429, fallback: 'fallback-model', fallbackStatus: 429, expected: ['primary', 'fallback'] }
    ]) {
      process.env.GEMINI_FALLBACK_MODEL = scenario.fallback
      const requests: string[] = []
      globalThis.fetch = async (input) => {
        const model = String(input).includes('/primary-model:') ? 'primary' : 'fallback'
        requests.push(model)
        const status = model === 'primary' ? scenario.primaryStatus : scenario.fallbackStatus
        if (status !== 200) return new Response(JSON.stringify({ error: {} }), { status })
        return new Response(JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify([{
            id: email.id,
            summary: 'Test summary',
            priority: 'Low',
            important: false,
            spamLikelihood: 0,
            signals: ['General'],
            commitments: []
          }]) }] } }]
        }))
      }

      if (scenario.primaryStatus === 503) {
        assert.equal((await analyzeEmails([email]))[0].id, email.id)
      } else {
        const expectedError = scenario.primaryStatus === 400
          ? /HTTP 400/
          : scenario.fallbackStatus === 429
            ? /Primary and fallback Gemini models.*quota limit/
            : /quota limit/
        await assert.rejects(analyzeEmails([email]), expectedError)
      }
      assert.deepEqual(requests, scenario.expected)
    }
  } finally {
    globalThis.fetch = originalFetch
    console.warn = originalWarn
    console.error = originalError
    if (originalApiKey === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = originalApiKey
    if (originalModel === undefined) delete process.env.GEMINI_MODEL
    else process.env.GEMINI_MODEL = originalModel
    if (originalFallback === undefined) delete process.env.GEMINI_FALLBACK_MODEL
    else process.env.GEMINI_FALLBACK_MODEL = originalFallback
    if (originalBatchSize === undefined) delete process.env.GEMINI_BATCH_SIZE
    else process.env.GEMINI_BATCH_SIZE = originalBatchSize
  }
})

test('repairs minor schema drift and neutralizes an email Gemini cannot analyze', async () => {
  const originalFetch = globalThis.fetch
  const saved = { key: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL, batch: process.env.GEMINI_BATCH_SIZE }
  process.env.GEMINI_API_KEY = 'test-key'
  process.env.GEMINI_MODEL = 'test-model'
  process.env.GEMINI_BATCH_SIZE = '2'
  const good = {
    summary: 'ok', priority: 'Low', important: false, spamLikelihood: 0, signals: ['General'], commitments: [],
    events: [
      { title: 'Biology review', date: '2026-12-10', time: '13:30', course: 'Biology', category: 'Meeting', description: 'Room 12' },
      { title: 'Invalid event', date: '2026-02-31', time: '25:00', course: '', category: 'Meeting', description: '' }
    ]
  }
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    // First call: "a" has drifted values (repairable); "b" is unusable. Retry for "b" is unusable too.
    const items = calls === 1
      ? [{ id: 'a', ...good, summary: 'x'.repeat(2000), spamLikelihood: 1.4, signals: ['Bogus'], commitments: [{ title: 't'.repeat(500), dueAt: '', confidence: 2, details: 'd'.repeat(600) }] }, { id: 'b', summary: 5 }]
      : [{ id: 'b', summary: 5 }]
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(items) }] }, finishReason: 'STOP' }] })
  }
  try {
    const emails = ['a', 'b'].map((id) => ({ id, threadId: null, sender: 's', subject: id, receivedAt: null, read: false, body: 'x' }))
    const [a, b] = await analyzeEmails(emails)
    assert.equal(a.summary.length, 1200)
    assert.equal(a.spamLikelihood, 1)
    assert.deepEqual(a.signals, ['General'])
    assert.equal(a.commitments[0].title.length, 240)
    assert.equal(a.commitments[0].confidence, 1)
    assert.equal(a.commitments[0].details.length, 500)
    assert.deepEqual(a.events, [{
      title: 'Biology review',
      date: '2026-12-10',
      time: '13:30',
      course: 'Biology',
      category: 'Meeting',
      description: 'Room 12'
    }])
    assert.equal(b.id, 'b')
    assert.equal(b.priority, 'Low')
  } finally {
    globalThis.fetch = originalFetch
    for (const [name, value] of [['GEMINI_API_KEY', saved.key], ['GEMINI_MODEL', saved.model], ['GEMINI_BATCH_SIZE', saved.batch]] as const) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})
