# Planner and Dashboard Flow

## Account-owned planner data

Commitments, local calendar events, categories, overrides, and reviewed suggestion state are stored through
the account-data service rather than as global browser values.

The frontend reads account-scoped `user_app_data` cache values and queues cloud writes. Bundled demo
commitment and calendar fixtures are not automatically copied to Supabase or shown as confirmed Gmail
planner items.

## Commitments

Commitments may come from:

- User-created Commitment records.
- Confirmed Gmail commitments.
- Reviewed Calendar suggestions.

The commitment model supports active and completed items. Duplicate merging keeps the highest-priority copy
among repeated active items or repeated completed items. Active and completed items are never merged
together.

Gmail commitment suggestions with the same day, similar title, and compatible time are consolidated.
The UI reports how many source emails produced the suggestion. Confirming or dismissing one consolidated
item hides the rest of the matching set. Suggestions already matching an existing commitment are omitted.

## Calendar events

The Calendar page combines:

- User-created or saved On Track events.
- Reviewed Gmail event suggestions.
- Events read from the selected Google Calendar.

Gmail event suggestions are shown only when Gemini finds a clear date and start time. Matching event
suggestions from multiple emails are consolidated for review.

Google Calendar events remain associated with a specific Google Calendar ID and include normalized
duration, all-day, and source metadata.

## Dashboard counts

The Dashboard email totals come from the saved Gmail archive and are refreshed after each scan:

- `totalEmails`
- `highPriorityEmails`

The Dashboard event count and Upcoming list cover today through 30 days from:

- Local On Track events.
- The selected Google Calendar, if connected and available.

If Google is unavailable, the Dashboard can still show local On Track events.

## Dashboard suggestions

[dashboardSuggestions.ts](../frontend/src/services/dashboardSuggestions.ts) derives review items from Gmail
commitment and event suggestions plus existing reviewed state. Suggested items already represented by
confirmed commitments or calendar events are omitted.

The Dashboard does not automatically confirm or dismiss a suggestion. Review actions update account-owned
review state and feed the Commitments and Calendar pages.

## Planner navigation state

The frontend tracks whether Calendar or Commitments has new changes. Navigation badges are updated when
the relevant page receives suggestion or data changes and are cleared when the page is visited.

The navigation state is account-scoped through the shared user-data service. `ontrack-planner-page-changes`
is the data key for persisted change flags.

## Welcome and setup

The Dashboard greeting is tracked once per sign-in session:

- "Welcome" the first time the browser sees the account.
- "Welcome back" on later sign-ins.

Leaving or reopening the Dashboard can change whether the greeting is shown until the account session ends.
The setup guide tracks its place in `sessionStorage` for up to 10 minutes and resumes at Settings after
OAuth returns.
