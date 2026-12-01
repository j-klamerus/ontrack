import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { EmailArchive } from '../src/emailArchive.js'
import { ConnectionTokenStore, resolveConnectionStoreKey } from '../src/connectionStore.js'

test('authenticated archive survives restart and scans up to 100 emails', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ontrack-archive-api-'))
  const authServer = createServer((request, response) => {
    const token = request.headers.authorization
    response.setHeader('content-type', 'application/json')
    if (token !== 'Bearer user-one' && token !== 'Bearer user-two') {
      response.writeHead(401).end(JSON.stringify({ message: 'Invalid token' }))
      return
    }
    response.end(JSON.stringify({ id: token.slice(7), aud: 'authenticated', user_metadata: {}, app_metadata: {} }))
  })
  await new Promise<void>((done) => authServer.listen(0, '127.0.0.1', done))
  const address = authServer.address()
  assert.ok(address && typeof address !== 'string')
  const key = await resolveConnectionStoreKey(join(directory, '.ontrack-data', 'connections'), '')
  await new ConnectionTokenStore(join(directory, '.ontrack-data', 'connections'), key).set('gmail', 'user-one', 'test-refresh')
  await new EmailArchive(join(directory, '.ontrack-data', 'email-archive'), key).merge('user-one', [{
    id: 'one', threadId: null, sender: 'sender@example.test', subject: 'private',
    receivedAt: '2026-01-01T00:00:00Z', read: false, body: 'private body',
    summary: 'summary', priority: 'High', important: true, spamLikelihood: 0,
    signals: ['General'], commitments: []
  }])

  const reservePort = createServer()
  await new Promise<void>((done) => reservePort.listen(0, '127.0.0.1', done))
  const portAddress = reservePort.address()
  assert.ok(portAddress && typeof portAddress !== 'string')
  const port = portAddress.port
  await new Promise<void>((done, fail) => reservePort.close((error) => error ? fail(error) : done()))

  let child: ChildProcess | undefined
  const start = async () => {
    const loader = createRequire(import.meta.url).resolve('tsx')
    child = spawn(process.execPath, [
      '--import', pathToFileURL(loader).href,
      '--import', pathToFileURL(resolve('tests', 'fixtures', 'mock-email-scan.mjs')).href,
      resolve('src', 'index.ts')
    ], {
      cwd: directory,
      env: {
        ...process.env, CONNECTION_STORE_KEY: '', PORT: String(port),
        SUPABASE_URL: `http://127.0.0.1:${address.port}`, SUPABASE_ANON_KEY: 'test-key',
        GOOGLE_CLIENT_ID: 'test', GOOGLE_CLIENT_SECRET: 'test', GOOGLE_REDIRECT_URI: 'http://localhost/callback',
        GEMINI_API_KEY: 'test', GEMINI_MODEL: 'test', GEMINI_BATCH_SIZE: '10'
      },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    const processRef = child
    await new Promise<void>((done, fail) => {
      const timer = setTimeout(() => fail(new Error('Backend did not start')), 15000)
      let output = ''
      let stderr = ''
      processRef.stderr?.on('data', (data: Buffer) => { stderr += data.toString() })
      processRef.stdout?.on('data', (data: Buffer) => {
        output += data.toString()
        if (output.includes('On Track backend listening')) {
          clearTimeout(timer)
          done()
        }
      })
      processRef.once('exit', (code) => {
        clearTimeout(timer)
        fail(new Error(`Backend exited before startup: ${code}\n${stderr}`))
      })
      processRef.once('error', fail)
    })
  }
  const stop = async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill()
      await exited
    }
    child = undefined
  }
  const request = (token?: string) => fetch(`http://127.0.0.1:${port}/api/emails/archive`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  })
  try {
    await start()
    assert.equal((await request()).status, 401)
    assert.equal((await request('invalid')).status, 401)
    assert.deepEqual(await (await request('user-two')).json(), { emails: [] })
    const first = await request('user-one')
    assert.equal(first.headers.get('cache-control'), 'no-store')
    assert.equal(((await first.json()) as { emails: { body: string }[] }).emails[0]?.body, 'private body')
    await stop()
    await start()
    assert.equal(((await (await request('user-one')).json()) as { emails: { id: string }[] }).emails[0]?.id, 'one')

    const scan = (maxResults: number) => fetch(`http://127.0.0.1:${port}/api/emails/analyze`, {
      method: 'POST',
      headers: { Authorization: 'Bearer user-one', 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
      body: JSON.stringify({ maxResults })
    })
    const rejected = await scan(101)
    assert.equal(rejected.status, 400)
    assert.match(((await rejected.json()) as { error: string }).error, /10 to 100/)
    const accepted = await scan(100)
    assert.equal(accepted.status, 200)
    const events = (await accepted.text()).trim().split('\n').map((line) => JSON.parse(line) as {
      type: string; completed?: number; total?: number; emails?: { id: string }[]
    })
    const progress = events.filter((event) => event.type === 'progress')
    assert.equal(progress.length, 11)
    assert.equal(progress[0]?.total, 10)
    assert.equal(progress.at(-1)?.completed, 10)
    assert.equal(events.at(-1)?.type, 'result')
    assert.equal(events.at(-1)?.emails?.length, 100)
    assert.equal(((await (await request('user-one')).json()) as { emails: { id: string }[] }).emails.length, 100)
    const rescan = (await (await scan(100)).text()).trim().split('\n').map((line) => JSON.parse(line) as { type: string; emails?: unknown[] })
    assert.equal(rescan.filter((event) => event.type === 'progress').length, 0)
    assert.equal(rescan.at(-1)?.emails?.length, 100)
    assert.deepEqual(await (await request('user-two')).json(), { emails: [] })
  } finally {
    await stop()
    await new Promise<void>((done, fail) => authServer.close((error) => error ? fail(error) : done()))
    await rm(directory, { recursive: true, force: true })
  }
})
