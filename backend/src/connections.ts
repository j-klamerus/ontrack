/** Shared token store used by both the Gmail and Google Calendar connections. */
import { resolve } from 'node:path'
import { ConnectionTokenStore, resolveConnectionStoreKey } from './connectionStore.js'
import { EmailArchive } from './emailArchive.js'

const connectionDirectory = resolve('.ontrack-data', 'connections')
const key = await resolveConnectionStoreKey(connectionDirectory, process.env.CONNECTION_STORE_KEY)
export const connectionStore = new ConnectionTokenStore(connectionDirectory, key)
export const emailArchive = new EmailArchive(resolve('.ontrack-data', 'email-archive'), key)
