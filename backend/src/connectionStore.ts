/** Encrypted on-disk storage for Google refresh tokens so connections survive logouts and restarts. */
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export type ConnectionProvider = 'gmail' | 'calendar'

type StoredToken = { v: 1; iv: string; tag: string; data: string }

const keyFileName = 'connection-store.key'
const keySalt = 'ontrack-connection-store'

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

/**
 * Resolve the 32-byte encryption key. A configured secret wins; otherwise a random key
 * file is created next to the data so teammates need no extra setup.
 */
export async function resolveConnectionStoreKey(directory: string, configuredSecret?: string): Promise<Buffer> {
  const secret = configuredSecret?.trim()
  if (secret) {
    return scryptSync(secret, keySalt, 32)
  }

  await mkdir(directory, { recursive: true })
  const keyPath = join(directory, keyFileName)
  try {
    const existing = Buffer.from((await readFile(keyPath, 'utf8')).trim(), 'base64')
    if (existing.length === 32) return existing
  } catch (error) {
    if (!isMissingFile(error)) throw error
  }

  const generated = randomBytes(32)
  await writeFile(keyPath, generated.toString('base64'), { mode: 0o600 })
  return generated
}

/** One AES-256-GCM encrypted file per provider and user; unreadable entries count as disconnected. */
export class ConnectionTokenStore {
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly directory: string,
    private readonly key: Buffer
  ) {}

  private entryName(provider: ConnectionProvider, userId: string): string {
    return `${provider}:${userId}`
  }

  private pathFor(provider: ConnectionProvider, userId: string): string {
    const name = createHash('sha256').update(this.entryName(provider, userId)).digest('hex')
    return join(this.directory, `${name}.json`)
  }

  // Serialize operations so a read never observes a half-finished write.
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation)
    this.queue = result.catch(() => undefined)
    return result
  }

  /** Decrypt one provider/user token; absent or unreadable entries return `null`. */
  async get(provider: ConnectionProvider, userId: string): Promise<string | null> {
    return this.enqueue(async () => {
      let contents: string
      try {
        contents = await readFile(this.pathFor(provider, userId), 'utf8')
      } catch (error) {
        if (isMissingFile(error)) return null
        throw error
      }

      try {
        const stored = JSON.parse(contents) as StoredToken
        if (stored.v !== 1) return null
        const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(stored.iv, 'base64'))
        // Binding the entry name stops a token file from being swapped to another user.
        decipher.setAAD(Buffer.from(this.entryName(provider, userId)))
        decipher.setAuthTag(Buffer.from(stored.tag, 'base64'))
        const token = Buffer.concat([
          decipher.update(Buffer.from(stored.data, 'base64')),
          decipher.final()
        ]).toString('utf8')
        return token || null
      } catch {
        return null
      }
    })
  }

  /** Check whether a readable token exists for this provider and user. */
  async has(provider: ConnectionProvider, userId: string): Promise<boolean> {
    return (await this.get(provider, userId)) !== null
  }

  /** Encrypt and atomically replace a non-empty provider/user refresh token. */
  async set(provider: ConnectionProvider, userId: string, token: string): Promise<void> {
    if (!token) throw new Error('Cannot store an empty token.')

    await this.enqueue(async () => {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', this.key, iv)
      cipher.setAAD(Buffer.from(this.entryName(provider, userId)))
      const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
      const stored: StoredToken = {
        v: 1,
        iv: iv.toString('base64'),
        tag: cipher.getAuthTag().toString('base64'),
        data: data.toString('base64')
      }

      await mkdir(this.directory, { recursive: true })
      const target = this.pathFor(provider, userId)
      const temporary = `${target}.${randomBytes(6).toString('hex')}.tmp`
      await writeFile(temporary, JSON.stringify(stored), { mode: 0o600 })
      await rename(temporary, target)
    })
  }

  /** Delete one provider/user token; missing files are already disconnected. */
  async delete(provider: ConnectionProvider, userId: string): Promise<void> {
    await this.enqueue(async () => {
      try {
        await unlink(this.pathFor(provider, userId))
      } catch (error) {
        if (!isMissingFile(error)) throw error
      }
    })
  }
}

/** Create the store under `directory`, resolving the key from `CONNECTION_STORE_KEY` or a key file. */
export async function createConnectionTokenStore(
  directory: string,
  configuredSecret = process.env.CONNECTION_STORE_KEY
): Promise<ConnectionTokenStore> {
  return new ConnectionTokenStore(directory, await resolveConnectionStoreKey(directory, configuredSecret))
}
