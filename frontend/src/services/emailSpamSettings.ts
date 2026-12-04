// Browser persistence and validation for spam rules and exact blocked sender addresses.
import type { EmailPriority } from '../types/email'
import type { EmailSpamPriorityThreshold, EmailSpamRule, EmailSpamSettings } from '../types/emailRule'
import { getUserDataItem, setUserDataItem } from './userData'
import { deduplicateBlockedSenders, deduplicateEmailSpamRules } from './emailRuleDeduplication'

const STORAGE_KEY = 'ontrack-email-spam-settings'
const emptySettings: EmailSpamSettings = {
  rules: [],
  blockedSenders: [],
  spamPriorityThreshold: 'Medium',
  showSpam: false
}
const priorityOrder: Record<Exclude<EmailSpamPriorityThreshold, 'Never' | 'Always'>, number> = {
  High: 0,
  Medium: 1,
  Low: 2
}

type JsonRecord = Record<string, unknown>

// Narrow persisted JSON values before validating their settings fields.
const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

// Accept ordinary email-address form without allowing whitespace or multiple separators.
const isValidSenderAddress = (address: string) =>
  address.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address.trim())

// Check the spam-rule fields before evaluating their pattern.
const isEmailSpamRule = (value: unknown): value is EmailSpamRule =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  value.id.length > 0 &&
  value.id.length <= 100 &&
  typeof value.enabled === 'boolean' &&
  ['sender', 'email', 'subject', 'body', 'subjectOrBody'].includes(String(value.field)) &&
  ['contains', 'regex'].includes(String(value.operator)) &&
  typeof value.pattern === 'string'

// Reject malformed patterns and sender addresses before saving or sending them to the backend.
function validateSettings(settings: unknown): asserts settings is EmailSpamSettings {
  if (
    !isRecord(settings) ||
    !Array.isArray(settings.rules) ||
    !Array.isArray(settings.blockedSenders) ||
    !['Never', 'High', 'Medium', 'Low', 'Always'].includes(String(settings.spamPriorityThreshold)) ||
    typeof settings.showSpam !== 'boolean' ||
    settings.rules.length > 50 ||
    settings.blockedSenders.length > 200
  ) {
    throw new Error('Saved email spam settings have an invalid format.')
  }

  settings.rules.forEach((value) => {
    if (!isEmailSpamRule(value) || !value.pattern.trim()) {
      throw new Error('An email spam rule has an invalid format.')
    }

    if (value.pattern.length > 200) {
      throw new Error('Spam rule patterns must be 200 characters or fewer.')
    }

    if (value.operator === 'regex') {
      try {
        new RegExp(value.pattern, 'i')
      } catch {
        throw new Error(`The spam regex pattern "${value.pattern}" is invalid.`)
      }
    }
  })

  if (
    !settings.blockedSenders.every(
      (address) => typeof address === 'string' && isValidSenderAddress(address)
    )
  ) {
    throw new Error('A blocked sender must be a valid email address.')
  }
}

/** Loads saved spam rules and sender blocks; a browser with no saved settings starts empty. */
export function getEmailSpamSettings(): EmailSpamSettings {
  const savedSettings = getUserDataItem(STORAGE_KEY)
  if (!savedSettings) {
    return emptySettings
  }

  let parsedSettings: unknown
  try {
    parsedSettings = JSON.parse(savedSettings)
  } catch {
    throw new Error('Saved email spam settings could not be read.')
  }

  const normalizedSettings = isRecord(parsedSettings)
    ? {
        ...parsedSettings,
        spamPriorityThreshold: parsedSettings.spamPriorityThreshold === undefined
          ? 'Medium'
          : parsedSettings.spamPriorityThreshold,
        showSpam: parsedSettings.showSpam === undefined ? false : parsedSettings.showSpam
      }
    : parsedSettings
  validateSettings(normalizedSettings)
  const uniqueSettings = {
    ...normalizedSettings,
    rules: deduplicateEmailSpamRules(normalizedSettings.rules),
    blockedSenders: deduplicateBlockedSenders(normalizedSettings.blockedSenders)
  }
  if (
    uniqueSettings.rules.length !== normalizedSettings.rules.length ||
    uniqueSettings.blockedSenders.length !== normalizedSettings.blockedSenders.length
  ) {
    setUserDataItem(STORAGE_KEY, JSON.stringify(uniqueSettings))
  }
  return uniqueSettings
}

/** Validates the complete spam configuration before storing it in this browser. */
export function saveEmailSpamSettings(settings: EmailSpamSettings): EmailSpamSettings {
  validateSettings(settings)
  const uniqueSettings = {
    ...settings,
    rules: deduplicateEmailSpamRules(settings.rules),
    blockedSenders: deduplicateBlockedSenders(settings.blockedSenders)
  }
  setUserDataItem(STORAGE_KEY, JSON.stringify(uniqueSettings))
  return uniqueSettings
}

/** Save the Inbox visibility toggle without replacing the rest of the spam configuration. */
export function saveEmailSpamVisibility(showSpam: boolean): void {
  saveEmailSpamSettings({ ...getEmailSpamSettings(), showSpam })
}

/** Whether a priority meets the configured exception for spam hidden from the regular list. */
export function meetsSpamPriorityThreshold(
  priority: EmailPriority | null,
  threshold: EmailSpamPriorityThreshold
): boolean {
  if (threshold === 'Never') return false
  if (threshold === 'Always') return true
  return priority !== null && priorityOrder[priority] <= priorityOrder[threshold]
}

export function shouldShowSpamInRegularList(
  isSpam: boolean,
  priority: EmailPriority | null,
  showSpam: boolean,
  threshold: EmailSpamPriorityThreshold
): boolean {
  return !isSpam || showSpam || meetsSpamPriorityThreshold(priority, threshold)
}
