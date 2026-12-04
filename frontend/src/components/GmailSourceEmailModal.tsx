import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import type { DashboardSuggestion } from '../types/dashboardSuggestion'
import type { GmailAnalysis } from '../services/gmailAnalysis'
import { getSavedGmailAnalyses } from '../services/gmailAnalysis'
import { findSourceGmailAnalysis } from '../services/gmailCommitmentSuggestions'
import '../styles/GmailSourceEmailModal.css'

export type GmailCommitmentSuggestion = Extract<DashboardSuggestion, { kind: 'Commitment' }>

export type GmailSourceEmailReference = {
  title: string
  date: string
  time: string
  description?: string
  sourceEmailId?: number
  sourceGmailId?: string
}

type GmailSourceEmailModalProps = {
  source: GmailSourceEmailReference
  onClose: () => void
}

function formatReceivedAt(value: string | null): string {
  if (!value) return 'Date unavailable'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString()
}

function GmailSourceEmailModal({ source, onClose }: GmailSourceEmailModalProps) {
  const [email, setEmail] = useState<GmailAnalysis | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const { sourceEmailId, sourceGmailId } = source

  useEffect(() => {
    let isActive = true

    const loadSourceEmail = async () => {
      try {
        const analyses = await getSavedGmailAnalyses()
        const sourceEmail = findSourceGmailAnalysis(analyses, { sourceEmailId, sourceGmailId })
        if (!sourceEmail) {
          throw new Error('This source email is no longer available in the saved Gmail archive.')
        }
        if (isActive) setEmail(sourceEmail)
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
  }, [sourceEmailId, sourceGmailId])

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [onClose])

  const dueLabel = `Due ${source.date}${source.time ? ` at ${source.time}` : ''}`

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
            <p className="gmail-source-modal-kicker">Source email</p>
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
              <p className="gmail-source-modal-kicker">Suggested commitment</p>
              <h3>{source.title}</h3>
              <p className="gmail-source-commitment-date">{dueLabel}</p>
              <p>{source.description || 'No additional commitment details were extracted.'}</p>
            </section>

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
