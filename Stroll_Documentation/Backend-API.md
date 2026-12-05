# Backend API

## Server setup

[index.ts](../backend/src/index.ts) configures Express 5, JSON input, CORS, Supabase bearer-token validation,
and the Google Calendar router. The server listens on `PORT`, defaulting to `3000`.

CORS accepts the frontend URL and, on localhost/127.0.0.1, both loopback forms.

## Authentication

Routes marked by `requireSignedInUser` require `Authorization: Bearer <token>`. The middleware calls
Supabase `auth.getUser(token)`, attaches `req.userId`, and rejects missing or invalid sessions.

The backend routes do not accept a user ID supplied by the browser as an authentication substitute.

## Gmail and archive routes

| Route | Purpose |
| --- | --- |
| `GET /api/gmail/status` | Reports whether the verified account has an encrypted Gmail refresh token. |
| `GET /auth/google/start` | Creates a single-use Gmail OAuth state and returns Google's authorization URL. |
| `GET /auth/google/callback` | Exchanges the OAuth code and stores or refreshes the Gmail token. |
| `DELETE /api/gmail/connection` | Deletes this account's Gmail connection unless a scan is active. |
| `POST /api/emails/analyze` | Starts one bounded Gmail scan and optionally returns NDJSON progress. |
| `POST /api/emails/analyze/stop` | Aborts the verified account's active scan. |
| `GET /api/emails/archive` | Loads the account's encrypted saved analyses. |
| `DELETE /api/emails/archive` | Clears the account's archive unless a scan is active. |
| `PATCH /api/emails/read-state` | Updates 1-100 archived Gmail message IDs and Gmail read labels. |

Gmail scan requests accept 10 through 100 messages. One active scan is allowed per user.

## Email rule route

`POST /api/email-rules/evaluate` is the backend rule engine. It accepts:

- Up to 100 emails.
- Up to 50 category rules.
- Up to 50 priority rules.
- Up to 50 spam rules.
- Up to 200 blocked sender addresses.

It validates each field, operator, label, and ID shape before calling the rule evaluator. It returns category,
priority, spam, and global ordering results.

## Google Calendar routes

Calendar routes are registered by [googleCalendar.ts](../backend/src/googleCalendar.ts):

| Route | Purpose |
| --- | --- |
| `GET /api/google/calendar/connect` | Creates Calendar OAuth state and URL. |
| `GET /auth/google/calendar/callback` | Stores the Calendar refresh token and active OAuth client. |
| `GET /api/google/calendar/status` | Reports connection state. |
| `DELETE /api/google/calendar` | Deletes the stored Calendar connection. |
| `GET /api/google/calendar/calendars` | Lists accessible calendars. |
| `GET/PUT /api/google/calendar/selection` | Reads or persists the selected Calendar ID/reset. |
| `GET /api/google/calendar/events` | Lists normalized expanded events for a range. |
| `POST /api/google/calendar/events` | Creates a timed Google event. |
| `PATCH /api/google/calendar/events/:eventId` | Updates a timed Google event. |
| `DELETE /api/google/calendar/events/:eventId` | Deletes a Google event. |
| `POST /api/google/calendar/sync-event` | Creates a deduplicated add-only copy of a local event. |

## Storage boundaries

- Supabase stores account-owned application JSON.
- `backend/.ontrack-data/connections/` stores encrypted Google refresh tokens.
- `backend/.ontrack-data/email-archive/` stores encrypted Gmail analyses.
- `backend/.ontrack-data/calendar-selections/` stores per-user Calendar choices.
- `backend/.ontrack-data/calendar-sync/` stores local-ID to Google-ID sync records.

These backend-local stores survive navigation and normal backend restarts, but are not shared across
machines or deployment disks that do not persist the directory.
