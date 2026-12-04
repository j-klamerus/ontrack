import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

test('inbox divider exposes keyboard-accessible separator semantics for the message list', async () => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { default: InboxSplit } = await server.ssrLoadModule('/src/pages/inbox/InboxSplit.tsx')
    const html = renderToStaticMarkup(createElement(InboxSplit, {
      list: createElement('aside', { id: 'inbox-message-list' }),
      detail: createElement('main')
    }))
    assert.match(html, /role="separator"/)
    assert.match(html, /tabindex="0"/)
    assert.match(html, /aria-label="Resize inbox list"/)
    assert.match(html, /aria-controls="inbox-message-list"/)
    const min = Number(html.match(/aria-valuemin="(\d+)"/)?.[1])
    const max = Number(html.match(/aria-valuemax="(\d+)"/)?.[1])
    const value = Number(html.match(/aria-valuenow="(\d+)"/)?.[1])
    assert.ok(min <= value && value <= max)
  } finally {
    await server.close()
  }
})

test('horizontal resize handle exposes height-based separator semantics', async () => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { default: ResizeHandle } = await server.ssrLoadModule('/src/components/ResizeHandle.tsx')
    const html = renderToStaticMarkup(createElement(ResizeHandle, {
      className: 'inbox-horizontal-resize-handle',
      label: 'Resize Inbox controls and email list',
      controls: 'inbox-filter-options',
      orientation: 'horizontal',
      size: 160,
      minSize: 64,
      maxSize: 400,
      onSizeChange() {}
    }))
    assert.match(html, /role="separator"/)
    assert.match(html, /aria-orientation="horizontal"/)
    assert.match(html, /aria-valuemin="64"/)
    assert.match(html, /aria-valuemax="400"/)
    assert.match(html, /aria-valuenow="160"/)
    assert.match(html, /aria-valuetext="160 pixels high"/)
  } finally {
    await server.close()
  }
})

test('loads the authenticated email archive and surfaces storage errors', async () => {
  process.env.VITE_SUPABASE_URL = 'https://test.invalid'
  process.env.VITE_SUPABASE_ANON_KEY = 'test-key'
  const originalFetch = globalThis.fetch
  const email = {
    id: 'one', threadId: null, sender: 'sender@example.edu', subject: 'Test',
    receivedAt: null, read: false, body: 'Test', summary: 'Test', priority: 'Low',
    important: false, spamLikelihood: 0, signals: ['General'], commitments: [],
    events: [{
      title: 'Review session', date: '2026-12-10', time: '13:30', course: 'Biology',
      category: 'Meeting', description: 'Room 12'
    }]
  }
  let fail = false
  globalThis.fetch = async (url, init) => {
    assert.match(String(url), /\/api\/emails\/archive$/)
    assert.equal(init.headers.Authorization, 'Bearer signed-in-user')
    return fail ? Response.json({ error: 'Storage unavailable' }, { status: 500 }) : Response.json({ emails: [email] })
  }
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { getSupabaseClient } = await server.ssrLoadModule('/src/services/supabase.ts')
    getSupabaseClient().auth.getSession = async () => ({ data: { session: { access_token: 'signed-in-user' } }, error: null })
    const { getSavedGmailAnalyses } = await server.ssrLoadModule('/src/services/gmailAnalysis.ts')
    assert.deepEqual(await getSavedGmailAnalyses(), [email])
    fail = true
    await assert.rejects(getSavedGmailAnalyses(), /Storage unavailable/)
  } finally {
    await server.close()
    globalThis.fetch = originalFetch
    delete process.env.VITE_SUPABASE_URL
    delete process.env.VITE_SUPABASE_ANON_KEY
  }
})

test('disconnects Gmail with an authenticated request and reports service errors', async () => {
  process.env.VITE_SUPABASE_URL = 'https://test.invalid'
  process.env.VITE_SUPABASE_ANON_KEY = 'test-key'
  const originalFetch = globalThis.fetch
  let response = Response.json({ disconnected: true })
  let request
  globalThis.fetch = async (url, init) => {
    request = { url: String(url), init }
    return response
  }
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { getSupabaseClient } = await server.ssrLoadModule('/src/services/supabase.ts')
    getSupabaseClient().auth.getSession = async () => ({
      data: { session: { access_token: 'signed-in-user' } },
      error: null
    })
    const { disconnectGmail } = await server.ssrLoadModule('/src/services/gmailAnalysis.ts')
    await disconnectGmail()
    assert.match(request.url, /\/api\/gmail\/connection$/)
    assert.equal(request.init.method, 'DELETE')
    assert.equal(request.init.headers.Authorization, 'Bearer signed-in-user')

    response = Response.json({ error: 'Unable to disconnect Gmail.' }, { status: 500 })
    await assert.rejects(disconnectGmail(), /Unable to disconnect Gmail/)
  } finally {
    await server.close()
    globalThis.fetch = originalFetch
    delete process.env.VITE_SUPABASE_URL
    delete process.env.VITE_SUPABASE_ANON_KEY
  }
})

test('updates Gmail read status with the authenticated request and reports permission errors', async () => {
  process.env.VITE_SUPABASE_URL = 'https://test.invalid'
  process.env.VITE_SUPABASE_ANON_KEY = 'test-key'
  const originalFetch = globalThis.fetch
  let request
  let response = Response.json({ updated: 1 })
  globalThis.fetch = async (url, init) => {
    request = { url: String(url), init }
    return response
  }
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { getSupabaseClient } = await server.ssrLoadModule('/src/services/supabase.ts')
    getSupabaseClient().auth.getSession = async () => ({
      data: { session: { access_token: 'signed-in-user' } },
      error: null
    })
    const { setGmailReadStates } = await server.ssrLoadModule('/src/services/gmailAnalysis.ts')
    await setGmailReadStates(['gmail-message-id'], true)
    assert.match(request.url, /\/api\/emails\/read-state$/)
    assert.equal(request.init.method, 'PATCH')
    assert.equal(request.init.headers.Authorization, 'Bearer signed-in-user')
    assert.deepEqual(JSON.parse(request.init.body), { ids: ['gmail-message-id'], read: true })

    response = Response.json(
      { error: 'Reconnect Gmail in Settings to grant permission to update read status.' },
      { status: 403 }
    )
    await assert.rejects(setGmailReadStates(['gmail-message-id'], false), /Reconnect Gmail/)
  } finally {
    await server.close()
    globalThis.fetch = originalFetch
    delete process.env.VITE_SUPABASE_URL
    delete process.env.VITE_SUPABASE_ANON_KEY
  }
})

test('shows Disconnect Gmail only while a Gmail connection exists', async () => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { default: GmailConnectionCard } = await server.ssrLoadModule('/src/pages/settings/GmailConnectionCard.tsx')
    const props = {
      user: { name: 'Student', email: 'student@example.test' },
      connected: true,
      busyAction: null,
      error: null,
      onConnect() {},
      onDisconnect() {}
    }
    const connectedHtml = renderToStaticMarkup(createElement(GmailConnectionCard, props))
    assert.match(connectedHtml, /Disconnect Gmail/)

    const disconnectedHtml = renderToStaticMarkup(createElement(GmailConnectionCard, {
      ...props,
      connected: false
    }))
    assert.doesNotMatch(disconnectedHtml, /Disconnect Gmail/)
  } finally {
    await server.close()
  }
})

test('scans a full inbox in bounded requests and preserves global result ordering', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (_url, init) => {
    const payload = JSON.parse(init.body)
    requests.push(payload.emails)
    return Response.json({
      results: payload.emails.map((email) => ({
        emailId: email.id, labels: [], groupId: 'other', groupLabel: 'Other',
        groupOrder: email.id % 2, priority: null, spamDetected: false
      }))
    })
  }
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { evaluateEmailRules } = await server.ssrLoadModule('/src/services/emailRuleEvaluation.ts')
    const emails = Array.from({ length: 100 }, (_, id) => ({
      id, sender: 'sender', email: 'sender@example.edu', subject: 'subject',
      body: 'body', date: new Date(Date.UTC(2026, 0, 1, 0, id)).toISOString()
    }))
    const results = await evaluateEmailRules(emails, [], [])
    assert.equal(requests.length, 10)
    assert.ok(requests.every((batch) => batch.length === 10))
    assert.deepEqual(results.map((item) => item.emailId), [
      ...Array.from({ length: 50 }, (_, index) => 98 - index * 2),
      ...Array.from({ length: 50 }, (_, index) => 99 - index * 2)
    ])
  } finally {
    await server.close()
    globalThis.fetch = originalFetch
  }
})

test('live Gmail analyses map into stable, displayable Inbox messages', async () => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { toStudentEmails } = await server.ssrLoadModule('/src/services/gmailAnalysis.ts')
    const analyses = [
      {
        id: 'gmail-message-one',
        threadId: 'thread-one',
        sender: '"Campus Office" <office@example.edu>',
        subject: 'Exam schedule',
        receivedAt: 'Mon, 23 Nov 2026 10:00:00 -0500',
        read: true,
        body: '  Your exam is scheduled for Friday.\nBring your student ID.  ',
        summary: 'The exam is on Friday.',
        priority: 'High',
        important: true,
        spamLikelihood: 0.02,
        signals: ['Exam', 'General'],
        commitments: [{ title: 'Attend the exam', dueAt: '2026-11-27T09:00:00-05:00', confidence: 0.9 }]
      },
      {
        id: 'gmail-message-two',
        threadId: null,
        sender: 'teacher@example.edu',
        subject: 'Class reminder',
        receivedAt: null,
        read: false,
        body: '',
        summary: 'A reminder for class.',
        priority: 'Low',
        important: false,
        spamLikelihood: 0.1,
        signals: ['General'],
        commitments: []
      }
    ]

    const emails = toStudentEmails(analyses)

    assert.equal(emails.length, 2)
    assert.notEqual(emails[0].id, emails[1].id)
    assert.equal(emails[0].id, toStudentEmails(analyses)[0].id)
    assert.equal(emails[0].sender, 'Campus Office')
    assert.equal(emails[0].email, 'office@example.edu')
    assert.equal(emails[0].preview, 'Your exam is scheduled for Friday. Bring your student ID.')
    assert.equal(emails[0].read, true)
    assert.equal(emails[0].priority, 'High')
    assert.deepEqual(emails[0].signals, ['Exam', 'Other'])
    assert.deepEqual(emails[0].gmailAnalysis, {
      spamLikelihood: 0.02,
      commitments: analyses[0].commitments
    })

    assert.equal(emails[1].email, 'teacher@example.edu')
    assert.equal(emails[1].date, '')
  } finally {
    await server.close()
  }
})

test('summarizes saved inbox emails for the dashboard counts', async () => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { summarizeGmailAnalyses } = await server.ssrLoadModule('/src/services/gmailAnalysis.ts')
    assert.deepEqual(summarizeGmailAnalyses([]), { totalEmails: 0, highPriorityEmails: 0 })
    assert.deepEqual(
      summarizeGmailAnalyses([{ priority: 'High' }, { priority: 'Low' }, { priority: 'High' }]),
      { totalEmails: 3, highPriorityEmails: 2 }
    )
  } finally {
    await server.close()
  }
})

test('reads chunked Gmail progress, results, and errors without losing UTF-8 data', async () => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { readGmailAnalysisStream } = await server.ssrLoadModule('/src/services/gmailAnalysis.ts')
    const email = {
      id: 'one',
      threadId: null,
      sender: 'sender@example.edu',
      subject: 'Café',
      receivedAt: null,
      read: false,
      body: 'Test',
      summary: 'Test',
      priority: 'Low',
      important: false,
      spamLikelihood: 0,
      signals: ['General'],
      commitments: []
    }
    const responseFor = (text) => {
      const bytes = new TextEncoder().encode(text)
      return new Response(new ReadableStream({
        start(controller) {
          for (let index = 0; index < bytes.length; index += 3) controller.enqueue(bytes.slice(index, index + 3))
          controller.close()
        }
      }))
    }
    const events = [
      { type: 'progress', completed: 0, total: 2 },
      { type: 'activity', message: 'Gemini is busy. Retrying request (1 of 2)...' },
      { type: 'activity', message: 'Switching to fallback model test-model...' },
      { type: 'progress', completed: 1, total: 2 },
      { type: 'progress', completed: 2, total: 2 },
      { type: 'result', emails: [email] }
    ]
    const progress = []
    const activity = []
    const result = await readGmailAnalysisStream(
      responseFor(events.map((event) => JSON.stringify(event)).join('\n') + '\n'),
      (event) => progress.push(event),
      (message) => activity.push(message)
    )
    assert.deepEqual(progress, [
      { completed: 0, total: 2 },
      { completed: 1, total: 2 },
      { completed: 2, total: 2 }
    ])
    assert.deepEqual(result, [email])
    assert.deepEqual(activity, [
      'Gemini is busy. Retrying request (1 of 2)...',
      'Switching to fallback model test-model...'
    ])

    let stoppedCalls = 0
    const stoppedResult = await readGmailAnalysisStream(
      responseFor(JSON.stringify({ type: 'result', stopped: true, emails: [email] }) + '\n'),
      () => {}, undefined, () => { stoppedCalls += 1 }
    )
    assert.deepEqual(stoppedResult, [email])
    assert.equal(stoppedCalls, 1)
    await readGmailAnalysisStream(responseFor(JSON.stringify({ type: 'result', emails: [email] }) + '\n'), () => {}, undefined, () => { stoppedCalls += 1 })
    assert.equal(stoppedCalls, 1)

    await assert.rejects(
      readGmailAnalysisStream(responseFor('{"type":"error","error":"Try again later"}\n'), () => {}),
      /Try again later/
    )
    await assert.rejects(
      readGmailAnalysisStream(responseFor('{"type":"progress","completed":0,"total":2}\n'), () => {}),
      /ended before results/
    )
    await assert.rejects(
      readGmailAnalysisStream(responseFor('{"type":"progress","completed":3,"total":2}\n'), () => {}),
      /invalid data/
    )
  } finally {
    await server.close()
  }
})

test('shows mark-all-read for live Gmail and disables it when nothing is unread', async () => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { default: EmailListPanel } = await server.ssrLoadModule('/src/pages/inbox/EmailListPanel.tsx')
    const noOp = () => {}
    const props = {
      emails: [{ id: 1, read: false }],
      filteredEmails: [],
      emailGroups: [],
      labelsByEmailId: new Map(),
      selectedId: null,
      searchTerm: '',
      activeFilter: 'All',
      priorityFilter: 'All',
      signalFilter: 'All',
      sortBy: 'category',
      isScanned: false,
      hasScanResults: false,
      classificationCleared: false,
      isScanning: false,
      isGmailAnalyzing: false,
      scanError: null,
      sortError: null,
      persistenceError: null,
      hasActiveSearchFilters: false,
      isLiveGmail: true,
      showSpam: true,
      spamCount: 1,
      onSelectEmail: noOp,
      onSearchChange: noOp,
      onFilterChange: noOp,
      onPriorityChange: noOp,
      onSignalChange: noOp,
      onSortChange: noOp,
      onClearCategoriesAndPriorities: noOp,
      onClearFilters: noOp,
      onMarkAllRead: noOp,
      onScanEmails: noOp,
      onToggleSpamVisibility: noOp
    }
    const buttonFor = (html) => {
      const match = html.match(/<button[^>]*class="action-button mark-all-read-button"[^>]*>[\s\S]*?<\/button>/)
      assert.ok(match, 'Mark all read button must be shown')
      return match[0]
    }
    const unreadHtml = renderToStaticMarkup(createElement(EmailListPanel, props))
    assert.doesNotMatch(buttonFor(unreadHtml), /\sdisabled/)
    assert.match(unreadHtml, /Read status changes are temporary in On Track and do not update Gmail/)
    assert.match(unreadHtml, /aria-expanded="false"/)
    assert.match(unreadHtml, /aria-controls="inbox-filter-options"/)
    assert.match(unreadHtml, /Show options/)
    assert.match(unreadHtml, /aria-pressed="false"[^>]*>[\s\S]*?Hide spam \(1\)/)

    const hiddenSpamHtml = renderToStaticMarkup(createElement(EmailListPanel, {
      ...props,
      showSpam: false
    }))
    assert.match(hiddenSpamHtml, /aria-pressed="true"[^>]*>[\s\S]*?Show spam \(1\)/)

    const analyzingHtml = renderToStaticMarkup(createElement(EmailListPanel, {
      ...props,
      isGmailAnalyzing: true
    }))
    assert.match(analyzingHtml.match(/<button[^>]*class="action-button scan-emails-button"[^>]*>/)?.[0] ?? '', /\sdisabled/)

    const readHtml = renderToStaticMarkup(createElement(EmailListPanel, {
      ...props,
      emails: [{ id: 1, read: true }]
    }))
    assert.match(buttonFor(readHtml), /\sdisabled/)
  } finally {
    await server.close()
  }
})

test('migrates spam visibility settings and applies the configured priority threshold', async () => {
  const previousStorage = globalThis.localStorage
  const values = new Map([[
    'ontrack-email-spam-settings',
    JSON.stringify({ rules: [], blockedSenders: [] })
  ]])
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key)
  }
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { getEmailSpamSettings, saveEmailSpamVisibility, shouldShowSpamInRegularList } =
      await server.ssrLoadModule('/src/services/emailSpamSettings.ts')
    assert.deepEqual(getEmailSpamSettings(), {
      rules: [],
      blockedSenders: [],
      spamPriorityThreshold: 'Medium',
      showSpam: false
    })

    assert.equal(shouldShowSpamInRegularList(true, 'High', false, 'Medium'), true)
    assert.equal(shouldShowSpamInRegularList(true, 'Medium', false, 'Medium'), true)
    assert.equal(shouldShowSpamInRegularList(true, 'Low', false, 'Medium'), false)
    assert.equal(shouldShowSpamInRegularList(true, null, false, 'Medium'), false)
    assert.equal(shouldShowSpamInRegularList(false, null, false, 'Medium'), true)
    assert.equal(shouldShowSpamInRegularList(true, null, true, 'Medium'), true)
    assert.equal(shouldShowSpamInRegularList(true, null, false, 'Always'), true)

    saveEmailSpamVisibility(false)
    assert.equal(JSON.parse(values.get('ontrack-email-spam-settings')).showSpam, false)
    assert.equal(JSON.parse(values.get('ontrack-email-spam-settings')).spamPriorityThreshold, 'Medium')
  } finally {
    await server.close()
    if (previousStorage === undefined) delete globalThis.localStorage
    else globalThis.localStorage = previousStorage
  }
})

test('shows Gmail analysis before the message body and below spam warnings', async () => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { default: MessageDetailPanel } =
      await server.ssrLoadModule('/src/pages/inbox/MessageDetailPanel.tsx')
    const noOp = () => {}
    const renderEmail = (warning, spamDetected = false, read = true) => renderToStaticMarkup(
      createElement(MessageDetailPanel, {
        email: {
          id: 1,
          sender: 'Instructor',
          email: 'instructor@example.edu',
          subject: 'Assignment',
          preview: 'Finish the worksheet.',
          body: 'Finish the worksheet.',
          date: '2026-12-01',
          priority: 'High',
          important: true,
          read,
          spam: false,
          spamDetected,
          signals: ['Assignment'],
          summary: 'Complete and submit the worksheet.',
          warning,
          source: 'gmail',
          gmailAnalysis: { spamLikelihood: 0.9, commitments: [] }
        },
        isScanned: true,
        suggestedReply: null,
        replyError: null,
        onToggleRead: noOp,
        onToggleImportant: noOp,
        onToggleSpam: noOp,
        onGenerateReply: noOp,
        onResolveReply: noOp,
        onSaveReply: noOp
      })
    )

    const warnedHtml = renderEmail('This message may be phishing.', true)
    assert.match(warnedHtml, /Mark unread/)
    const warningPosition = warnedHtml.indexOf('Scam warning:')
    const spamPosition = warnedHtml.indexOf('Spam detection')
    const analysisPosition = warnedHtml.indexOf('Gemini analysis')
    const bodyPosition = warnedHtml.indexOf('class="message-body"')
    assert.ok(warningPosition >= 0 && warningPosition < spamPosition)
    assert.ok(spamPosition < analysisPosition && analysisPosition < bodyPosition)

    const normalHtml = renderEmail(undefined)
    assert.ok(normalHtml.indexOf('Gemini analysis') < normalHtml.indexOf('class="message-body"'))
    assert.match(renderEmail(undefined, false, false), /Mark read/)
  } finally {
    await server.close()
  }
})
