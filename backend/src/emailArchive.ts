/**
 * Stores each user's bounded Gmail analysis archive as an authenticated encrypted
 * file and serializes archive reads, merges, and clears.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { EmailForAnalysis } from './services/gmail.js'
import type { EmailAnalysis } from './services/gemini.js'

export type ArchivedEmail = EmailForAnalysis & EmailAnalysis & { analysisVersion?: number }

/** Encrypts each account's archive and serializes read/merge/write operations. */
export class EmailArchive {
  private queue: Promise<void> = Promise.resolve()

  constructor(private readonly directory: string, private readonly key: Buffer) {}

  private pathFor(userId: string): string {
    return join(this.directory, `${createHash('sha256').update(userId).digest('hex')}.json`)
  }

  /** Serialize operations while allowing the queue to continue after a rejected operation. */
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation)
    this.queue = result.then(() => undefined, () => undefined)
    return result
  }

  /** Decrypt one user's file and fail explicitly if its envelope or contents are invalid. */
  private async read(userId: string): Promise<ArchivedEmail[]> {
    let contents: string
    try {
      contents = await readFile(this.pathFor(userId), 'utf8')
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return []
      throw error
    }

    try {
      const envelope: unknown = JSON.parse(contents)
      if (typeof envelope !== 'object' || envelope === null ||
          !('v' in envelope) || envelope.v !== 1 ||
          !('iv' in envelope) || typeof envelope.iv !== 'string' ||
          !('tag' in envelope) || typeof envelope.tag !== 'string' ||
          !('data' in envelope) || typeof envelope.data !== 'string') throw new Error('Invalid archive')
      const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(envelope.iv, 'base64'))
      decipher.setAAD(Buffer.from(`email-archive:${userId}`))
      decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'))
      const plaintext = Buffer.concat([decipher.update(Buffer.from(envelope.data, 'base64')), decipher.final()])
      const value: unknown = JSON.parse(plaintext.toString('utf8'))
      if (!Array.isArray(value) || !value.every(isArchivedEmail)) throw new Error('Invalid archive contents')
      return value
    } catch (error) {
      throw new Error('Saved email archive could not be decrypted or is invalid. Check the connection store key.', { cause: error })
    }
  }

  /** Read and validate one user's archive; absent files represent an empty archive. */
  get(userId: string): Promise<ArchivedEmail[]> {
    return this.enqueue(() => this.read(userId))
  }

  /** Delete this account's encrypted archive file; a missing file is already cleared. */
  clear(userId: string): Promise<void> {
    return this.enqueue(async () => {
      try {
        await unlink(this.pathFor(userId))
      } catch (error) {
        if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
      }
    })
  }

  /** Merge by Gmail ID, keep the newest 100, and atomically encrypt the archive. */
  merge(userId: string, emails: ArchivedEmail[]): Promise<ArchivedEmail[]> {
    return this.enqueue(async () => {
      const existing = await this.read(userId)
      const byId = new Map(existing.map((email) => [email.id, email]))
      for (const email of emails) byId.set(email.id, email)
      const merged = [...byId.values()].sort((a, b) =>
        (Date.parse(b.receivedAt ?? '') || 0) - (Date.parse(a.receivedAt ?? '') || 0)).slice(0, 100)
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', this.key, iv)
      cipher.setAAD(Buffer.from(`email-archive:${userId}`))
      const data = Buffer.concat([cipher.update(JSON.stringify(merged), 'utf8'), cipher.final()])
      const envelope = JSON.stringify({ v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') })
      await mkdir(this.directory, { recursive: true })
      const target = this.pathFor(userId)
      const temporary = `${target}.${randomBytes(12).toString('hex')}.tmp`
      try {
        await writeFile(temporary, envelope, { mode: 0o600, flag: 'wx' })
        await rename(temporary, target)
      } finally {
        try {
          await unlink(temporary)
        } catch (error) {
          if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error
        }
      }
      return merged
    })
  }
}

/** Narrow unknown archive JSON to a plain object before inspecting its fields. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Validate the persisted analysis shape before returning decrypted archive contents. */
function isArchivedEmail(item: unknown): item is ArchivedEmail {
  if (!isRecord(item)) return false
  return typeof item.id === 'string' && item.id.length > 0 &&
    (typeof item.threadId === 'string' || item.threadId === null) &&
    typeof item.sender === 'string' && typeof item.subject === 'string' &&
    (typeof item.receivedAt === 'string' || item.receivedAt === null) &&
    typeof item.read === 'boolean' && typeof item.body === 'string' &&
    typeof item.summary === 'string' &&
    (item.priority === 'High' || item.priority === 'Medium' || item.priority === 'Low') &&
    typeof item.important === 'boolean' &&
    typeof item.spamLikelihood === 'number' && item.spamLikelihood >= 0 && item.spamLikelihood <= 1 &&
    Array.isArray(item.signals) && item.signals.every((signal: unknown) =>
      signal === 'Assignment' || signal === 'Deadline' || signal === 'Exam' ||
      signal === 'Meeting' || signal === 'Appointment' || signal === 'General') &&
    Array.isArray(item.commitments) && item.commitments.every((commitment: unknown) => {
      return isRecord(commitment) && typeof commitment.title === 'string' && typeof commitment.dueAt === 'string' &&
        typeof commitment.confidence === 'number' && commitment.confidence >= 0 && commitment.confidence <= 1 &&
        (commitment.details === undefined ||
          (typeof commitment.details === 'string' && commitment.details.length <= 500))
    }) &&
    (item.events === undefined || (Array.isArray(item.events) && item.events.every((event: unknown) =>
      isRecord(event) && typeof event.title === 'string' && typeof event.date === 'string' &&
      typeof event.time === 'string' && typeof event.course === 'string' &&
      (event.category === 'Exam' || event.category === 'Meeting' ||
        event.category === 'Appointment' || event.category === 'Other') &&
      typeof event.description === 'string' && event.description.length <= 500
    )))
}
