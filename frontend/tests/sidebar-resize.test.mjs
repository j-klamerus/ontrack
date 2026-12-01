import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('sidebar has an accessible resize handle attached to its navigation', async () => {
  const originalStorage = globalThis.localStorage
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    const { default: App } = await server.ssrLoadModule('/src/App.tsx')
    const html = renderToStaticMarkup(createElement(App, {
      user: { id: 'test-user', email: 'test@example.test', user_metadata: {}, app_metadata: {} },
      onLogOut() {},
      authError: null
    }))
    assert.match(html, /<aside class="sidebar" id="app-sidebar">/)
    assert.match(html, /role="separator" tabindex="0" aria-label="Resize sidebar" aria-orientation="vertical" aria-controls="app-sidebar"/)
  } finally {
    await server.close()
    if (originalStorage === undefined) delete globalThis.localStorage
    else globalThis.localStorage = originalStorage
  }
})
