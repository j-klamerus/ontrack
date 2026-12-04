import { getEventCategories } from '../constants/eventCategories'
import type { DashboardSuggestion } from '../types/dashboardSuggestion'
import type { GmailAnalysis } from './gmailAnalysis'
import { getStableGmailNumericId } from './gmailAnalysis'
import { getUserDataItem, setUserDataItem } from './userData'

type GmailEventSuggestion = Extract<DashboardSuggestion, { kind: 'Calendar event' }>
type JsonRecord = Record<string, unknown>

const STORAGE_KEY = 'ontrack-gmail-event-suggestions'
const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isSuggestion = (value: unknown): value is GmailEventSuggestion =>
  isRecord(value) &&
  value.kind === 'Calendar event' &&
  typeof value.id === 'number' &&
  typeof value.title === 'string' &&
  typeof value.description === 'string' &&
  typeof value.date === 'string' &&
  typeof value.time === 'string' &&
  typeof value.course === 'string' &&
  typeof value.sourceEmailId === 'number' &&
  (value.sourceEmail === undefined || typeof value.sourceEmail === 'string') &&
  (value.sourceGmailId === undefined || typeof value.sourceGmailId === 'string') &&
  getEventCategories().includes(String(value.category)) &&
  (value.priority === 'High' || value.priority === 'Medium' || value.priority === 'Low')

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
}

function isValidTime(value: string): boolean {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
}

function getSavedSuggestions(): GmailEventSuggestion[] {
  const saved = getUserDataItem(STORAGE_KEY)
  if (!saved) return []

  let parsed: unknown
  try {
    parsed = JSON.parse(saved)
  } catch {
    throw new Error('Saved Gmail event suggestions could not be read.')
  }
  if (!Array.isArray(parsed) || !parsed.every(isSuggestion)) {
    throw new Error('Saved Gmail event suggestions have an invalid format.')
  }
  return parsed
}

/** Builds scheduled-event suggestions without retaining message bodies or full analyses. */
export function createGmailEventSuggestions(analyses: GmailAnalysis[]): GmailEventSuggestion[] {
  return analyses.flatMap((analysis) => (analysis.events ?? []).flatMap((event) => {
    const title = event.title.trim()
    if (!title || !isValidDate(event.date) || !isValidTime(event.time)) return []

    const senderMatch = /<([^<>]+)>$/.exec(analysis.sender.trim())
    return [{
      id: getStableGmailNumericId(
        `calendar-event:${analysis.id}:${event.date}:${event.time}:${title.toLowerCase()}`
      ),
      kind: 'Calendar event',
      title,
      description: event.description.trim().slice(0, 500),
      date: event.date,
      time: event.time,
      course: event.course.trim() || 'General',
      sourceEmailId: getStableGmailNumericId(analysis.id),
      sourceEmail: senderMatch?.[1].trim() || analysis.sender,
      sourceGmailId: analysis.id,
      category: event.category,
      priority: analysis.priority
    }]
  }))
}

export function getGmailEventSuggestions(): GmailEventSuggestion[] {
  return getSavedSuggestions()
}

/** Saves each scheduled event once; repeated Gmail scans refresh its extracted details. */
export function saveGmailEventSuggestions(analyses: GmailAnalysis[]): number {
  const suggestions = getSavedSuggestions()
  const byId = new Map(suggestions.map((suggestion) => [suggestion.id, suggestion]))
  let addedCount = 0
  let hasChanges = false

  for (const suggestion of createGmailEventSuggestions(analyses)) {
    const existing = byId.get(suggestion.id)
    if (existing) {
      if (JSON.stringify(existing) !== JSON.stringify(suggestion)) {
        byId.set(suggestion.id, suggestion)
        hasChanges = true
      }
      continue
    }
    byId.set(suggestion.id, suggestion)
    addedCount += 1
    hasChanges = true
  }

  if (hasChanges) setUserDataItem(STORAGE_KEY, JSON.stringify([...byId.values()]))
  return addedCount
}
