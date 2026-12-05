# Google Calendar Flow

## OAuth connection

The frontend Calendar service [googleCalendar.ts](../frontend/src/services/googleCalendar.ts) first obtains
the current Supabase session. It calls
`GET /api/google/calendar/connect` on the backend, validates that the returned URL is a Google HTTPS
authorization URL, and navigates the browser to Google.

[googleCalendar.ts](../backend/src/googleCalendar.ts) creates a 10-minute, single-use OAuth state containing
the verified Supabase user ID. Google callbacks are handled at
`/auth/google/calendar/callback`.

The Calendar flow requests:

- `calendar.calendarlist.readonly`
- `calendar.events`

The backend stores the refresh token in the shared encrypted connection store. Google refresh-token
rotation is observed and replaces the stored token when Google issues one.

## Credential selection

Calendar-specific environment variables take precedence:

- `GOOGLE_CALENDAR_CLIENT_ID`
- `GOOGLE_CALENDAR_CLIENT_SECRET`
- `GOOGLE_CALENDAR_REDIRECT_URI`

If Calendar-specific credentials are absent, the backend reuses `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET`. The Calendar redirect URI remains separate and must be registered as an authorized
redirect URI.

## Calendar selection

The backend stores a per-user selection under `backend/.ontrack-data/calendar-selections`. Selection state
distinguishes:

- `initialized: false` - no user choice or migration result is recorded.
- `initialized: true, calendarId: null` - the user explicitly reset the choice.
- `initialized: true, calendarId: <id>` - the user selected a calendar.

The frontend reads the backend choice and may migrate an older
`ontrack-google-calendar-id:<userId>` browser key with `onlyIfUnset=true`. The migration removes the old
browser key after processing. It does not overwrite an already initialized backend choice or explicit reset.

If no saved choice exists, Calendar resolution prefers:

1. A saved ID that still exists.
2. A writable primary calendar.
3. Any writable calendar.
4. The primary calendar.
5. The first accessible calendar.

## Event reads

`GET /api/google/calendar/calendars` lists accessible calendars across all Google pages.
`GET /api/google/calendar/events` requests expanded event instances for an inclusive range and validates
the browser time zone. Timed events are converted to the requested time zone, while all-day event dates stay
as date values.

The backend also reads local sync records. A Google event associated with an On Track local ID receives
`googleSourceId` in the normalized event response.

## Event writes

On Track supports:

- Creating a timed event directly on a selected Google calendar.
- Updating or deleting an existing Google event.
- Adding an add-only copy of a local On Track event.

An add-only sync is stored by local event ID and Google calendar ID. The backend uses a deterministic
Google event ID and an `ontrackSyncId` extended property. This makes repeated sync requests
`already-synced` instead of inserting duplicates. Sync records remain after deleting the Google copy.

Local On Track events are not continuously bidirectionally synchronized. Google events and local events
must be treated as separate sources unless an explicit sync operation connects them.

## Revoked access

If Google returns `invalid_grant`, the backend removes the affected stored refresh token and asks the user
to reconnect. The frontend may continue showing local On Track data when Google data is unavailable.
