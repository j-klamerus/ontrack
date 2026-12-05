/**
 * Resolves Supabase authentication and account-data readiness before mounting the app.
 * Also owns explicit legacy-data import, sync retry, and safe sign-out sequencing.
 */
import { useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import Login from './pages/LogIn'
import AppStart from './App.tsx'
import {
    getSupabaseClient,
    isSupabaseConfigured,
    restoreSessionAfterGoogleOAuthRedirect
} from './services/supabase'
import {
    activateUserData,
    clearActiveUserData,
    flushUserDataWrites,
    hasPendingUserDataWrites,
    importLegacyUserData,
    retryUserDataSync,
    skipLegacyUserDataImport,
    USER_DATA_SYNC_EVENT,
    type UserDataSyncEvent
} from './services/userData'
import { resetWelcomeSession } from './services/welcome'
const supabaseSetupError =
    'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in frontend/.env, then restart Vite.'

/** Switches between login, account-data onboarding, and the authenticated application. */
function App() {
    const [session, setSession] = useState<Session | null>(null)
    const [authResolved, setAuthResolved] = useState(!isSupabaseConfigured)
    const [returnToSettings, setReturnToSettings] = useState(false)
    const authInitialization = useRef<Promise<{
        session: Session | null
        error: string | null
        returnToSettings: boolean
    }> | null>(null)
    const [dataReadyUserId, setDataReadyUserId] = useState<string | null>(null)
    const [authError, setAuthError] = useState<string | null>(
        isSupabaseConfigured ? null : supabaseSetupError
    )
    const [dataSyncError, setDataSyncError] = useState<string | null>(null)
    const [legacyImportPending, setLegacyImportPending] = useState(false)
    const [isImportingLegacyData, setIsImportingLegacyData] = useState(false)
    const userId = session?.user.id

    useEffect(() => {
        if (!isSupabaseConfigured) {
            return
        }

        let isMounted = true
        const supabase = getSupabaseClient()
        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
            if (isMounted) {
                setSession(nextSession)
                setAuthError(null)
                if (!nextSession) {
                    setReturnToSettings(false)
                    setDataReadyUserId(null)
                    setLegacyImportPending(false)
                }
            }
        })

        const initializeAuth = async () => {
            try {
                if (!authInitialization.current) {
                    authInitialization.current = (async () => {
                        const connection = await restoreSessionAfterGoogleOAuthRedirect()
                        const { data, error } = await supabase.auth.getSession()
                        return {
                            session: data.session,
                            error: error?.message ?? null,
                            returnToSettings: Boolean(connection && data.session)
                        }
                    })()
                }
                const result = await authInitialization.current
                if (!isMounted) {
                    return
                }

                if (result.error) {
                    setAuthError(result.error)
                } else {
                    setSession(result.session)
                    setReturnToSettings(result.returnToSettings)
                    if (!result.session) {
                        setDataReadyUserId(null)
                        setLegacyImportPending(false)
                    }
                }
                setAuthResolved(true)
            } catch (error: unknown) {
                if (isMounted) {
                    setAuthError(error instanceof Error ? error.message : 'Unable to check your sign-in status.')
                    setAuthResolved(true)
                }
            }
        }
        void initializeAuth()

        return () => {
            isMounted = false
            subscription.unsubscribe()
        }
    }, [])

    useEffect(() => {
        const handleSyncEvent = (event: Event) => {
            const detail = (event as CustomEvent<UserDataSyncEvent>).detail
            if (detail.status === 'error') {
                setDataSyncError(detail.error ?? 'Unable to save your data to Supabase.')
            } else if (detail.status === 'saved') {
                setDataSyncError(null)
            }
        }

        window.addEventListener(USER_DATA_SYNC_EVENT, handleSyncEvent)
        return () => window.removeEventListener(USER_DATA_SYNC_EVENT, handleSyncEvent)
    }, [])

    useEffect(() => {
        const warnBeforePendingSave = (event: BeforeUnloadEvent) => {
            if (!hasPendingUserDataWrites()) return
            event.preventDefault()
            event.returnValue = ''
        }

        window.addEventListener('beforeunload', warnBeforePendingSave)
        return () => window.removeEventListener('beforeunload', warnBeforePendingSave)
    }, [])

    useEffect(() => {
        if (!authResolved) return
        if (!userId) {
            clearActiveUserData()
            return
        }

        let isMounted = true
        activateUserData(userId)
            .then(({ needsLegacyImport }) => {
                if (isMounted) {
                    setLegacyImportPending(needsLegacyImport)
                    setDataReadyUserId(userId)
                }
            })
            .catch((error: unknown) => {
                if (isMounted) {
                    setDataSyncError(
                        error instanceof Error ? error.message : 'Unable to load your Supabase data.'
                    )
                    setLegacyImportPending(false)
                    setDataReadyUserId(userId)
                }
            })

        return () => {
            isMounted = false
        }
    }, [authResolved, userId])

    /** Flush account writes before signing out so failed saves remain visible to the user. */
    const handleLogOut = async () => {
        try {
            await flushUserDataWrites()
            const { error } = await getSupabaseClient().auth.signOut()
            if (error) {
                setAuthError(error.message)
            } else {
                resetWelcomeSession()
            }
        } catch (error) {
            setDataSyncError(
                error instanceof Error
                    ? error.message
                    : 'Could not save your data before signing out. Please retry the sync.'
            )
        }
    }

    /** Retry loading and persisting the active account's pending Supabase values. */
    const handleRetryDataSync = async () => {
        try {
            await retryUserDataSync()
            setDataSyncError(null)
        } catch (error) {
            setDataSyncError(error instanceof Error ? error.message : 'Unable to sync your data.')
        }
    }

    const handleImportLegacyData = () => {
        setIsImportingLegacyData(true)
        try {
            importLegacyUserData()
            setLegacyImportPending(false)
        } catch (error) {
            setDataSyncError(error instanceof Error ? error.message : 'Unable to import browser data.')
        } finally {
            setIsImportingLegacyData(false)
        }
    }

    const handleSkipLegacyImport = () => {
        try {
            skipLegacyUserDataImport()
            setLegacyImportPending(false)
        } catch (error) {
            setDataSyncError(error instanceof Error ? error.message : 'Unable to save your import choice.')
        }
    }

    if (!authResolved || (session && dataReadyUserId !== session.user.id)) {
        return (
            <main className="login-page">
                <p role="status">Loading your saved account data...</p>
            </main>
        )
    }

    if (session && legacyImportPending) {
        return (
            <main className="login-page">
                <section className="login-card" aria-labelledby="data-import-heading">
                    <div className="login-brand"><span>On Track</span></div>
                    <div className="login-intro">
                        <p className="login-eyebrow">ACCOUNT DATA</p>
                        <h1 id="data-import-heading">Import saved browser data?</h1>
                    </div>
                    <p>
                        This browser has data from an earlier version of On Track. Import it into
                        this signed-in account, or start with a clean account. Import only if this
                        browser data belongs to you.
                    </p>
                    <button
                        className="primary-button"
                        type="button"
                        onClick={handleImportLegacyData}
                        disabled={isImportingLegacyData}
                    >
                        {isImportingLegacyData ? 'Importing...' : 'Import my browser data'}
                    </button>
                    <button className="secondary-button" type="button" onClick={handleSkipLegacyImport}>
                        Start with a clean account
                    </button>
                    {dataSyncError && (
                        <p className="login-form-error" role="alert">
                            {dataSyncError}{' '}
                            <button type="button" className="secondary-button" onClick={handleRetryDataSync}>
                                Retry sync
                            </button>
                        </p>
                    )}
                </section>
            </main>
        )
    }

    if (session) {
        return (
            <>
                {dataSyncError && (
                    <p className="login-form-error" role="alert">
                        {dataSyncError}{' '}
                        <button type="button" className="secondary-button" onClick={handleRetryDataSync}>
                            Retry sync
                        </button>
                    </p>
                )}
                <AppStart
                    key={session.user.id}
                    user={session.user}
                    initialPage={returnToSettings ? 'Settings' : 'Dashboard'}
                    onLogOut={handleLogOut}
                    authError={authError}
                />
            </>
        )
    }

    return (
        <div>
            {authError && <p className="login-form-error" role="alert">{authError}</p>}
            <Login />
        </div>
    )
}

export default App