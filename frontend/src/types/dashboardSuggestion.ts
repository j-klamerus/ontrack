import type { EventCategory, EventPriority } from './calendarEvent'

export type DashboardSuggestionSourceEmail = {
  sourceEmailId?: number
  sourceGmailId?: string
  sender?: string
}

type DashboardSuggestionBase = {
  id: number
  title: string
  description: string
  date: string
  time: string
  sourceEmailId: number
  sourceEmail?: string
  sourceGmailId?: string
  sourceEmailUrl?: string
  sourceEmails?: DashboardSuggestionSourceEmail[]
}

export type DashboardSuggestion =
  | (DashboardSuggestionBase & {
      kind: 'Commitment'
      category: EventCategory
      priority: EventPriority
    })
  | (DashboardSuggestionBase & {
      kind: 'Calendar event'
      course: string
      category: EventCategory
      priority: EventPriority
    })
