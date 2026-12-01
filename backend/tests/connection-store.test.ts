import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConnectionTokenStore, createConnectionTokenStore } from '../src/connectionStore.js'

async function withDirectory(run: (directory: string) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), 'ontrack-connections-'))
  try {
    await run(directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

test('persists encrypted tokens across store instances without plaintext on disk', async () => {
  await withDirectory(async (directory) => {
    const first = await createConnectionTokenStore(directory, '')
    await first.set('gmail', 'user-1', 'refresh-secret-123')

    const second = await createConnectionTokenStore(directory, '')
    assert.equal(await second.get('gmail', 'user-1'), 'refresh-secret-123')
    assert.equal(await second.has('calendar', 'user-1'), false)
    assert.equal(await second.has('gmail', 'user-2'), false)

    for (const name of await readdir(directory)) {
      assert.equal((await readFile(join(directory, name), 'utf8')).includes('refresh-secret-123'), false)
    }
  })
})

test('deleting a token disconnects it and is safe to repeat', async () => {
  await withDirectory(async (directory) => {
    const store = await createConnectionTokenStore(directory, '')
    await store.set('calendar', 'user-1', 'token')
    await store.delete('calendar', 'user-1')
    await store.delete('calendar', 'user-1')
    assert.equal(await store.get('calendar', 'user-1'), null)
  })
})

test('a configured secret is used instead of a key file and a wrong one reads as disconnected', async () => {
  await withDirectory(async (directory) => {
    const store = await createConnectionTokenStore(directory, 'correct horse')
    await store.set('gmail', 'user-1', 'token')
    assert.equal((await readdir(directory)).some((name) => name.endsWith('.key')), false)

    const wrong = await createConnectionTokenStore(directory, 'different secret')
    assert.equal(await wrong.get('gmail', 'user-1'), null)
    assert.equal(await (await createConnectionTokenStore(directory, 'correct horse')).get('gmail', 'user-1'), 'token')
  })
})

test('corrupt or swapped entries read as disconnected instead of throwing', async () => {
  await withDirectory(async (directory) => {
    const store = await createConnectionTokenStore(directory, '')
    await store.set('gmail', 'user-1', 'token-1')
    await store.set('gmail', 'user-2', 'token-2')

    const files = (await readdir(directory)).filter((name) => name.endsWith('.json'))
    const contents = await Promise.all(files.map((name) => readFile(join(directory, name), 'utf8')))
    // Copy each file's contents over the other to simulate swapping users.
    await writeFile(join(directory, files[0]), contents[1])
    await writeFile(join(directory, files[1]), 'not json')

    assert.equal(await store.get('gmail', 'user-1'), null)
    assert.equal(await store.get('gmail', 'user-2'), null)
  })
})

test('concurrent writes for different users all land', async () => {
  await withDirectory(async (directory) => {
    const store = new ConnectionTokenStore(directory, Buffer.alloc(32, 7))
    await Promise.all(Array.from({ length: 10 }, (_, index) => store.set('gmail', `user-${index}`, `token-${index}`)))
    for (let index = 0; index < 10; index += 1) {
      assert.equal(await store.get('gmail', `user-${index}`), `token-${index}`)
    }
  })
})
