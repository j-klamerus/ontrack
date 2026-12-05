/** Dashboard summary and planner-item models plus date and conversion helpers. */
import type { CalendarEvent, EventCategory } from '../../types/calendarEvent'
import type { Commitment, Priority } from '../../types/commitment'

export type DashboardSummary = {
  totalEmails: number | null
  highPriorityEmails: number | null
  commitments: number
  events: number
}

type DashboardUpcomingItemBase = {
  id: string
  title: string
  date: string
  time: string
  subtitle?: string
  description?: string
  allDay?: boolean
  status?: string
}

export type DashboardUpcomingItem = DashboardUpcomingItemBase & (
  | { kind: 'Commitment'; sourceId: number; category: EventCategory; priority: Priority }
  | { kind: 'Calendar event'; sourceId: number | string; category: EventCategory; priority: Priority }
)

/** Map a stored commitment into the shared upcoming-item view model. */
export const toUpcomingCommitment = (commitment: Commitment): DashboardUpcomingItem => ({
  id: `commitment-${commitment.id}`,
  sourceId: commitment.id,
  title: commitment.name,
  date: commitment.dueDate,
  time: commitment.dueTime,
  subtitle: [
    commitment.course,
    commitment.sourceEmail ? `From: ${commitment.sourceEmail}` : ''
  ].filter(Boolean).join(' · '),
  description: commitment.description,
  status: commitment.completed ? 'Completed' : undefined,
  kind: 'Commitment',
  category: commitment.category,
  priority: commitment.priority
})

/** Map a local or Google Calendar event into the shared upcoming-item view model. */
export const toUpcomingEvent = (event: CalendarEvent): DashboardUpcomingItem => ({
  id: `event-${event.id}`,
  sourceId: event.id,
  title: event.title,
  date: event.date,
  time: event.time,
  subtitle: event.googleSourceId !== undefined ? `${event.course} · Google copy` : event.course,
  description: event.description,
  allDay: event.googleAllDay,
  kind: 'Calendar event',
  category: event.category,
  priority: event.priority
})

/** Parse a date and optional 24-hour time, rejecting malformed or normalized dates. */
export const parseDashboardDateTime = (date: string, time: string): Date | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null

  const parsed = new Date(`${date}T${time || '00:00'}:00`)
  if (Number.isNaN(parsed.getTime())) return null

  const [year, month, day] = date.split('-').map(Number)
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() + 1 !== month ||
    parsed.getDate() !== day
  ) {
    return null
  }

  return parsed
}

/** Check against the current instant; date-only items remain upcoming through their day. */
export const isUpcoming = ({ date, time }: DashboardUpcomingItem) => {
  const dueAt = parseDashboardDateTime(date, time)
  if (!dueAt) return false

  if (!time) {
    const startOfToday = new Date()
    startOfToday.setHours(0, 0, 0, 0)
    return dueAt >= startOfToday
  }

  return dueAt >= new Date()
}
