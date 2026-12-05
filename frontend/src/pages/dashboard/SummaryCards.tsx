/** Dashboard aggregate counts for scanned email, high priority, commitments, and events. */
import { AlertCircle, CalendarDays, ClipboardCheck, Mail } from 'lucide-react'
import type { DashboardSummary } from './types'

type SummaryCardsProps = {
  summary: DashboardSummary
}

/** Render the supplied Dashboard metrics without owning their loading or refresh state. */
function SummaryCards({ summary }: SummaryCardsProps) {
  return (
    <div className="summary-grid">
      <div className="summary-card total-emails">
        <Mail className="summary-icon" size={30} strokeWidth={1.8} />
        <span className="summary-number">
          {summary.totalEmails === null ? '--' : summary.totalEmails.toLocaleString()}
        </span>
        <span className="summary-label">Emails Currently Scanned</span>
      </div>

      <div className="summary-card high-priority">
        <AlertCircle className="summary-icon" size={30} strokeWidth={1.8} />
        <span className="summary-number">
          {summary.highPriorityEmails === null ? '--' : summary.highPriorityEmails.toLocaleString()}
        </span>
        <span className="summary-label">High Priority</span>
      </div>

      <div className="summary-card commitments">
        <ClipboardCheck className="summary-icon" size={30} strokeWidth={1.8} />
        <span className="summary-number">{summary.commitments.toLocaleString()}</span>
        <span className="summary-label">Commitments</span>
      </div>

      <div className="summary-card events">
        <CalendarDays className="summary-icon" size={30} strokeWidth={1.8} />
        <span className="summary-number">{summary.events.toLocaleString()}</span>
        <span className="summary-label">Events</span>
      </div>
    </div>
  )
}

export default SummaryCards
