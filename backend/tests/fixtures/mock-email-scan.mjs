import { google } from 'googleapis'

google.auth.OAuth2 = class {
  setCredentials() {}
}

google.gmail = () => ({
  users: {
    messages: {
      list: async ({ maxResults }) => ({
        data: { messages: Array.from({ length: maxResults }, (_, index) => ({ id: `message-${index}` })) }
      }),
      get: async ({ id }) => ({
        data: {
          id,
          labelIds: ['UNREAD'],
          payload: {
            headers: [
              { name: 'From', value: 'sender@example.test' },
              { name: 'Subject', value: id },
              { name: 'Date', value: '2026-02-01T00:00:00Z' }
            ],
            mimeType: 'text/plain',
            body: { data: Buffer.from('Test message').toString('base64url') }
          }
        }
      })
    }
  }
})

const originalFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  if (!String(input).startsWith('https://generativelanguage.googleapis.com/')) {
    return originalFetch(input, init)
  }
  const prompt = JSON.parse(init.body).contents[0].parts[0].text
  const emails = JSON.parse(prompt.split('Email data (JSON):\n')[1])
  const analyses = emails.map(({ id }) => ({
    id, summary: 'Test summary', priority: 'Low', important: false,
    spamLikelihood: 0, signals: ['General'], commitments: []
  }))
  return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(analyses) }] }, finishReason: 'STOP' }] })
}
