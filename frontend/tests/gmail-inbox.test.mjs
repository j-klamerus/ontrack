import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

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
      { type: 'progress', completed: 1, total: 2 },
      { type: 'progress', completed: 2, total: 2 },
      { type: 'result', emails: [email] }
    ]
    const progress = []
    const result = await readGmailAnalysisStream(
      responseFor(events.map((event) => JSON.stringify(event)).join('\n') + '\n'),
      (event) => progress.push(event)
    )
    assert.deepEqual(progress, [
      { completed: 0, total: 2 },
      { completed: 1, total: 2 },
      { completed: 2, total: 2 }
    ])
    assert.deepEqual(result, [email])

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
