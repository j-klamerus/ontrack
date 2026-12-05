/** Guided onboarding for Gmail/Calendar connections, calendar selection, and page tours. */
import { useEffect, useRef, useState } from 'react'
import { CalendarDays, CheckCircle2, Mail, X } from 'lucide-react'
import { getGmailConnectionStatus, startGmailConnection } from '../services/gmailAnalysis'
import {
  canWriteGoogleCalendar,
  getGoogleCalendars,
  getGoogleCalendarStatus,
  getSelectedGoogleCalendarId,
  resolveSelectedGoogleCalendar,
  saveSelectedGoogleCalendarId,
  startGoogleCalendarConnection,
  type GoogleCalendarInfo
} from '../services/googleCalendar'
import {
  getNextSetupStep,
  getPreviousSetupStep,
  saveSetupResume,
  SETUP_STEPS,
  SETUP_TOUR_PAGES,
  type SetupConnectionStep,
  type SetupPage,
  type SetupStep
} from '../services/setupGuide'
import { preserveSessionForGoogleOAuthRedirect } from '../services/supabase'
import { MAX_EMAIL_SCAN_LIMIT, MIN_EMAIL_SCAN_LIMIT } from '../services/emailScanLimit'
import '../styles/SetupGuide.css'

type SetupGuideProps = {
  userId: string
  initialStep?: SetupStep
  onNavigate: (page: SetupPage) => void
  onClose: () => void
}

type ConnectionState = 'checking' | 'connected' | 'disconnected' | 'error'

/** Convert unknown failures into a displayable message without hiding Error details. */
const errorMessage = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback

const connectionConfig = {
  gmail: {
    label: 'Gmail',
    icon: Mail,
    check: getGmailConnectionStatus,
    start: startGmailConnection,
    description: `On Track analyzes your Gmail to find assignments, deadlines, and scheduled events, and can update message read status. You choose how many emails each scan covers, from ${MIN_EMAIL_SCAN_LIMIT} to ${MAX_EMAIL_SCAN_LIMIT}.`
  },
  calendar: {
    label: 'Google Calendar',
    icon: CalendarDays,
    check: getGoogleCalendarStatus,
    start: startGoogleCalendarConnection,
    description: 'Connect Google Calendar to see your calendar events in On Track and add events to the calendar you choose.'
  }
} as const

/** Lets the student pick the calendar On Track uses; the choice is saved right away. */
function CalendarChoice({ userId }: { userId: string }) {
  const [calendars, setCalendars] = useState<GoogleCalendarInfo[] | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let active = true
    Promise.all([getGoogleCalendars(), getSelectedGoogleCalendarId(userId)])
      .then(([loadedCalendars, savedId]) => {
        if (!active) return
        setCalendars(loadedCalendars)
        setSelectedId(savedId)
      })
      .catch((loadError: unknown) => {
        if (active) setError(errorMessage(loadError, 'Unable to load your calendars.'))
      })
    return () => { active = false }
  }, [userId])

  /** Save a calendar immediately from the setup guide's dedicated selection step. */
  const handleChange = async (calendarId: string) => {
    setError(null)
    setSaved(false)
    try {
      await saveSelectedGoogleCalendarId(calendarId)
      setSelectedId(calendarId)
      setSaved(true)
    } catch (saveError) {
      setError(errorMessage(saveError, 'Unable to save your calendar choice.'))
    }
  }

  if (error) return <p className="setup-error" role="alert">{error}</p>
  if (!calendars) return <p className="setup-note" role="status">Loading your calendars...</p>
  if (calendars.length === 0) return <p className="setup-note">No Google calendars are available for this account.</p>

  const resolved = resolveSelectedGoogleCalendar(calendars, selectedId)
  return (
    <div className="setup-calendar-choice">
      <label htmlFor="setup-calendar-select">Calendar for On Track</label>
      <select
        id="setup-calendar-select"
        value={resolved?.id ?? ''}
        onChange={(event) => void handleChange(event.target.value)}
      >
        {!resolved && <option value="" disabled>Choose a calendar</option>}
        {calendars.map((calendar) => (
          <option key={calendar.id} value={calendar.id}>
            {calendar.summary}{calendar.primary ? ' (Google primary)' : ''}
            {!canWriteGoogleCalendar(calendar) ? ' (read only)' : ''}
          </option>
        ))}
      </select>
      <p className="setup-note" role="status">
        {saved ? 'Saved. ' : ''}New On Track events are added to this calendar. Read-only calendars can be viewed but not added to.
      </p>
    </div>
  )
}

/** Checks the real connection first so students who are already connected can simply continue. */
function ConnectionStep({ kind, userId }: { kind: SetupConnectionStep; userId: string }) {
  const config = connectionConfig[kind]
  const Icon = config.icon
  const [state, setState] = useState<ConnectionState>('checking')
  const [checkError, setCheckError] = useState<string | null>(null)
  const [connectError, setConnectError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    config.check()
      .then((connected) => {
        if (active) setState(connected ? 'connected' : 'disconnected')
      })
      .catch((error: unknown) => {
        if (!active) return
        setCheckError(errorMessage(error, `Unable to check the ${config.label} connection.`))
        setState('error')
      })
    return () => { active = false }
  }, [config, attempt])

  /** Start provider OAuth, preserve sign-in and guide position, then leave for Google. */
  const handleConnect = async () => {
    setBusy(true)
    setConnectError(null)
    try {
      const authorizationUrl = await config.start()
      await preserveSessionForGoogleOAuthRedirect(kind)
      saveSetupResume(kind)
      window.location.assign(authorizationUrl)
    } catch (error) {
      setConnectError(errorMessage(error, `Unable to start ${config.label} authorization.`))
      setBusy(false)
    }
  }

  /** Re-run the connection status check after a failed lookup. */
  const retryCheck = () => {
    setState('checking')
    setCheckError(null)
    setAttempt((current) => current + 1)
  }

  return (
    <>
      <div className="setup-icon" aria-hidden="true"><Icon size={26} strokeWidth={1.8} /></div>
      <p>{config.description}</p>
      <p className="setup-status" role="status">
        {state === 'checking' && `Checking your ${config.label} connection...`}
        {state === 'connected' && (
          <span className="setup-connected">
            <CheckCircle2 size={18} aria-hidden="true" /> {config.label} is already connected.
          </span>
        )}
        {state === 'disconnected' && `${config.label} is not connected yet.`}
      </p>
      {state === 'error' && (
        <p className="setup-error" role="alert">
          {checkError}{' '}
          <button type="button" className="setup-link-button" onClick={retryCheck}>Try again</button>
        </p>
      )}
      {state === 'connected' && kind === 'calendar' && <CalendarChoice userId={userId} />}
      {connectError && <p className="setup-error" role="alert">{connectError}</p>}
      {(state === 'disconnected' || state === 'connected') && (
        <button
          type="button"
          className={state === 'connected' ? 'secondary-button' : 'primary-button'}
          onClick={handleConnect}
          disabled={busy}
        >
          {busy ? 'Opening Google...' : state === 'connected' ? `Reconnect ${config.label}` : `Connect ${config.label}`}
        </button>
      )}
      {state !== 'connected' && (
        <p className="setup-note">You can skip this and connect later in Settings.</p>
      )}
    </>
  )
}

/** Summarize current Gmail and Calendar connection status after the guide steps. */
function DoneStep() {
  const [status, setStatus] = useState<{ gmail: boolean | null; calendar: boolean | null }>({ gmail: null, calendar: null })

  useEffect(() => {
    let active = true
    /** Resolve one provider check into the corresponding completion summary value. */
    const settle = (check: () => Promise<boolean>, key: 'gmail' | 'calendar') => {
      check()
        .then((connected) => { if (active) setStatus((current) => ({ ...current, [key]: connected })) })
        .catch(() => { if (active) setStatus((current) => ({ ...current, [key]: false })) })
    }
    settle(getGmailConnectionStatus, 'gmail')
    settle(getGoogleCalendarStatus, 'calendar')
    return () => { active = false }
  }, [])

  /** Render one provider's checking/connected/disconnected status. */
  const row = (label: string, connected: boolean | null) => (
    <li>
      <span>{label}</span>
      <span className={`status-pill ${connected ? 'connected' : 'disconnected'}`}>
        {connected === null ? 'Checking...' : connected ? 'Connected' : 'Not connected'}
      </span>
    </li>
  )

  return (
    <>
      <p>You are ready to go. Here is where your connections stand:</p>
      <ul className="setup-summary">
        {row('Gmail', status.gmail)}
        {row('Google Calendar', status.calendar)}
      </ul>
      <p className="setup-note">
        {status.gmail === false
          ? 'Connect Gmail in Settings whenever you are ready, then press Scan emails in the Inbox.'
          : 'Open the Inbox and press Scan emails to analyze your newest messages.'}
        {' '}You can run this guide again from Settings.
      </p>
    </>
  )
}

/** Guided setup: connections in a centered dialog, then a docked tour of the real pages. */
function SetupGuide({ userId, initialStep = 'welcome', onNavigate, onClose }: SetupGuideProps) {
  const [step, setStep] = useState<SetupStep>(initialStep)
  const [tourIndex, setTourIndex] = useState(0)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const tourPage = SETUP_TOUR_PAGES[tourIndex]
  const stepNumber = SETUP_STEPS.indexOf(step) + 1

  useEffect(() => {
    headingRef.current?.focus()
  }, [step, tourIndex])

  // Latest callbacks live in a ref so a re-rendering parent never re-triggers tour navigation.
  const callbacks = useRef({ onNavigate, onClose })
  useEffect(() => {
    callbacks.current = { onNavigate, onClose }
  })

  useEffect(() => {
    if (step === 'tour') callbacks.current.onNavigate(tourPage.page)
  }, [step, tourPage.page])

  useEffect(() => {
    /** Close the guide from any step or tour page when Escape is pressed. */
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') callbacks.current.onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  /** Advance the setup step or the current page in the guided tour. */
  const goNext = () => {
    if (step === 'tour' && tourIndex < SETUP_TOUR_PAGES.length - 1) {
      setTourIndex(tourIndex + 1)
      return
    }
    setStep(getNextSetupStep(step))
  }

  /** Return to the previous setup step or tour page while preserving tour order. */
  const goBack = () => {
    if (step === 'tour' && tourIndex > 0) {
      setTourIndex(tourIndex - 1)
      return
    }
    const previous = getPreviousSetupStep(step)
    setStep(previous)
    if (previous === 'tour') setTourIndex(SETUP_TOUR_PAGES.length - 1)
  }

  /** Finish the guide by returning to Dashboard and closing the overlay. */
  const finish = () => {
    onNavigate('Dashboard')
    onClose()
  }

  const titles: Record<Exclude<SetupStep, 'tour'>, string> = {
    welcome: 'Welcome to On Track',
    gmail: 'Connect Gmail',
    calendar: 'Connect Google Calendar',
    done: 'You are all set'
  }

  /** Render the accessible guide heading and close action shared by its steps. */
  const header = (title: string, label: string) => (
    <header className="setup-header">
      <div>
        <p className="setup-eyebrow">SETUP GUIDE · STEP {stepNumber} OF {SETUP_STEPS.length}</p>
        <h2 id="setup-guide-title" ref={headingRef} tabIndex={-1}>{title}</h2>
      </div>
      <button type="button" className="setup-close" onClick={onClose} aria-label={label}>
        <X size={18} aria-hidden="true" />
      </button>
    </header>
  )

  if (step === 'tour') {
    const isLast = tourIndex === SETUP_TOUR_PAGES.length - 1
    return (
      <aside className="setup-tour" role="dialog" aria-labelledby="setup-guide-title">
        {header(`${tourPage.title} (${tourIndex + 1}/${SETUP_TOUR_PAGES.length})`, 'Close setup guide')}
        <p className="setup-tour-summary">{tourPage.summary}</p>
        <ul className="setup-tips">
          {tourPage.tips.map((tip) => <li key={tip}>{tip}</li>)}
        </ul>
        <div className="setup-actions">
          <button type="button" className="secondary-button" onClick={goBack}>Back</button>
          <button type="button" className="primary-button" onClick={goNext}>
            {isLast ? 'Finish tour' : 'Next page'}
          </button>
        </div>
      </aside>
    )
  }

  return (
    <div className="setup-backdrop">
      <div className="setup-dialog" role="dialog" aria-modal="true" aria-labelledby="setup-guide-title">
        {header(titles[step], 'Close setup guide')}
        <div className="setup-body">
          {step === 'welcome' && (
            <>
              <p>
                This short guide connects Gmail and Google Calendar, then walks through each page of the app.
                Anything you have already connected is detected, so you can move straight through it.
              </p>
              <p className="setup-note">It takes a couple of minutes, and you can close it at any time.</p>
            </>
          )}
          {step === 'gmail' && <ConnectionStep kind="gmail" userId={userId} />}
          {step === 'calendar' && <ConnectionStep kind="calendar" userId={userId} />}
          {step === 'done' && <DoneStep />}
        </div>
        <div className="setup-actions">
          {step !== 'welcome' && <button type="button" className="secondary-button" onClick={goBack}>Back</button>}
          {step === 'done'
            ? <button type="button" className="primary-button" onClick={finish}>Go to Dashboard</button>
            : (
              <button type="button" className="primary-button" onClick={goNext}>
                {step === 'welcome' ? 'Get started' : step === 'calendar' ? 'Continue to the tour' : 'Continue'}
              </button>
            )}
        </div>
      </div>
    </div>
  )
}

export default SetupGuide
