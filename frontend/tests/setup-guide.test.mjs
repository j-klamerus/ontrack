import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

async function withModules(run) {
  const originalLocal = globalThis.localStorage
  const originalSession = globalThis.sessionStorage
  const store = new Map()
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} }
  globalThis.sessionStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => { store.set(key, String(value)) },
    removeItem: (key) => { store.delete(key) }
  }
  const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  try {
    await run(server, store)
  } finally {
    await server.close()
    if (originalLocal === undefined) delete globalThis.localStorage
    else globalThis.localStorage = originalLocal
    if (originalSession === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = originalSession
  }
}

test('setup resume is read without being consumed, cleared on demand, and expires', async () => {
  await withModules(async (server) => {
    const guide = await server.ssrLoadModule('/src/services/setupGuide.ts')
    assert.equal(guide.readSetupResume(), null)

    guide.saveSetupResume('calendar', 1_000)
    assert.equal(guide.readSetupResume(2_000), 'calendar')
    assert.equal(guide.readSetupResume(2_000), 'calendar')
    assert.equal(guide.readSetupResume(1_000 + 10 * 60 * 1000 + 1), null)
    assert.equal(guide.readSetupResume(500), null)

    guide.clearSetupResume()
    assert.equal(guide.readSetupResume(2_000), null)
  })
})

test('setup resume ignores malformed saved values', async () => {
  await withModules(async (server, store) => {
    const guide = await server.ssrLoadModule('/src/services/setupGuide.ts')
    for (const value of ['not json', '{"step":"tour","createdAt":1}', '{"step":"gmail"}', 'null']) {
      store.set('ontrack-setup-guide-resume', value)
      assert.equal(guide.readSetupResume(2), null)
    }
  })
})

test('setup steps move forward and back within bounds', async () => {
  await withModules(async (server) => {
    const guide = await server.ssrLoadModule('/src/services/setupGuide.ts')
    assert.equal(guide.getNextSetupStep('welcome'), 'gmail')
    assert.equal(guide.getNextSetupStep('done'), 'done')
    assert.equal(guide.getPreviousSetupStep('welcome'), 'welcome')
    assert.equal(guide.getPreviousSetupStep('calendar'), 'gmail')
    assert.deepEqual(guide.SETUP_TOUR_PAGES.map((page) => page.page),
      ['Dashboard', 'Inbox', 'Commitments', 'Calendar', 'Premium', 'Settings'])
  })
})

test('setup guide renders its welcome dialog and the tour card', async () => {
  await withModules(async (server) => {
    const { default: SetupGuide } = await server.ssrLoadModule('/src/components/SetupGuide.tsx')
    const props = { userId: 'user', onNavigate() {}, onClose() {} }
    const welcome = renderToStaticMarkup(createElement(SetupGuide, props))
    assert.match(welcome, /role="dialog" aria-modal="true"/)
    assert.match(welcome, /Welcome to On Track/)
    assert.match(welcome, /STEP 1 OF 5/)
    assert.match(welcome, /Get started/)

    const tour = renderToStaticMarkup(createElement(SetupGuide, { ...props, initialStep: 'tour' }))
    assert.doesNotMatch(tour, /aria-modal/)
    assert.match(tour, /Dashboard \(1\/6\)/)
    assert.match(tour, /Next page/)
  })
})

test('settings exposes a setup guide button', async () => {
  const originalWindow = globalThis.window
  globalThis.window = { location: { search: '' } }
  try {
    await withModules(async (server) => {
      const { default: Settings } = await server.ssrLoadModule('/src/pages/Settings.tsx')
      const noop = () => {}
      const html = renderToStaticMarkup(createElement(Settings, {
        user: { name: 'Test', email: 'test@example.test' },
        userId: 'user',
        onStartSetup: noop,
        onDirtyChange: noop,
        onLogOut: noop,
        onThemeChange: noop,
        onUnsavedChangesChange: noop,
        leaveConfirmationOpen: false,
        onCancelLeave: noop,
        onLeaveAnyway: noop
      }))
      assert.match(html, />Setup guide</)
    })
  } finally {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  }
})
