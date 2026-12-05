/** Gmail connection status, account profile, and connect/disconnect controls. */
import { Mail } from 'lucide-react'
import type { UserProfile } from '../../types/user'
import { MIN_EMAIL_SCAN_LIMIT, MAX_EMAIL_SCAN_LIMIT } from '../../services/emailScanLimit'

type GmailConnectionCardProps = {
  user: UserProfile
  connected: boolean
  busyAction: 'connect' | 'disconnect' | null
  error: string | null
  onConnect: () => void
  onDisconnect: () => void
}

/** Render the current Gmail state while the parent owns OAuth and disconnect actions. */
function GmailConnectionCard({ user, connected, busyAction, error, onConnect, onDisconnect }: GmailConnectionCardProps) {
  return (
    <section className="settings-card gmail-connection-card" aria-labelledby="gmail-connection-heading">
      <div className="gmail-connection-main">
        <div className="gmail-connection-icon">
          <Mail size={26} strokeWidth={1.8} aria-hidden="true" />
        </div>
        <div className="gmail-connection-copy">
          <p className="settings-eyebrow">EMAIL INTEGRATION</p>
          <div className="gmail-connection-title-row">
            <h2 id="gmail-connection-heading">Connect Gmail</h2>
            <span className={`status-pill ${connected ? 'connected' : 'disconnected'}`}>
              {connected ? 'Connected' : 'Not connected'}
            </span>
          </div>
          <p className="gmail-connection-description">
            Choose a scan size from {MIN_EMAIL_SCAN_LIMIT} to {MAX_EMAIL_SCAN_LIMIT} in Premium. On Track analyzes Gmail
            messages and can update their read status; it will not send email. Analyzed emails are saved encrypted on this
            backend. Dated commitments are sent to Commitments for your review.
          </p>
          <section className="gmail-account-profile" aria-labelledby="student-profile-heading">
            <div className="gmail-account-profile-heading">
              <h3 id="student-profile-heading">Student profile</h3>
              <p>From your signed-in account</p>
            </div>
            <dl className="gmail-account-profile-fields">
              <div>
                <dt>Student name</dt>
                <dd>{user.name || 'Not available'}</dd>
              </div>
              <div>
                <dt>Email address</dt>
                <dd>{user.email || 'Not available'}</dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
      <div className="gmail-connection-action">
        {connected && (
          <button
            type="button"
            className="secondary-button"
            onClick={onDisconnect}
            disabled={busyAction !== null}
          >
            {busyAction === 'disconnect' ? 'Disconnecting...' : 'Disconnect Gmail'}
          </button>
        )}
        <button
          type="button"
          className="primary-button"
          onClick={onConnect}
          disabled={busyAction !== null}
        >
          {busyAction === 'connect' ? 'Connecting...' : connected ? 'Reconnect Gmail' : 'Connect Gmail'}
        </button>
      </div>
      {error && <p className="settings-error gmail-connection-error" role="alert">{error}</p>}
    </section>
  )
}

export default GmailConnectionCard
