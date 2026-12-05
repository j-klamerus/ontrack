# Variable Library

## Frontend environment

| Variable | Default | Meaning |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | None | Supabase project URL. Required for frontend auth and account data. |
| `VITE_SUPABASE_ANON_KEY` | None | Publishable/anon key. Never use a service-role key. |
| `VITE_API_BASE_URL` | `http://localhost:3000` | Base URL for Gmail, archive, and email-rule API calls. |
| `VITE_BACKEND_URL` | `http://localhost:3000` | Base URL used by Calendar frontend calls. |

## Backend environment

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Express listener port. |
| `FRONTEND_URL` | `http://localhost:5173` | Frontend origin used for CORS and OAuth redirects. |
| `FRONTEND_ORIGIN` | None or fallback | Calendar frontend origin used by the Calendar router. |
| `GOOGLE_CLIENT_ID` | None | Gmail OAuth client ID; fallback for Calendar unless overridden. |
| `GOOGLE_CLIENT_SECRET` | None | Gmail OAuth client secret; fallback for Calendar unless overridden. |
| `GOOGLE_REDIRECT_URI` | None | Gmail OAuth callback URI. |
| `GOOGLE_CALENDAR_CLIENT_ID` | Gmail client ID | Optional separate Calendar OAuth client ID. |
| `GOOGLE_CALENDAR_CLIENT_SECRET` | Gmail client secret | Optional separate Calendar OAuth secret. |
| `GOOGLE_CALENDAR_REDIRECT_URI` | None | Calendar OAuth callback URI. |
| `SUPABASE_URL` | None | Supabase project URL used for bearer-token validation. |
| `SUPABASE_ANON_KEY` | None | Anon/publishable key used for bearer-token validation. |
| `GEMINI_API_KEY` | None | API key used for email analysis. |
| `GEMINI_MODEL` | None | Primary Gemini model name. |
| `GEMINI_FALLBACK_MODEL` | None | Optional fallback model name. |
| `GEMINI_BATCH_SIZE` | `10` | Maximum number of emails in a Gemini request. |
| `CONNECTION_STORE_KEY` | Auto-generated key file | Encryption secret for connection tokens and email archives. |

## Shared browser state

| Name | Scope | Meaning |
| --- | --- | --- |
| `ontrack-gmail-oauth-session` | `sessionStorage` | Temporary Supabase tokens used only during a Gmail OAuth return, maximum 10 minutes. |
| `ontrack-calendar-oauth-session` | `sessionStorage` | Temporary Supabase tokens used only during a Calendar OAuth return, maximum 10 minutes. |
| `ontrack-user-data:<encoded user ID>:<encoded key>` | `localStorage` | Account-scoped cached Supabase data. |
| `ontrack-user-data-pending:<encoded user ID>:<encoded key>` | `localStorage` | Versioned pending cloud write for an account and data key. |
| `ontrack-legacy-data-import-status` | Scoped cache | Records whether legacy browser data was imported or skipped. |
| `ontrack:user-data-sync` | DOM event | Account-data sync status: `saving`, `saved`, or `error`. |

## Backend storage

| Path | Meaning |
| --- | --- |
| `backend/.ontrack-data/connections/` | Encrypted Gmail and Google Calendar refresh-token files. |
| `backend/.ontrack-data/connections/connection-store.key` | Auto-generated 32-byte key, when no configured key is present. |
| `backend/.ontrack-data/email-archive/` | One encrypted, newest-100 Gmail analysis archive per user. |

## Important limits

| Value | Meaning |
| --- | --- |
| Gmail scan | 10 to 100 recent message IDs per scan. |
| Saved email archive | Maximum 100 messages per user. |
| Gemini batch | Maximum `GEMINI_BATCH_SIZE`, default 10. |
| OAuth pending state | 10 minutes. |
| Email-rule evaluation | Maximum 100 emails and 50 rules per rule group. |
| Read-state update | 1 to 100 unique IDs per request. |
| Dashboard event horizon | Today through the next 30 days. |

## Function-level library

### Authentication and account data

| Function | Inputs | Output or state change | Notable behavior |
| --- | --- | --- | --- |
| `restoreSessionAfterGoogleOAuthRedirect()` | Browser URL and `sessionStorage` | `GoogleConnection \| null` | Reads the matching Gmail or Calendar return marker, validates a 10-minute snapshot, and restores the Supabase session. |
| `activateUserData(userId)` | Supabase user ID | Promise resolving to legacy-import status | Loads remote JSON rows, repairs/preserves pending writes, and establishes the account-scoped cache. |
| `createUserScopedStorage(userId, storage)` | User ID and storage implementation | Scoped `getItem`, `setItem`, `removeItem`, pending-write, and key helpers | Prefixes cached and pending values with the encoded user ID. |
| `setUserDataItem(key, value)` | Data key and JSON/string value | Updates cache and queues an upsert | Immediately updates the browser cache while serializing the Supabase write. |
| `removeUserDataItem(key)` | Data key | Updates cache and queues a tombstone | Writes `value: null` so stale caches cannot restore deleted keys. |
| `flushUserDataWrites()` | None | Promise | Resolves only after queued writes finish and rejects if failed/pending writes remain. |
| `retryUserDataSync()` | None | Promise | Reloads account data and drains failed or pending writes. |

### Gmail and email analysis

| Function | Inputs | Output or state change | Notable behavior |
| --- | --- | --- | --- |
| `authenticatedFetch(path, init)` | API path and fetch options | `Response` | Adds the current Supabase bearer token and JSON content type. |
| `getStableGmailNumericId(value)` | Gmail message ID | Positive numeric ID | Uses a deterministic hash for the Inbox's numeric message model. |
| `analyzeGmail(maxResults, callbacks)` | 10-100 scan limit and optional callbacks | `GmailAnalysis[]` | Uses NDJSON progress when supported, or validates a normal JSON response. |
| `readGmailAnalysisStream(response, callbacks)` | Streaming response | `GmailAnalysis[]` | Parses activity, progress, result, and error events; rejects malformed or incomplete streams. |
| `getSavedGmailAnalyses()` | None | `GmailAnalysis[]` | Loads the backend encrypted archive. |
| `setGmailReadStates(ids, read)` | 1-100 unique Gmail IDs and read flag | Promise | Updates Gmail and the matching saved archive records. |
| `stopGmailAnalysis()` | None | Promise | Asks the backend to abort only the current user's running scan. |
| `toStudentEmails(analyses)` | Gmail analysis array | `StudentEmail[]` | Converts Gmail IDs to stable numeric IDs and maps message metadata into the Inbox model. |
| `listRecentEmailIds(gmail, maxResults)` | Gmail client and maximum count | Gmail ID array | Lists Inbox message IDs without fetching message bodies. |
| `fetchEmailsById(gmail, ids, onRetry)` | Gmail client and ordered IDs | `EmailForAnalysis[]` | Fetches at most 10 concurrently, retries rate limits, and preserves input order. |
| `analyzeEmails(emails, onProgress, onActivity, signal)` | Normalized messages and optional callbacks/signal | `EmailAnalysis[]` | Validates Gemini configuration, batches work, and returns completed batches if aborted. |
| `validateAnalyses(value, sourceIds)` | Untrusted Gemini response and authoritative source IDs | Valid `EmailAnalysis[]` | Drops invalid items, clamps confidence scores, bounds text fields, and restores default signals. |
| `requestWithFallback(emails, apiKey, models, onActivity)` | Batch, API key, mutable model state | Gemini JSON result | Switches to the fallback model after availability failures, at most once per scan. |

### Google Calendar

| Function | Inputs | Output or state change | Notable behavior |
| --- | --- | --- | --- |
| `getCalendarOAuthConfig()` | Backend environment | OAuth config or `null` | Reuses Gmail OAuth credentials unless Calendar-specific credentials are configured. |
| `getAuthenticatedUserId(request, response)` | Express request/response | Supabase user ID or `null` | Writes 401/503 HTTP results for missing or invalid authentication. |
| `getConnectedUserClient(userId, response)` | User ID and response | OAuth client or `null` | Reads the encrypted refresh token and optionally watches for Google token rotation. |
| `parseEventInput(value)` | Unknown JSON payload | Valid Google event fields or `null` | Requires a title, valid timed range, and valid IANA time zone. |
| `syncOnTrackEvent(calendarId, event)` | Calendar ID and local event | `'added'` or `'already-synced'` | Creates an add-only Google copy and lets the backend deduplicate retries. |
| `getSelectedGoogleCalendarId(userId)` | Supabase user ID | Selected Calendar ID or `null` | Reads backend state and migrates only one old browser choice with `onlyIfUnset`. |
| `resolveSelectedGoogleCalendar(calendars, savedId)` | Available calendars and saved ID | Selected calendar or `null` | Prefers the saved ID, then a writable primary/default calendar. |
| `getGoogleCalendars()` | None | Accessible calendar list | Validates IDs, access roles, primary flags, and time zones returned by the backend. |
| `getGoogleCalendarEvents(calendarId, timeMin, timeMax)` | Calendar ID and range | Normalized `CalendarEvent[]` | Sends the browser time zone and checks returned events belong to the requested calendar. |
| `normalizeGoogleCalendarEvent(event, calendarId, timeZone)` | Google event, source calendar, IANA time zone | On Track Calendar event shape | Converts timed values to the requested zone; preserves all-day dates and exclusive-end semantics. |
| `toGoogleCalendarEventInput(event)` | Local Calendar event | Timed Google API input | Converts date/time to an instant and keeps the Google event duration or defaults to 60 minutes. |
| `createGoogleCalendarEvent(calendarId, event)` | Calendar ID and timed event | Saved `CalendarEvent` | Creates the event through the backend and validates the normalized response. |
| `updateGoogleCalendarEvent(calendarId, eventId, event)` | Calendar, Google event ID, timed event | Updated `CalendarEvent` | Updates through the backend and validates the normalized response. |
| `deleteGoogleCalendarEvent(calendarId, eventId)` | Calendar ID and Google event ID | Promise | Deletes the event from Google Calendar. |
| `CalendarSelectionStore.set(userId, calendarId, onlyIfUnset)` | User, selected ID or `null`, optional migration guard | Persisted selection | Serializes and atomically replaces the file; `null` records an explicit reset. |
| `CalendarSyncStore.sync(userId, calendarId, localEventId, create)` | User, destination calendar, local ID, create callback | `'added'` or `'already-synced'` | Serializes per user/calendar and records a deterministic event ID after successful creation. |

### Inbox rules

| Function | Inputs | Output or state change | Notable behavior |
| --- | --- | --- | --- |
| `evaluateEmailRules(emails, rules, priorityRules, spamRules, blockedSenders)` | Inbox data and rule arrays | `EmailRuleEvaluation[]` | Requests batches of at most 10 and restores global backend grouping and ordering. |
| `evaluateEmailRules()` in `backend/src/index.ts` | Validated HTTP payload | Ordered rule results | Implements a bounded public route; the frontend rule evaluator is a separate HTTP client. |
| `evaluateEmailRules(emails, rules, priorityRules, spamRules, blockedSenders)` in `backend/src/emailRuleEvaluator.ts` | Rule-evaluation email and rule arrays | `EmailRuleEvaluation[]` | Produces category labels, group order, priority, and spam detection server-side. |
| `Inbox()` | Unread callback and Gmail completion callback | React Inbox state and UI | Loads archives/rules, evaluates messages, applies filtering/sorting, and owns scan and read state. |

### Backend API and encrypted storage

| Function | Inputs | Output or state change | Notable behavior |
| --- | --- | --- | --- |
| `requireSignedInUser(req, res, next)` | Express request, response, and next callback | Sets verified `req.userId` or sends 401 | Uses Supabase `auth.getUser`; caller-supplied user IDs are not trusted. |
| `createGmailClient(refreshToken)` | One user's refresh token | Gmail API client | Keeps OAuth credentials on the backend. |
| `ConnectionTokenStore.get(provider, userId)` | Provider and user ID | Token or `null` | Missing/unreadable token files return `null`; other file I/O errors reject. |
| `ConnectionTokenStore.set(provider, userId, token)` | Provider, user ID, token | Encrypted file update | Rejects an empty token; serializes writes and atomically renames a temporary file. |
| `ConnectionTokenStore.delete(provider, userId)` | Provider and user ID | Deletes connection | Missing files are already disconnected; other file errors reject. |
| `EmailArchive.get(userId)` | User ID | `ArchivedEmail[]` | Missing archive means empty; invalid envelope, key, or content throws a decryption/validation error. |
| `EmailArchive.merge(userId, emails)` | User ID and analysis records | Newest-100 merged archive | Replaces by Gmail ID, sorts newest-first, and persists authenticated ciphertext. |
| `EmailArchive.clear(userId)` | User ID | Deletes archive file | Missing archive is treated as already cleared. |
| `EmailArchive.isArchivedEmail(item)` | Unknown decrypted value | Type guard | Rejects malformed messages and analysis values before returning an archive. |

### Frontend pages and Inbox components

| Function | Inputs | Output or state change | Notable behavior |
| --- | --- | --- | --- |
| `Dashboard(props)` | Account profile, user ID, Gmail summary, planner navigation callbacks | Dashboard state and UI | Loads local/Google upcoming items and reviewable suggestions; Google failures fall back to local events. |
| `Commitments(props)` | Calendar-navigation callbacks and selection request | Commitment page state and UI | Loads commitments and suggestions, then coordinates filtering, editing, and review actions. |
| `Calendar(props)` | User ID, cross-page selection request, navigation callbacks | Calendar page state and UI | Coordinates local events, selected Google calendar events, and Gmail suggestions. |
| `Inbox(props)` | Unread-count and Gmail-completion callbacks | Inbox state and UI | Owns scans, rule results, sorting/filtering, selection, and read-state behavior. |
| `Settings(props)` | User/profile IDs and integration/settings callbacks | Settings state and persistence actions | Coordinates unsaved preference state and integration/setup actions; specialized panels own their own data. |
| `Login()` | Form fields and user actions | Supabase sign-in/sign-up requests | Displays provider/form errors and confirmation-required state. |
| `PremiumFeatures()` | Saved scan limit and user changes | Account-scoped scan-limit updates | Persists scan limit changes and reports storage errors in the page. |
| `EmailListPanel(props)` | Message groups, filters, errors, and callbacks | Inbox list controls and rows | Delegates state mutations to the Inbox page. |
| `MessageDetailPanel(props)` | Selected message, reply state, and callbacks | Message detail UI | Delegates read/important/spam/reply actions to the Inbox page. |
| `InboxSplit(list, detail)` | React nodes for list and detail panes | Responsive split layout | Uses measured container width to constrain the resizable list pane. |
| `CalendarGrid(props)` | Month/week dates, selected date, schedule lookup, callbacks | Calendar grid UI | Displays up to three items per month cell and delegates date selection. |
| `CalendarSidebar(props)` | Selected day items, upcoming items, and event callbacks | Selected-day and upcoming planner UI | Delegates mutations to the page and leaves Google all-day edits in Google Calendar. |
| `CalendarSuggestionsPanel(props)` | Suggestions, edit state, source email, and callbacks | Suggestion review UI | Shows source emails and delegates confirmation/dismissal/save behavior. |
| `GmailSourceEmailModal(source, onClose)` | Planner source metadata and close callback | Source-email dialog | `sourceReferences` supports one legacy reference or multiple references; `emails`, `selectedEmailId`, `isLoading`, and `error` track archive lookup and display. |
| `formatReceivedAt(value)` | Gmail received-at string or `null` | Localized timestamp or placeholder | Returns `Date unavailable` for missing or invalid values. |
| `GmailSourceEmailModal.loadSourceEmail()` | Current source references and active-effect flag | Matching archived emails or a visible error | Uses `foundEmails` to retain matches while reporting missing references; an effect cleanup prevents stale updates. |
| `GmailSourceEmailModal.closeOnEscape(event)` | Keyboard event and close callback | Closes the dialog on Escape | Registered and removed with the window key listener. |
| `SetupGuide(props)` | User ID, optional initial step, page navigation and close callbacks | Setup dialog or page-tour UI | `step` and `tourIndex` drive progression; `headingRef` receives focus and `callbacks` keeps current parent handlers without restarting the tour effect. |
| `SetupGuide.goNext()` / `goBack()` | Current setup step and tour index | Advances or reverses the guide | Tour page order is handled separately from setup steps; returning to the tour starts at its final page. |
| `SetupGuide.finish()` | Navigation and close callbacks | Returns to Dashboard and closes the guide | Invoked after the final setup step. |
| `SetupGuide.header(title, label)` | Accessible title and close-button label | Shared guide header | Uses the current step number and the focus-managed heading ref. |
| `SetupGuide.handleKeyDown(event)` | Window keyboard event | Closes the guide on Escape | Reads the latest close callback from `callbacks.current`. |
| `errorMessage(error, fallback)` | Unknown error and fallback text | Displayable error string | Uses an `Error.message` when available; otherwise returns the supplied fallback. |
| `CalendarChoice(userId)` | Account ID | Calendar selection UI | `calendars`, `selectedId`, `error`, and `saved` reflect loading, choice, and persistence state. |
| `CalendarChoice.handleChange(calendarId)` | Selected Google Calendar ID | Saved selection and status, or displayed error | Updates local selected state only after the save succeeds. |
| `ConnectionStep(kind, userId)` | Provider kind and account ID | Connection status and OAuth controls | `state`, `checkError`, `connectError`, `busy`, and `attempt` separate status checks from connection attempts. |
| `ConnectionStep.handleConnect()` | Provider OAuth configuration and current guide step | Redirects to Google or shows an error | Preserves session and setup position before redirect; clears `busy` if startup fails. |
| `ConnectionStep.retryCheck()` | Current status-check state | Starts a new provider status check | Clears the previous check error and increments `attempt`. |
| `DoneStep()` | None | Connection summary UI | `status` stores each provider's pending/connected result; active-effect cleanup guards updates after unmount. |
| `DoneStep.settle(check, key)` | Provider status request and summary key | Updates one provider's summary status | A failed status request displays as disconnected. |
| `DoneStep.row(label, connected)` | Provider label and nullable status | Summary list row | Distinguishes checking from connected and disconnected presentation. |
| `CalendarToolbar(props)` | Month/view, Google state, and navigation callbacks | Calendar controls | Handles month picker interactions; the page owns view and connection state. |
| `CalendarEventFormModal(props)` | Form values, category/priority lists, and callbacks | Event/commitment form UI | Sends form state to the page; the page validates and saves it. |
| `SyncGoogleEventsModal(props)` | Calendar and local events | Sequential add-only sync | Stops on the first failure and retains unsent selections for retry. |
| `getDateFromIso(isoDate)` | ISO date string | Browser-local `Date` | Uses local noon to avoid shifting date-only values through UTC parsing. |
| `isEventOnDate(event, date)` | Calendar event and ISO date | Boolean | Includes each occupied day of a Google multi-day event. |
| `CommitmentCard(props)` | Commitment and completion/edit/delete/navigation callbacks | Commitment card UI | Delegates mutations and exposes a source-email dialog when the commitment has a Gmail source ID. |
| `CommitmentFormModal(props)` | Commitment value, categories, and callbacks | Add/edit form UI | Sends changes and persistence actions to the parent page. |
| `CommitmentTracker(props)` | Active/completed groups, filters, and action callbacks | Commitment list UI | Renders cards and filters while leaving data mutations to the page. |
| `SuggestedCommitmentsPanel(props)` | Gmail suggestions and review/edit callbacks | Suggestion panel UI | Exposes source emails and delegates confirmation, dismissal, and saving. |
| `SuggestedRepliesPanel(props)` | Inbox emails, saved replies, optional error, and update callback | Suggested replies panel | `replyItems` filters out emails without a saved reply; `refreshReplies` rereads saved state after card actions. |
| `SuggestedRepliesPanel.refreshReplies()` | None | Parent reply map update | Reads the latest saved replies from the service. |
| `SuggestedReplyCard(props)` | Email, suggested reply, and resolve/save callbacks | Editable reply card | `draft`, `isEditing`, and `error` track editing and persistence; `cardRef` supports outside-click disclosure behavior. |
| `SuggestedReplyCard.handleResolve(status)` | Confirmation/dismissal status | Marks the suggestion reviewed and notifies parent | Persistence failures remain visible in the card. |
| `SuggestedReplyCard.handleSave()` | Current draft | Saves edited reply and exits edit mode | Trims and rejects an empty draft; retains editing state if persistence fails. |
| `CommitmentSummaryCards(summary)` | Aggregate counts | Summary cards UI | Displays the supplied total, upcoming, overdue, and completed counts. |
| `ReviewSuggestionsPanel(props)` | Dashboard suggestions, edit state, and callbacks | Suggestion review UI | Shared Dashboard component for event and commitment suggestion actions. |
| `UpcomingPanel(items, callbacks)` | Upcoming items and navigation callbacks | Upcoming list UI | Emits a page-selection request for the matching event or commitment. |
| `SummaryCards(summary)` | Dashboard summary values | Dashboard metrics UI | Displays email, priority, commitment, and event counts. |
| `getStatus(commitment)` | Commitment record and current time | Commitment status | Completed takes precedence; otherwise a missing due time expires at the end of the due date. |
| `formatDueDate(date, time)` | Date string and optional time | Localized date label | Includes time only when supplied. |
| `toUpcomingCommitment(commitment)` | Commitment record | `DashboardUpcomingItem` | Adapts the record while retaining its source ID for navigation. |
| `toUpcomingEvent(event)` | Calendar event | `DashboardUpcomingItem` | Adapts local or Google event metadata for Dashboard display. |
| `parseDashboardDateTime(date, time)` | ISO date and optional 24-hour time | `Date \| null` | Rejects malformed values and dates normalized into another calendar day. |
| `isUpcoming(item)` | Upcoming item and current time | Boolean | Date-only entries remain upcoming through the end of their local day. |
| `formatDateTime(date, time)` | Date and optional time | Localized date label | Returns `Date unavailable` if parsing fails. |
| `PlannerItemAction(props)` | Action kind, click callback, optional label/disabled state | Labeled action button | Selects the icon and default label from the action-kind maps. |
| `PlannerItemCard(props)` | Planner item fields, optional editing content, and actions | Shared planner card UI | Uses `useExpandableCardActions` when actions expand from card interaction. |
| `PlannerKey(categories, page)` | Category labels and planner page | Collapsible key UI | Initializes `isOpen` from the saved page preference; pointer and keyboard activate the same toggle. |
| `ResizeHandle(props)` | Orientation, bounds, current pixel size, and change callback | Accessible resize separator | `dragRef` tracks pointer ID/start position/start size; `changeSize` rounds and clamps updates, and keyboard arrows move by 20 pixels. |
| `useExpandableCardActions(cardRef, isEditing, initialIsOpen)` | Card element ref and disclosure state | `actionsId`, open state, toggle, and close callbacks | `handlePointerDown` dismisses only when the pointer target is outside the card; outside listener is disabled while editing. |

### Settings panels

| Function | Inputs | Output or state change | Notable behavior |
| --- | --- | --- | --- |
| `CategorySettingsCard(props)` | Category values and add/remove callbacks | Category settings UI | Changes are staged by the parent Settings page until Save Changes. |
| `PreferenceSettingsCards(props)` | `SettingsState`, calendar selection, update callback | Preference controls UI | Forwards preference updates to the parent; includes Google Calendar connection controls. |
| `ToggleRow(props)` | Label, description, checked value, callback | Accessible checkbox row | Reports checked state without owning persistence. |
| `GmailConnectionCard(props)` | User profile, connection status, action callbacks | Gmail connection UI | The parent performs OAuth and disconnect requests. |
| `GoogleCalendarConnectionCard(props)` | Selected ID, loading/error status, change callback | Calendar connection UI | Loads connection/calendar list; stages selection in parent state. |
| `GoogleCalendarConnectionCard.handleConnect()` | Current UI state | Navigates to Google OAuth | Preserves a short-lived On Track session before redirect. |
| `GoogleCalendarConnectionCard.handleDisconnect()` | None | Removes backend Calendar connection | Does not revoke the Google account grant. |
| `GoogleCalendarConnectionCard.loadConnection()` | None | Updates connection/calendar loading state | Loads status before calendars and ignores results after unmount. |
| `GoogleCalendarConnectionCard.handleCalendarChange(calendarId)` | Calendar ID | Parent selection state update | Stages selection; persistence occurs through the parent Settings save flow. |
| `EmailRulesCard()` | Saved category rules and editor state | Persisted rule controls | Loads preset rules and custom rules; failures remain visible in card state. |
| `getInitialRules()` | Browser account data | Migrated category rule array | Merges legacy subject/body rules and writes migrated data only when changed. |
| `EmailRulesCard.updateRules(nextRules)` | Proposed rule array | Boolean save result and card state | Persists before updating the UI; errors are retained and displayed. |
| `EmailRulesCard.addRule(event)` | Form event and current editor fields | Appends and saves a custom rule | Clears pattern/label fields only after successful persistence. |
| `EmailRulesCard.buildRegex()` | Phrase-builder state | Sets operator and generated pattern | Leaves the rule form unchanged when the phrase input is empty. |
| `EmailRulesCard.moveRule(index, direction)` | Rule index and `-1`/`1` direction | Reordered category rules | The first matching rule remains the category-group ordering rule. |
| `EmailRulesCard.loadRuleSet(ruleSet)` | Preset rule set | Adds missing preset entries | Preserves custom rules and current order while merging legacy equivalents. |
| `EmailRulesCard.unloadRuleSet(ruleSet)` | Preset rule set | Removes preset-owned entries | Leaves custom rules intact. |
| `EmailPriorityRulesCard()` | Saved priority rules and editor state | Persisted priority controls | Keeps priority rules separate from category rules. |
| `getInitialPriorityRules()` | Browser account data | Migrated priority-rule array | Merges legacy subject/body baseline rules when needed. |
| `EmailPriorityRulesCard.updateRules(nextRules)` | Proposed priority rules | Boolean save result and card state | Persists before updating displayed rules. |
| `EmailPriorityRulesCard.addRule(event)` | Form event and editor state | Appends and saves a priority rule | Clears the pattern only after successful persistence. |
| `EmailPriorityRulesCard.buildRegex()` | Phrase-builder state | Sets regex operator and pattern | Does nothing when no phrases were entered. |
| `EmailPriorityRulesCard.moveRule(index, direction)` | Rule index and direction | Reordered same-priority rules | Refuses moves across priority bands; higher priority wins during evaluation. |
| `EmailPriorityRulesCard.loadRuleSet(ruleSet)` | Priority preset | Adds missing preset entries | Inserts according to evaluation-set order without replacing custom rules. |
| `EmailPriorityRulesCard.unloadRuleSet(ruleSet)` | Priority preset | Removes preset-owned entries | Leaves custom rules in place. |
| `EmailSpamSettingsCard()` | Saved spam rules, blocked senders, and visibility settings | Spam settings UI/state | Persists the complete configuration and displays validation/storage errors. |
| `getInitialSpamSettings()` | Browser account data | Migrated spam settings | Merges legacy baseline rules when needed. |
| `isSpamPriorityThreshold(value)` | String | Type guard | Accepts only `Never`, priority values, or `Always`. |
| `EmailSpamSettingsCard.updateSettings(changes)` | Partial settings update | Boolean save result and card state | Builds and persists the whole settings object before changing displayed state. |
| `EmailSpamSettingsCard.addRule(event)` | Form event and current editor state | Appends and saves a spam rule | Clears the pattern only after successful persistence. |
| `EmailSpamSettingsCard.buildRegex()` | Phrase-builder state | Sets regex operator and pattern | Does nothing when the phrase input is empty. |
| `EmailSpamSettingsCard.loadBaselineRules()` | Current spam rule state | Adds missing baseline rules | Merges legacy equivalents and avoids duplicate baseline IDs. |
| `EmailSpamSettingsCard.unloadBaselineRules()` | Current spam rule state | Removes baseline-owned rules | Preserves custom rules and blocked senders. |
| `EmailSpamSettingsCard.addBlockedSender(event)` | Form event and typed address | Updated blocklist or validation error | Normalizes case and rejects a duplicate address. |
| `escapeRegexLiteral(value)` | Phrase string | Escaped regex fragment | Prevents user phrase characters from acting as regex syntax. |
| `buildRegexFromPhrases(value, wholeWords)` | Comma/newline-separated phrases and boundary option | Regex alternation or empty string | Escapes terms, handles whitespace, and optionally adds word boundaries. |

### Planner and Dashboard

| Function | Inputs | Output or state change | Notable behavior |
| --- | --- | --- | --- |
| `consolidateCommitments(commitments)` | Commitment array | Consolidated array | Deduplicates suggested or stored items according to existing consolidation helpers. |
| `getDashboardSuggestions()` | None | Planner suggestion array | Derives Dashboard review items from saved Gmail suggestions and existing planner state. |
| `getPlannerPageChanges()` | None | Per-page change flags | Reads browser persisted navigation state for new Calendar/Commitment changes. |
| `markPlannerPageVisited(page)` | `calendar` or `commitments` | Clears/updates change state | Records that the user visited the target planner page. |

### Encrypted storage

| Function | Inputs | Output or state change | Notable behavior |
| --- | --- | --- | --- |
| `resolveConnectionStoreKey(directory, configuredSecret)` | Directory and optional secret | 32-byte key | Uses `CONNECTION_STORE_KEY` or creates a mode `0600` random key file. |
| `ConnectionTokenStore.get(provider, userId)` | Provider and user ID | Refresh token or `null` | Decrypts with AES-256-GCM and user/provider AAD; unreadable entries are disconnected. |
| `ConnectionTokenStore.set(provider, userId, token)` | Provider, user ID, refresh token | Atomic encrypted file | Writes through a temporary file and serializes operations. |
| `EmailArchive.merge(userId, emails)` | User ID and new emails | Merged newest-100 array | Encrypts atomically and replaces the account's archive contents. |
