/** Shared token store used by both the Gmail and Google Calendar connections. */
import { resolve } from 'node:path'
import { createConnectionTokenStore } from './connectionStore.js'

export const connectionStore = await createConnectionTokenStore(resolve('.ontrack-data', 'connections'))
