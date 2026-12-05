/** Tracks the account's first-visit greeting separately from its current sign-in session. */
const SEEN_KEY_PREFIX = 'ontrack-welcome-seen:'
const SHOWN_THIS_SESSION_KEY = 'ontrack-welcome-shown-session'

export type WelcomeGreeting = 'Welcome' | 'Welcome back'

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/**
 * "Welcome" on this browser's first visit for the account, "Welcome back" afterwards,
 * and null once it has been shown during the current sign-in session.
 */
export function getWelcomeGreeting(
  userId: string,
  local: KeyValueStorage = localStorage,
  session: KeyValueStorage = sessionStorage
): WelcomeGreeting | null {
  try {
    if (session.getItem(SHOWN_THIS_SESSION_KEY) === userId) return null
    return local.getItem(`${SEEN_KEY_PREFIX}${userId}`) ? 'Welcome back' : 'Welcome'
  } catch {
    return null
  }
}

/** Record that the greeting was shown so it is hidden until the next sign-in. */
export function markWelcomeShown(
  userId: string,
  local: KeyValueStorage = localStorage,
  session: KeyValueStorage = sessionStorage
): void {
  try {
    local.setItem(`${SEEN_KEY_PREFIX}${userId}`, '1')
    session.setItem(SHOWN_THIS_SESSION_KEY, userId)
  } catch {
    // Without browser storage the greeting just keeps showing.
  }
}

/** Call on sign-out so the next sign-in greets the user again. */
export function resetWelcomeSession(session: KeyValueStorage = sessionStorage): void {
  try {
    session.removeItem(SHOWN_THIS_SESSION_KEY)
  } catch {
    // Nothing to reset without sessionStorage.
  }
}
