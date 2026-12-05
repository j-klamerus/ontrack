/** Defines setup-guide ordering, tour content, and short-lived OAuth return state. */
export type SetupPage = 'Dashboard' | 'Inbox' | 'Commitments' | 'Calendar' | 'Premium' | 'Settings'
export type SetupStep = 'welcome' | 'gmail' | 'calendar' | 'tour' | 'done'
export type SetupConnectionStep = 'gmail' | 'calendar'

export const SETUP_STEPS: SetupStep[] = ['welcome', 'gmail', 'calendar', 'tour', 'done']

export type SetupTourPage = {
  page: SetupPage
  title: string
  summary: string
  tips: string[]
}

export const SETUP_TOUR_PAGES: SetupTourPage[] = [
  {
    page: 'Dashboard',
    title: 'Dashboard',
    summary: 'Your overview: what is coming up and what needs a decision.',
    tips: [
      'Upcoming events and commitments are summarized at the top.',
      'Suggestions found in your email appear here for review. Confirm to add them to your planner, or dismiss them.',
      'The summary cards update after you scan your inbox.'
    ]
  },
  {
    page: 'Inbox',
    title: 'Inbox',
    summary: 'Scan Gmail and see your emails sorted by what matters.',
    tips: [
      'Use Scan emails to analyze your newest Gmail messages. Already-analyzed emails are not scanned again.',
      'Select an email to read its summary and details; unread messages are marked read when opened. You can also mark them read or unread.',
      'Analyzed emails are saved on this backend, so they are still here when you come back.'
    ]
  },
  {
    page: 'Commitments',
    title: 'Commitments',
    summary: 'Track assignments, deadlines and other things you owe.',
    tips: [
      'Add commitments yourself, or review the ones suggested from your email.',
      'Commitments are grouped by category so you can see what is due next.',
      'Use View in Calendar to jump to the matching event.'
    ]
  },
  {
    page: 'Calendar',
    title: 'Calendar',
    summary: 'Your events alongside your Google Calendar.',
    tips: [
      'Add and edit events, filtered by category.',
      'With Google Calendar connected, your calendar events appear here and you can send On Track events to it.',
      'After a Gmail scan, scheduled events with a clear date and time can be suggested here for you to accept or dismiss.'
    ]
  },
  {
    page: 'Premium',
    title: 'Premium Features',
    summary: 'Tune how email scanning works.',
    tips: [
      'Choose how many emails each scan covers.',
      'Set up custom email rules and spam or phishing protection.'
    ]
  },
  {
    page: 'Settings',
    title: 'Settings',
    summary: 'Connections, categories and preferences live here.',
    tips: [
      'Reconnect Gmail or Google Calendar and pick which calendar On Track uses.',
      'Manage event categories, reminders and the dark theme.',
      'You can run this setup again any time with the Setup guide button.'
    ]
  }
]

const SETUP_RESUME_KEY = 'ontrack-setup-guide-resume'
const SETUP_RESUME_MAX_AGE_MS = 10 * 60 * 1000

/** Remember the connection step so the guide can reopen after the Google redirect. */
export function saveSetupResume(step: SetupConnectionStep, now = Date.now()): void {
  try {
    sessionStorage.setItem(SETUP_RESUME_KEY, JSON.stringify({ step, createdAt: now }))
  } catch {
    // Without sessionStorage the guide simply won't reopen after the redirect.
  }
}

/** Read the saved step without consuming it; stale or malformed values are ignored. */
export function readSetupResume(now = Date.now()): SetupConnectionStep | null {
  try {
    const saved = sessionStorage.getItem(SETUP_RESUME_KEY)
    if (!saved) return null
    const value: unknown = JSON.parse(saved)
    if (typeof value !== 'object' || value === null) return null
    const { step, createdAt } = value as { step?: unknown; createdAt?: unknown }
    if (step !== 'gmail' && step !== 'calendar') return null
    if (typeof createdAt !== 'number') return null
    const age = now - createdAt
    return age >= 0 && age <= SETUP_RESUME_MAX_AGE_MS ? step : null
  } catch {
    return null
  }
}

export function clearSetupResume(): void {
  try {
    sessionStorage.removeItem(SETUP_RESUME_KEY)
  } catch {
    // Nothing to clear without sessionStorage.
  }
}

/** Returns the following guide step, capped at the final step. */
export function getNextSetupStep(step: SetupStep): SetupStep {
  return SETUP_STEPS[Math.min(SETUP_STEPS.indexOf(step) + 1, SETUP_STEPS.length - 1)]
}

/** Returns the preceding guide step, capped at the first step. */
export function getPreviousSetupStep(step: SetupStep): SetupStep {
  return SETUP_STEPS[Math.max(SETUP_STEPS.indexOf(step) - 1, 0)]
}
