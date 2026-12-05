/** Loads archived Gmail messages associated with a planner suggestion for source review. */
import { useEffect, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import type { DashboardSuggestion } from '../types/dashboardSuggestion'
import type { DashboardSuggestionSourceEmail } from '../types/dashboardSuggestion'
import type { GmailAnalysis } from '../services/gmailAnalysis'
import { getSavedGmailAnalyses } from '../services/gmailAnalysis'
import { findSourceGmailAnalysis } from '../services/gmailCommitmentSuggestions'
import '../styles/GmailSourceEmailModal.css'

export type GmailCommitmentSuggestion = Extract<DashboardSuggestion, { kind: 'Commitment' }>

export type GmailSourceEmailReference = {
  kind?: DashboardSuggestion['kind']
  title: string
  date: string
  time: string
  description?: string
  sourceEmail?: string
  sourceEmailId?: number
  sourceGmailId?: string
  sourceEmails?: DashboardSuggestionSourceEmail[]
}

type GmailSourceEmailModalProps = {
  source: GmailSourceEmailReference
  onClose: () => void
}

/** Format a Gmail timestamp, using a clear placeholder for missing or invalid values. */
function formatReceivedAt(value: string | null): string {
  if (!value) return 'Date unavailable'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString()
}

/** Resolve source references against the saved archive and present matching emails. */
function GmailSourceEmailModal({ source, onClose }: GmailSourceEmailModalProps) {
  const [emails, setEmails] = useState<GmailAnalysis[]>([])
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const { sourceEmailId, sourceGmailId } = source
  const sourceReferences = useMemo(() => source.sourceEmails?.length
    ? source.sourceEmails
    : sourceEmailId !== undefined || sourceGmailId
      ? [{
          ...(sourceEmailId !== undefined ? { sourceEmailId } : {}),
          ...(sourceGmailId ? { sourceGmailId } : {}),
          ...(source.sourceEmail ? { sender: source.sourceEmail } : {})
        }]
      : [], [source.sourceEmails, source.sourceEmail, sourceEmailId, sourceGmailId])
  const email = emails.find((item) => item.id === selectedEmailId) ?? emails[0] ?? null

  useEffect(() => {
    let isActive = true

    /** Load each referenced archived email and report missing sources without losing matches. */
    const loadSourceEmail = async () => {
      try {
        const analyses = await getSavedGmailAnalyses()
        const foundEmails = sourceReferences.flatMap((reference) => {
          const foundEmail = findSourceGmailAnalysis(analyses, reference)
          return foundEmail ? [foundEmail] : []
        })
        if (foundEmails.length === 0) {
          throw new Error(sourceReferences.length === 1
            ? 'This source email is no longer available in the saved Gmail archive.'
            : 'These source emails are no longer available in the saved Gmail archive.')
        }
        if (isActive) {
          setEmails(foundEmails)
          setSelectedEmailId(foundEmails[0].id)
          if (foundEmails.length < sourceReferences.length) {
            const missingCount = sourceReferences.length - foundEmails.length
            setError(`${missingCount} source email${missingCount === 1 ? ' is' : 's are'} no longer available in the saved archive.`)
          }
        }
      } catch (loadError) {
        if (isActive) {
          setError(loadError instanceof Error ? loadError.message : 'Unable to load the source email.')
        }
      } finally {
        if (isActive) setIsLoading(false)
      }
    }

    void loadSourceEmail()
    return () => {
      isActive = false
    }
  }, [sourceReferences])

  useEffect(() => {
    /** Close the source dialog when Escape is pressed. */
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  const dueLabel = source.kind === 'Calendar event'
    ? `Scheduled ${source.date}${source.time ? ` at ${source.time}` : ''}`
    : `Due ${source.date}${source.time ? ` at ${source.time}` : ''}`

  return (
    <div
      className="gmail-source-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        className="gmail-source-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gmail-source-modal-title"
      >
        <header className="gmail-source-modal-header">
          <div>
            <p className="gmail-source-modal-kicker">
              {sourceReferences.length > 1 ? `Source emails (${sourceReferences.length})` : 'Source email'}
            </p>
            <h2 id="gmail-source-modal-title">{email?.subject || 'Email details'}</h2>
          </div>
          <button type="button" className="gmail-source-modal-close" onClick={onClose} aria-label="Close email">
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        {isLoading && <p className="gmail-source-modal-status" role="status">Loading source email...</p>}
        {error && <p className="gmail-source-modal-error" role="alert">{error}</p>}

        {email && (
          <div className="gmail-source-modal-content">
            <section className="gmail-source-commitment">
              <p className="gmail-source-modal-kicker">
                {source.kind === 'Calendar event' ? 'Suggested event' : 'Suggested commitment'}
              </p>
              <h3>{source.title}</h3>
              <p className="gmail-source-commitment-date">{dueLabel}</p>
              <p>{source.description || 'No additional details were extracted.'}</p>
            </section>

            {emails.length > 1 && (
              <div className="gmail-source-email-list" role="group" aria-label="Source emails">
                {emails.map((sourceEmail, index) => (
                  <button
                    key={sourceEmail.id}
                    type="button"
                    className="gmail-source-email-choice"
                    aria-pressed={sourceEmail.id === selectedEmailId}
                    onClick={() => setSelectedEmailId(sourceEmail.id)}
                  >
                    <span>{sourceEmail.subject || '(no subject)'}</span>
                    <span>{sourceEmail.sender} · {formatReceivedAt(sourceEmail.receivedAt)} · Email {index + 1}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="gmail-source-email-meta">
              <p><strong>From</strong><span>{email.sender}</span></p>
              <p><strong>Received</strong><span>{formatReceivedAt(email.receivedAt)}</span></p>
            </div>

            {email.summary && (
              <section className="gmail-source-email-summary">
                <h3>Email summary</h3>
                <p>{email.summary}</p>
              </section>
            )}

            <section className="gmail-source-email-body">
              <h3>Message</h3>
              {email.body.trim()
                ? email.body.split(/\r?\n/).map((line, index) => (
                    <p key={`source-email-line-${index}`}>{line || ' '}</p>
                  ))
                : <p>The message body is unavailable.</p>}
            </section>
          </div>
        )}
      </section>
    </div>
  )
}

export default GmailSourceEmailModal
