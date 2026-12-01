import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

test('email scan limit supports 100 in settings, the control, and analysis requests', async () => {
  const values = new Map()
  const originalFetch = globalThis.fetch
  process.env.VITE_SUPABASE_URL = 'https://test.invalid'
  process.env.VITE_SUPABASE_ANON_KEY = 'test-key'
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key)
  }
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { getEmailScanLimit, saveEmailScanLimit, EMAIL_SCAN_LIMIT_KEY } =
      await server.ssrLoadModule('/src/services/emailScanLimit.ts')
    const { analyzeGmail } = await server.ssrLoadModule('/src/services/gmailAnalysis.ts')

    assert.equal(getEmailScanLimit(), 20)
    saveEmailScanLimit(10)
    assert.equal(getEmailScanLimit(), 10)
    saveEmailScanLimit(50)
    assert.equal(getEmailScanLimit(), 50)

    saveEmailScanLimit(51)
    assert.equal(getEmailScanLimit(), 51)
    saveEmailScanLimit(100)
    assert.equal(getEmailScanLimit(), 100)
    const { default: PremiumFeatures } = await server.ssrLoadModule('/src/pages/PremiumFeatures.tsx')
    const markup = renderToStaticMarkup(createElement(PremiumFeatures))
    assert.match(markup, /id="premium-email-scan-limit"[^>]*max="100"[^>]*value="100"/)

    assert.throws(() => saveEmailScanLimit(9), /whole number from 10 to 100/)
    assert.throws(() => saveEmailScanLimit(101), /whole number from 10 to 100/)
    assert.throws(() => saveEmailScanLimit(20.5), /whole number from 10 to 100/)
    values.set(EMAIL_SCAN_LIMIT_KEY, '9')
    assert.throws(() => getEmailScanLimit(), /whole number from 10 to 100/)
    await assert.rejects(analyzeGmail(9), /whole number from 10 to 100/)
    await assert.rejects(analyzeGmail(101), /whole number from 10 to 100/)
    const { getSupabaseClient } = await server.ssrLoadModule('/src/services/supabase.ts')
    getSupabaseClient().auth.getSession = async () => ({ data: { session: { access_token: 'test' } }, error: null })
    globalThis.fetch = async (_url, init) => {
      assert.equal(JSON.parse(init.body).maxResults, 100)
      return Response.json({ emails: [] })
    }
    assert.deepEqual(await analyzeGmail(100), [])
  } finally {
    await server.close()
    globalThis.fetch = originalFetch
    delete globalThis.localStorage
    delete process.env.VITE_SUPABASE_URL
    delete process.env.VITE_SUPABASE_ANON_KEY
  }
})
