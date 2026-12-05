/** Maps Supabase's user metadata into the read-only profile shown in the app. */
import type { User } from '@supabase/supabase-js'
import type { UserProfile } from '../types/user'

export const SETTINGS_STORAGE_KEY = 'ontrack-demo-settings'

/** Prefers `full_name`, then `name`, and falls back to an empty name and account email. */
export function getUserProfile(user: User): UserProfile {
  const fullName: unknown = user.user_metadata?.full_name
  const name: unknown = user.user_metadata?.name

  return {
    name: typeof fullName === 'string' && fullName.trim()
      ? fullName.trim()
      : typeof name === 'string'
        ? name.trim()
        : '',
    email: user.email?.trim() ?? ''
  }
}
