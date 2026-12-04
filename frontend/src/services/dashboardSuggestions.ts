import { getReviewedSuggestionIds } from './reviewedSuggestions'
import { getGmailCommitmentSuggestions } from './gmailCommitmentSuggestions'
import { getGmailEventSuggestions } from './gmailEventSuggestions'
import { consolidateCommitmentSuggestions } from './commitmentConsolidation'
import { getCommitments } from './commitments'
import { getCalendarEvents } from './calendarEvents'
import type { DashboardSuggestion } from '../types/dashboardSuggestion'
import type { CalendarEvent } from '../types/calendarEvent'

type CalendarEventSuggestion = Extract<DashboardSuggestion, { kind: 'Calendar event' }>

function consolidateEventSuggestions(
  suggestions: CalendarEventSuggestion[],
  reviewedIds: ReadonlySet<number>,
  existingEvents: CalendarEvent[]
): CalendarEventSuggestion[] {
  const groups: CalendarEventSuggestion[][] = []
  for (const suggestion of suggestions) {
    const group = groups.find((members) => {
      const existing = members[0]
      return existing.date === suggestion.date &&
        existing.time === suggestion.time &&
        existing.title.trim().toLowerCase() === suggestion.title.trim().toLowerCase() &&
        (existing.course === suggestion.course || existing.course === 'General' || suggestion.course === 'General')
    })
    if (group) group.push(suggestion)
    else groups.push([suggestion])
  }

  const priorityRank = { Low: 1, Medium: 2, High: 3 }
  return groups.flatMap((group) => {
    if (group.some((suggestion) => reviewedIds.has(suggestion.id))) return []
    const representative = group.find((suggestion) => suggestion.course !== 'General') ?? group[0]
    if (!representative) return []
    if (existingEvents.some((event) =>
      event.date === representative.date &&
      event.time === representative.time &&
      event.title.trim().toLowerCase() === representative.title.trim().toLowerCase()
    )) return []
    const priority = group.reduce(
      (best, suggestion) => priorityRank[suggestion.priority] > priorityRank[best]
        ? suggestion.priority
        : best,
      representative.priority
    )
    const emailCount = new Set(group.map((suggestion) => suggestion.sourceEmailId)).size
    const details = [...new Set(group.map((suggestion) => suggestion.description.trim()).filter(Boolean))]
      .slice(0, 3)
    return [{
      ...representative,
      priority,
      sourceEmails: [...new Map(group.map((suggestion) => [
        suggestion.sourceEmailId,
        {
          sourceEmailId: suggestion.sourceEmailId,
          ...(suggestion.sourceGmailId ? { sourceGmailId: suggestion.sourceGmailId } : {}),
          ...(suggestion.sourceEmail ? { sender: suggestion.sourceEmail } : {})
        }
      ])).values()],
      description: [
        ...(emailCount > 1 ? [`Also mentioned in ${emailCount} emails.`] : []),
        ...details
      ].join(' ').slice(0, 500)
    }]
  })
}

/** Returns unreviewed commitment suggestions from this user's Gmail, one per real-world commitment. */
export async function getDashboardSuggestions(): Promise<DashboardSuggestion[]> {
  const reviewedIds = getReviewedSuggestionIds()
  const [existingCommitments, existingEvents] = await Promise.all([
    getCommitments(),
    getCalendarEvents()
  ])
  const commitments = consolidateCommitmentSuggestions(
    getGmailCommitmentSuggestions(),
    reviewedIds,
    existingCommitments
  )
  const events = consolidateEventSuggestions(getGmailEventSuggestions(), reviewedIds, existingEvents)
  return [...commitments, ...events]
}
