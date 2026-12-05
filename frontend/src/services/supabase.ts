/**
 * Configures the browser Supabase client and preserves only a short-lived sign-in
 * snapshot when Google OAuth temporarily leaves the application.
 */
import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()
const GMAIL_OAUTH_SESSION_KEY = 'ontrack-gmail-oauth-session'
const CALENDAR_OAUTH_SESSION_KEY = 'ontrack-calendar-oauth-session'
const OAUTH_SESSION_MAX_AGE_MS = 10 * 60 * 1000
type GoogleConnection = 'gmail' | 'calendar'

type TemporaryAuthSession = {
  accessToken: string
  refreshToken: string
  createdAt: number
}

const isTemporaryAuthSession = (value: unknown): value is TemporaryAuthSession =>
  typeof value === 'object' &&
  value !== null &&
  'accessToken' in value &&
  typeof value.accessToken === 'string' &&
  'refreshToken' in value &&
  typeof value.refreshToken === 'string' &&
  'createdAt' in value &&
  typeof value.createdAt === 'number'

const supabase = supabaseUrl && supabaseAnonKey
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        // Require sign-in after each page load instead of restoring a prior session.
        persistSession: false
      }
    })
  : null

export const isSupabaseConfigured = supabase !== null

/** Return the configured client, or fail explicitly when frontend credentials are absent. */
export function getSupabaseClient() {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in frontend/.env, then restart Vite.'
    )
  }

  return supabase
}

/** Keeps the current sign-in only long enough to survive a Google connection redirect. */
export async function preserveSessionForGoogleOAuthRedirect(connection: GoogleConnection): Promise<void> {
  const { data, error } = await getSupabaseClient().auth.getSession()
  if (error) throw error
  if (!data.session) throw new Error(`Sign in before connecting ${connection === 'gmail' ? 'Gmail' : 'Google Calendar'}.`)

  const key = connection === 'gmail' ? GMAIL_OAUTH_SESSION_KEY : CALENDAR_OAUTH_SESSION_KEY
  sessionStorage.setItem(key, JSON.stringify({
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
    createdAt: Date.now()
  }))
}

/** Restores a temporary sign-in only on return from the matching Google connection. */
export async function restoreSessionAfterGoogleOAuthRedirect(): Promise<GoogleConnection | null> {
  const url = new URL(window.location.href)
  const connection: GoogleConnection | null = url.searchParams.has('gmail')
    ? 'gmail'
    : url.searchParams.has('calendar_connection') ? 'calendar' : null
  if (!connection) return null

  const key = connection === 'gmail' ? GMAIL_OAUTH_SESSION_KEY : CALENDAR_OAUTH_SESSION_KEY
  const label = connection === 'gmail' ? 'Gmail' : 'Google Calendar'
  const savedSession = sessionStorage.getItem(key)
  sessionStorage.removeItem(key)
  if (connection === 'gmail') {
    url.searchParams.delete('gmail')
    window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`)
  }

  if (!savedSession) {
    throw new Error(`Could not restore your On Track sign-in after ${label} authorization. Please sign in again.`)
  }

  let parsedSession: unknown
  try {
    parsedSession = JSON.parse(savedSession)
  } catch {
    throw new Error('Temporary On Track sign-in data was invalid. Please sign in again.')
  }
  if (!isTemporaryAuthSession(parsedSession)) {
    throw new Error('Temporary On Track sign-in data was invalid. Please sign in again.')
  }

  const sessionAge = Date.now() - parsedSession.createdAt
  if (sessionAge < 0 || sessionAge > OAUTH_SESSION_MAX_AGE_MS) {
    throw new Error(`Your On Track sign-in expired during ${label} authorization. Please sign in again.`)
  }

  const { error } = await getSupabaseClient().auth.setSession({
    access_token: parsedSession.accessToken,
    refresh_token: parsedSession.refreshToken
  })
  if (error) {
    throw new Error(`Could not restore your On Track sign-in after ${label} authorization: ${error.message}`)
  }
  return connection
}
