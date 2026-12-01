import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const memoryStorage = () => {
  const store = new Map()
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => { store.set(key, String(value)) },
    removeItem: (key) => { store.delete(key) }
  }
}

test('greets first-time users, then returning users, once per sign-in session', async () => {
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { getWelcomeGreeting, markWelcomeShown, resetWelcomeSession } =
      await server.ssrLoadModule('/src/services/welcome.ts')
    const local = memoryStorage()
    const session = memoryStorage()

    assert.equal(getWelcomeGreeting('user-1', local, session), 'Welcome')
    markWelcomeShown('user-1', local, session)
    assert.equal(getWelcomeGreeting('user-1', local, session), null)

    // Another account in the same tab is greeted for itself.
    assert.equal(getWelcomeGreeting('user-2', local, session), 'Welcome')

    resetWelcomeSession(session)
    assert.equal(getWelcomeGreeting('user-1', local, session), 'Welcome back')
  } finally {
    await server.close()
  }
})
