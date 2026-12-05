/**
 * Authenticated application shell: owns page navigation, shared planner selections,
 * account-level indicators, and Settings/setup transitions.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import type { User } from '@supabase/supabase-js'
import {
  LayoutDashboard,
  Mail,
  ClipboardList,
  CalendarDays,
  Settings as SettingsIcon,
  Sparkles
} from 'lucide-react'
import './App.css'

import Dashboard from './pages/Dashboard'
import Inbox from './pages/Inbox'
import Commitments from './pages/Commitments'
import Calendar from './pages/Calendar'
import Settings from './pages/Settings'
import PremiumFeatures from './pages/PremiumFeatures'
import ResizeHandle from './components/ResizeHandle'
import { Logo } from './components/Logo'
import { markWelcomeShown } from './services/welcome'
import SetupGuide from './components/SetupGuide'
import { clearSetupResume, readSetupResume, type SetupStep } from './services/setupGuide'
import { getDashboardSuggestions } from './services/dashboardSuggestions'
import { getUserProfile, SETTINGS_STORAGE_KEY } from './services/user'
import { getUserDataItem } from './services/userData'
import { getSavedGmailAnalyses, summarizeGmailAnalyses } from './services/gmailAnalysis'
import type { GmailScanSummary } from './types/gmailScanSummary'
import {
  getPlannerPageChanges,
  markPlannerPageVisited,
  PLANNER_NAVIGATION_EVENT,
  type PlannerPage,
  type PlannerPageChanges
} from './services/plannerNavigation'
import type { PlannerItemSelection } from './types/plannerItemSelection'

type Theme = 'light' | 'dark'

const getInitialTheme = (): Theme => {
  try {
    const savedSettings = getUserDataItem(SETTINGS_STORAGE_KEY)
    if (savedSettings) {
      const parsedSettings = JSON.parse(savedSettings) as { darkTheme?: boolean }
      return parsedSettings.darkTheme === true ? 'dark' : 'light'
    }
  } catch {
    return 'light'
  }

  return 'light'
}

type Page = 'Dashboard' | 'Inbox' | 'Commitments' | 'Calendar' | 'Premium' | 'Settings'
type SuggestionCounts = Record<PlannerPage, number>
type PendingSettingsExit = { type: 'navigate'; page: Page } | { type: 'logout' }

type AppProps = {
  user: User
  onLogOut: () => void
  authError: string | null
  initialPage?: 'Dashboard' | 'Settings'
}

/** Renders the selected page and coordinates state that crosses page boundaries. */
function App({ user, onLogOut, authError, initialPage = 'Dashboard' }: AppProps) {
  const layoutRef = useRef<HTMLDivElement>(null)
  const [layoutWidth, setLayoutWidth] = useState(0)
  const [sidebarWidth, setSidebarWidth] = useState(300)
  const maxSidebarWidth = layoutWidth ? Math.max(220, Math.min(420, layoutWidth - 320)) : 420
  const displayedSidebarWidth = Math.min(sidebarWidth, maxSidebarWidth)
  const layoutStyle: CSSProperties & { '--sidebar-width': string } = {
    '--sidebar-width': `${displayedSidebarWidth}px`
  }
  const profile = getUserProfile(user)
  const [theme, setTheme] = useState<Theme>(getInitialTheme)
  const [currentPage, setCurrentPage] = useState<Page>(initialPage)
  const [settingsDirty, setSettingsDirty] = useState(false)
  const [pendingSettingsExit, setPendingSettingsExit] = useState<PendingSettingsExit | null>(null)
  const [calendarSelection, setCalendarSelection] = useState<PlannerItemSelection | null>(null)
  const [commitmentSelection, setCommitmentSelection] = useState<PlannerItemSelection | null>(null)
  const [unreadEmailCount, setUnreadEmailCount] = useState(0)
  const [scannedGmailSummary, setScannedGmailSummary] = useState<{
    userId: string
    summary: GmailScanSummary
  } | null>(null)
  const [navigationError, setNavigationError] = useState<string | null>(null)
  const [setupStep, setSetupStep] = useState<SetupStep | null>(() =>
    initialPage === 'Settings' ? readSetupResume() : null
  )
  const [settingsRevision, setSettingsRevision] = useState(0)
  const [plannerPageChanges, setPlannerPageChanges] = useState<PlannerPageChanges>({
    calendar: false,
    commitments: false
  })
  const [suggestionCounts, setSuggestionCounts] = useState<SuggestionCounts>({
    calendar: 0,
    commitments: 0
  })
  const currentUserGmailSummary = scannedGmailSummary?.userId === user.id
    ? scannedGmailSummary.summary
    : null

  useEffect(() => {
    const layout = layoutRef.current
    if (!layout) return
    const observer = new ResizeObserver(() => setLayoutWidth(layout.clientWidth))
    observer.observe(layout)
    setLayoutWidth(layout.clientWidth)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    clearSetupResume()
  }, [])

  // Dashboard counts come from the saved inbox, so they are correct before the Inbox page is opened.
  useEffect(() => {
    let isMounted = true
    getSavedGmailAnalyses()
      .then((analyses) => {
        if (!isMounted) return
        setScannedGmailSummary({
          userId: user.id,
          summary: summarizeGmailAnalyses(analyses)
        })
      })
      .catch(() => undefined)
    return () => { isMounted = false }
  }, [user.id])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    let isMounted = true

    const refreshPlannerNavigation = () => {
      try {
        setPlannerPageChanges(getPlannerPageChanges())
      } catch (error) {
        if (isMounted) {
          setNavigationError(error instanceof Error ? error.message : 'Unable to load planner activity.')
        }
      }

      getDashboardSuggestions()
        .then((suggestions) => {
          if (isMounted) {
            setSuggestionCounts({
              calendar: suggestions.filter((suggestion) => suggestion.kind === 'Calendar event').length,
              commitments: suggestions.filter((suggestion) => suggestion.kind === 'Commitment').length
            })
          }
        })
        .catch((error: unknown) => {
          if (isMounted) {
            setNavigationError(error instanceof Error ? error.message : 'Unable to load planner suggestions.')
          }
        })
    }

    refreshPlannerNavigation()
    window.addEventListener(PLANNER_NAVIGATION_EVENT, refreshPlannerNavigation)

    return () => {
      isMounted = false
      window.removeEventListener(PLANNER_NAVIGATION_EVENT, refreshPlannerNavigation)
    }
  }, [])

  useEffect(() => {
    if (currentPage === 'Calendar' || currentPage === 'Commitments') {
      markPlannerPageVisited(currentPage.toLowerCase() as PlannerPage)
    }
  }, [currentPage])

  // The Dashboard greeting stays put until the user leaves the Dashboard, so remounts or reloads don't hide it.
  useEffect(() => {
    if (currentPage !== 'Dashboard') markWelcomeShown(user.id)
  }, [currentPage, user.id])

  useEffect(() => {
    if (currentPage !== 'Settings' || !settingsDirty) {
      return
    }

    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }

    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [currentPage, settingsDirty])

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
    document.querySelector('.page-viewport')?.scrollTo({ top: 0, behavior: 'instant' })
  }, [currentPage])

  const navigateToPage = (page: Page) => {
    if (page === currentPage) return
    if (currentPage === 'Settings' && settingsDirty) {
      setPendingSettingsExit({ type: 'navigate', page })
      return
    }
    if (page !== 'Inbox') setUnreadEmailCount(0)
    setCurrentPage(page)
  }

  const handleViewInCalendar = (request: PlannerItemSelection) => {
    setCalendarSelection(request)
    navigateToPage('Calendar')
  }

  const handleViewInCommitments = (request: PlannerItemSelection) => {
    setCommitmentSelection(request)
    navigateToPage('Commitments')
  }

  const closeSetupGuide = () => {
    setSetupStep(null)
    // Remount Settings so it reflects any connection or calendar change made in the guide.
    setSettingsRevision((revision) => revision + 1)
  }

  const handleLogOut = () => {
    if (currentPage === 'Settings' && settingsDirty) {
      setPendingSettingsExit({ type: 'logout' })
      return
    }
    setScannedGmailSummary(null)
    onLogOut()
  }

  const finishSettingsExit = () => {
    if (!pendingSettingsExit) return
    const exit = pendingSettingsExit
    setSettingsDirty(false)
    setPendingSettingsExit(null)
    setTheme(getInitialTheme())
    if (exit.type === 'logout') {
      setScannedGmailSummary(null)
      onLogOut()
    } else {
      if (exit.page !== 'Inbox') setUnreadEmailCount(0)
      setCurrentPage(exit.page)
    }
  }

  const pages = {
    Dashboard: (
      <Dashboard
        user={profile}
        userId={user.id}
        emailSummary={currentUserGmailSummary}
        onViewInCalendar={handleViewInCalendar}
        onViewInCommitments={handleViewInCommitments}
      />
    ),
    Inbox: (
      <Inbox
        onUnreadCountChange={setUnreadEmailCount}
        onGmailScanComplete={(summary) => setScannedGmailSummary({ userId: user.id, summary })}
      />
    ),
    Commitments: (
      <Commitments
        onViewInCalendar={handleViewInCalendar}
        selectionRequest={commitmentSelection}
        onSelectionHandled={() => setCommitmentSelection(null)}
      />
    ),
    Calendar: (
      <Calendar
        userId={user.id}
        selectionRequest={calendarSelection}
        onSelectionHandled={() => setCalendarSelection(null)}
        onViewInCommitments={handleViewInCommitments}
      />
    ),
    Settings: (
      <Settings
        key={settingsRevision}
        user={profile}
        userId={user.id}
        onStartSetup={() => setSetupStep('welcome')}
        onDirtyChange={setSettingsDirty}
        onLogOut={handleLogOut}
        onThemeChange={(isDark) => setTheme(isDark ? 'dark' : 'light')}
        onUnsavedChangesChange={setSettingsDirty}
        leaveConfirmationOpen={pendingSettingsExit !== null}
        onCancelLeave={() => setPendingSettingsExit(null)}
        onLeaveAnyway={finishSettingsExit}
      />
    ),
    Premium: <PremiumFeatures />
  }

  const navigationItems = [
    { page: 'Dashboard' as Page, icon: LayoutDashboard },
    { page: 'Inbox' as Page, icon: Mail },
    { page: 'Commitments' as Page, icon: ClipboardList },
    { page: 'Calendar' as Page, icon: CalendarDays }
  ]

  return (
    <div className="app-layout" ref={layoutRef} style={layoutStyle}>
      <aside className="sidebar" id="app-sidebar">
        <div className="logo"><Logo variant="on-dark" /></div>

        <nav className="navigation">
          {navigationItems.map(({ page, icon: Icon }) => {
            const plannerPage = page === 'Calendar'
              ? 'calendar'
              : page === 'Commitments'
                ? 'commitments'
                : null

            return (
              <button
                key={page}
                className={`nav-item ${currentPage === page ? 'active' : ''} ${
                  plannerPage && plannerPageChanges[plannerPage] ? 'has-new-changes' : ''
                }`}
                aria-current={currentPage === page ? 'page' : undefined}
                aria-label={plannerPage && plannerPageChanges[plannerPage] ? `${page}, new changes` : undefined}
                onClick={() => navigateToPage(page)}
              >
                <Icon size={20} strokeWidth={1.8} />
                <span>{page}</span>
                {page === 'Inbox' && unreadEmailCount > 0 && (
                  <span
                    className="nav-unread-count"
                    aria-label={`${unreadEmailCount} unread emails`}
                    title="Unread emails"
                  >
                    {unreadEmailCount}
                  </span>
                )}
                {plannerPage && (
                  <>
                    {suggestionCounts[plannerPage] > 0 && (
                      <span
                        className="nav-suggestion-count"
                        aria-label={`${suggestionCounts[plannerPage]} pending suggestions`}
                        title={plannerPage === 'calendar' ? 'Suggested calendar events' : 'Suggested commitments'}
                      >
                        {suggestionCounts[plannerPage]}
                      </span>
                    )}
                  </>
                )}
              </button>
            )
          })}
        </nav>
        {navigationError && <p className="navigation-error" role="alert">{navigationError}</p>}

        <div className="sidebar-bottom">
          <button
            className={`nav-item ${currentPage === 'Premium' ? 'active' : ''}`}
            aria-current={currentPage === 'Premium' ? 'page' : undefined}
            onClick={() => navigateToPage('Premium')}
          >
            <Sparkles size={20} strokeWidth={1.8} />
            <span>Premium</span>
          </button>
          <button
            className={`nav-item ${currentPage === 'Settings' ? 'active' : ''}`}
            aria-current={currentPage === 'Settings' ? 'page' : undefined}
            onClick={() => navigateToPage('Settings')}
          >
            <SettingsIcon size={20} strokeWidth={1.8} />
            <span>Settings</span>
          </button>
        </div>
        <ResizeHandle
          className="sidebar-resize-handle"
          label="Resize sidebar"
          controls="app-sidebar"
          size={displayedSidebarWidth}
          minSize={220}
          maxSize={maxSidebarWidth}
          onSizeChange={setSidebarWidth}
        />
      </aside>

      <main className="main-content">
        <header className="top-bar">
          <h1>{currentPage === 'Premium' ? 'Premium Features' : currentPage}</h1>
        </header>

        {authError && <p className="auth-error" role="alert">{authError}</p>}
        <div className="page-viewport">
          {pages[currentPage]}
        </div>
      </main>
      {setupStep && (
        <SetupGuide
          userId={user.id}
          initialStep={setupStep}
          onNavigate={navigateToPage}
          onClose={closeSetupGuide}
        />
      )}
    </div>
  )
}

export default App