/** Display formatting for Dashboard date/time values. */
import { parseDashboardDateTime } from './types'

/** Format a validated date/time or return a placeholder for invalid input. */
export const formatDateTime = (date: string, time: string) => {
  const dateTime = parseDashboardDateTime(date, time)
  if (!dateTime) return 'Date unavailable'

  return new Intl.DateTimeFormat('en-US', time
    ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { month: 'short', day: 'numeric' }
  ).format(dateTime)
}
