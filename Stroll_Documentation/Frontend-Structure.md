# Frontend Structure

## Entry and authentication

[main.tsx](../frontend/src/main.tsx) mounts [LogInToAppBridge.tsx](../frontend/src/LogInToAppBridge.tsx).
The bridge owns:

- Supabase setup and auth initialization.
- Temporary OAuth session restoration.
- Account-data activation.
- Legacy browser-data import prompting.
- Sign-out flush behavior.
- Retry/sync error presentation.

Once a session and account data are ready, the bridge renders [App.tsx](../frontend/src/App.tsx).

## Application shell

`App.tsx` owns:

- Current page.
- Theme.
- Sidebar width.
- Settings dirty-state and leave confirmation.
- Cross-page Calendar/Commitment selection requests.
- Unread Inbox count.
- Gmail summary for Dashboard counts.
- Setup-guide state.
- Planner navigation and suggestion indicators.

The shell does not own the detailed state of every page. It provides page-level callbacks and
mounts the selected page.

## Pages

| Page | Responsibility |
| --- | --- |
| [Dashboard](../frontend/src/pages/Dashboard.tsx) | Account greeting, email totals, event summary, and upcoming/strategy panels. |
| [Inbox](../frontend/src/pages/Inbox.tsx) | Gmail archive loading, Gmail scans, rule classification, filtering, read state, and suggested replies. |
| [Commitments](../frontend/src/pages/Commitments.tsx) | Active/completed commitments, duplicate merge, and Gmail commitment suggestions. |
| [Calendar](../frontend/src/pages/Calendar.tsx) | Local/Google events, Calendar selection, event forms, and Gmail event suggestions. |
| [Settings](../frontend/src/pages/Settings.tsx) | Account preferences, Gmail/Calendar connections, categories/rules, theme, and setup guide. |
| [PremiumFeatures](../frontend/src/pages/PremiumFeatures.tsx) | Premium UI and email scan-limit controls. |
| [LogIn](../frontend/src/pages/LogIn.tsx) | Supabase email/password and Google sign-in UI. |

## Components

Reusable UI is under [components](../frontend/src/components/) and page-specific subcomponents live beside
their pages in `pages/<feature>/`.

Notable shared components include:

- `ResizeHandle` - keyboard/pointer sidebar and panel resizing.
- `SetupGuide` - multi-step connection and feature tour.
- `Logo` - brand rendering.
- `PlannerItemCard` and `PlannerKey` - shared planner presentation.
- `SuggestedReplyCard` and `SuggestedRepliesPanel` - Inbox reply suggestions.

## Services

[services](../frontend/src/services/) is the frontend boundary for:

- Supabase session/auth behavior.
- Account-scoped cloud and local data.
- Gmail/Gemini API calls.
- Google Calendar API calls.
- Email rules and spam/priority settings.
- Commitments and local Calendar events.
- Gmail planner suggestions.
- Reviewed suggestions and Dashboard derivation.
- Inbox view, sort, and scan state.
- Setup-guide resume state.
- Welcome-session state.

Services should validate backend responses and avoid exposing raw malformed API values to pages.

## Types and data

[types](../frontend/src/types/) contains shared frontend models for email, Calendar, Commitments,
suggestions, and Gmail scan summaries.

[data](../frontend/src/data/) contains demo JSON and defaults for legacy/demo UI behavior. Demo data is
excluded from automatic Supabase import and should not be confused with scanned Gmail data.

[constants](../frontend/src/constants/) contains shared constants such as event categories.
