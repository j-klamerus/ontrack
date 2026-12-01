import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EmailArchive, type ArchivedEmail } from '../src/emailArchive.js'

function email(id: number, summary = `summary-${id}`): ArchivedEmail {
  return {
    id: String(id), threadId: null, sender: 'sender@example.test', subject: 'private subject',
    receivedAt: new Date(Date.UTC(2026, 0, 1, 0, id)).toISOString(), read: false,
    body: `private body ${id}`, summary, priority: 'High', important: true,
    spamLikelihood: 0, signals: ['General'], commitments: []
  }
}

test('clear deletes only that account\'s archive file and is safe to repeat', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ontrack-email-archive-'))
  try {
    const archive = new EmailArchive(directory, Buffer.alloc(32, 1))
    await archive.merge('user-one', [email(1)])
    await archive.merge('user-two', [email(2)])
    await archive.clear('user-one')
    await archive.clear('user-one')
    assert.deepEqual(await archive.get('user-one'), [])
    assert.equal((await readdir(directory)).length, 1)
    assert.deepEqual((await archive.get('user-two')).map((item) => item.id), ['2'])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('archives encrypted results per account, updates duplicates and keeps the newest 100', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ontrack-email-archive-'))
  try {
    const key = Buffer.alloc(32, 1)
    const archive = new EmailArchive(directory, key)
    await archive.merge('user-one', Array.from({ length: 60 }, (_, i) => email(i)))
    await Promise.all([
      archive.merge('user-one', Array.from({ length: 60 }, (_, i) => email(i + 60))),
      archive.merge('user-one', [email(119, 'updated')]),
      archive.merge('user-two', [email(1000)])
    ])
    const restored = await new EmailArchive(directory, key).get('user-one')
    assert.equal(restored.length, 100)
    assert.equal(restored[0]?.id, '119')
    assert.equal(restored[0]?.summary, 'updated')
    assert.equal(restored[99]?.id, '20')
    assert.deepEqual((await archive.get('user-two')).map((item) => item.id), ['1000'])
    assert.deepEqual(await archive.get('unknown'), [])
    for (const file of await readdir(directory)) {
      const contents = await readFile(join(directory, file), 'utf8')
      assert.doesNotMatch(contents, /private body|private subject|sender@example/)
    }
    await assert.rejects(new EmailArchive(directory, Buffer.alloc(32, 2)).get('user-one'), /could not be decrypted/)
    await assert.rejects(new EmailArchive(directory, Buffer.alloc(32, 2)).merge('user-one', [email(121)]), /could not be decrypted/)
    assert.equal((await archive.get('user-one'))[0]?.summary, 'updated')
    const file = `${createHash('sha256').update('user-one').digest('hex')}.json`
    await writeFile(join(directory, file), 'broken')
    await assert.rejects(archive.get('user-one'), /could not be decrypted/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
