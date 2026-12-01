import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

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
      scanError: null,
      sortError: null,
      persistenceError: null,
      hasActiveSearchFilters: false,
      isLiveGmail: true,
      onSelectEmail: noOp,
      onSearchChange: noOp,
      onFilterChange: noOp,
      onPriorityChange: noOp,
      onSignalChange: noOp,
      onSortChange: noOp,
      onClearCategoriesAndPriorities: noOp,
      onClearFilters: noOp,
      onMarkAllRead: noOp,
      onScanEmails: noOp
    }
    const buttonFor = (html) => {
      const match = html.match(/<button[^>]*class="action-button mark-all-read-button"[^>]*>[\s\S]*?<\/button>/)
      assert.ok(match, 'Mark all read button must be shown')
      return match[0]
    }
    const unreadHtml = renderToStaticMarkup(createElement(EmailListPanel, props))
    assert.doesNotMatch(buttonFor(unreadHtml), /\sdisabled/)
    assert.match(unreadHtml, /Read status changes are temporary in On Track and do not update Gmail/)

    const readHtml = renderToStaticMarkup(createElement(EmailListPanel, {
      ...props,
      emails: [{ id: 1, read: true }]
    }))
    assert.match(buttonFor(readHtml), /\sdisabled/)
  } finally {
    await server.close()
  }
})
