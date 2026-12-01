import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

test('Google connection redirects restore only their own temporary session', async () => {
  const originalUrl = process.env.VITE_SUPABASE_URL
  const originalKey = process.env.VITE_SUPABASE_ANON_KEY
  process.env.VITE_SUPABASE_URL = 'https://auth.example.invalid'
  process.env.VITE_SUPABASE_ANON_KEY = 'test-key'
  const values = new Map()
  const location = { href: 'http://localhost:5173/' }
  globalThis.sessionStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key)
  }
  globalThis.window = {
    location,
    history: { replaceState: (_state, _title, url) => { location.href = new URL(url, location.href).href } }
  }
  globalThis.document = { title: 'On Track' }
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const {
      getSupabaseClient,
      preserveSessionForGoogleOAuthRedirect,
      restoreSessionAfterGoogleOAuthRedirect
    } = await server.ssrLoadModule('/src/services/supabase.ts')
    const auth = getSupabaseClient().auth
    const restored = []
    auth.getSession = async () => ({
      data: { session: { access_token: 'test-access', refresh_token: 'test-refresh' } },
      error: null
    })
    auth.setSession = async (session) => {
      restored.push(session)
      return { data: { session: null, user: null }, error: null }
    }

    await preserveSessionForGoogleOAuthRedirect('gmail')
    await preserveSessionForGoogleOAuthRedirect('calendar')
    assert.equal(await restoreSessionAfterGoogleOAuthRedirect(), null)
    assert.equal(values.size, 2)

    location.href = 'http://localhost:5173/?gmail=connected&keep=1#section'
    assert.equal(await restoreSessionAfterGoogleOAuthRedirect(), 'gmail')
    assert.equal(location.href, 'http://localhost:5173/?keep=1#section')
    assert.equal(values.has('ontrack-gmail-oauth-session'), false)
    assert.equal(values.has('ontrack-calendar-oauth-session'), true)

    location.href = 'http://localhost:5173/?calendar_connection=connected&keep=1#section'
    assert.equal(await restoreSessionAfterGoogleOAuthRedirect(), 'calendar')
    assert.equal(location.href, 'http://localhost:5173/?calendar_connection=connected&keep=1#section')
    assert.equal(values.size, 0)
    assert.deepEqual(restored, Array.from({ length: 2 }, () => ({
      access_token: 'test-access',
      refresh_token: 'test-refresh'
    })))

    for (const [connection, query] of [
      ['gmail', 'gmail=denied'],
      ['calendar', 'calendar_connection=error']
    ]) {
      await preserveSessionForGoogleOAuthRedirect(connection)
      location.href = `http://localhost:5173/?${query}`
      assert.equal(await restoreSessionAfterGoogleOAuthRedirect(), connection)
    }

    for (const [key, query, label] of [
      ['ontrack-gmail-oauth-session', 'gmail=denied', 'Gmail'],
      ['ontrack-calendar-oauth-session', 'calendar_connection=error', 'Google Calendar']
    ]) {
      location.href = `http://localhost:5173/?${query}`
      values.set(key, JSON.stringify({
        accessToken: 'test-access',
        refreshToken: 'test-refresh',
        createdAt: Date.now() - 11 * 60 * 1000
      }))
      await assert.rejects(restoreSessionAfterGoogleOAuthRedirect(), new RegExp(`expired during ${label} authorization`))
      assert.equal(values.has(key), false)
      assert.equal(restored.length, 4)
    }

    location.href = 'http://localhost:5173/?calendar_connection=connected'
    values.set('ontrack-gmail-oauth-session', JSON.stringify({
      accessToken: 'test-access',
      refreshToken: 'test-refresh',
      createdAt: Date.now()
    }))
    await assert.rejects(restoreSessionAfterGoogleOAuthRedirect(), /after Google Calendar authorization/)
    assert.equal(values.has('ontrack-gmail-oauth-session'), true)

    await preserveSessionForGoogleOAuthRedirect('calendar')
    auth.setSession = async () => ({ data: { session: null, user: null }, error: { message: 'Test failure' } })
    await assert.rejects(restoreSessionAfterGoogleOAuthRedirect(), /Google Calendar authorization: Test failure/)
    assert.equal(values.has('ontrack-calendar-oauth-session'), false)
  } finally {
    await server.close()
    delete globalThis.sessionStorage
    delete globalThis.window
    delete globalThis.document
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL
    else process.env.VITE_SUPABASE_URL = originalUrl
    if (originalKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY
    else process.env.VITE_SUPABASE_ANON_KEY = originalKey
  }
})
