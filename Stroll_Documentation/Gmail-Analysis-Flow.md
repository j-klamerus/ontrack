# Gmail Analysis Flow

## Connection

The frontend [gmailAnalysis.ts](../frontend/src/services/gmailAnalysis.ts) obtains the Supabase access token
and calls the backend. `POST /auth/google/start` verifies the bearer token, creates a 10-minute one-time
OAuth state, and redirects the browser to Google.

After Google consent, `GET /auth/google/callback` consumes the state, exchanges the code, and stores the
Gmail refresh token in the backend connection store. A missing refresh token or expired state produces an
error instead of silently creating a non-persistent connection.

On return, the frontend restores its temporary Supabase session snapshot and navigates back to Settings.

## Fetch and cache behavior

`POST /api/emails/analyze`:

1. Requires a verified signed-in user.
2. Reads that user's encrypted Gmail refresh token.
3. Validates `maxResults` as an integer from 10 through 100.
4. Prevents more than one scan for the same user.
5. Lists recent Gmail message IDs.
6. Reuses archived messages whose `analysisVersion` matches the current Gemini prompt version.
7. Downloads only message IDs that are missing or need re-analysis.
8. Runs Gemini analysis for new messages.
9. Merges successful results and keeps the newest 100 archived emails.

Messages with no usable date sort last. The archive is not a full Gmail backup; it contains only messages
that were actually scanned and successfully archived.

## Gemini batching

The Gemini service sends structured analysis requests and validates the response shape. Gemini batching:

- Defaults to a maximum of 10 source emails per request.
- Can be changed with `GEMINI_BATCH_SIZE`.
- Retries rate-limited or overloaded requests.
- Splits a batch when output limits or invalid JSON prevent a complete result.
- Discards an unfinished batch when a scan is stopped.
- Saves only batches that completed before the stop.

The backend does not log email contents when Gemini output is invalid. It may log batch size, token limits,
finish reasons, and available token counts.

## Progress transport

When the frontend requests `Accept: application/x-ndjson`, the backend returns newline-delimited JSON:

- `activity` - human-readable Gmail or Gemini activity.
- `progress` - completed original batch count and total batch count.
- `result` - the final analyzed emails, optionally with `stopped: true`.
- `error` - a terminal scan error.

Closing the HTTP connection aborts the scan. The frontend can also call
`POST /api/emails/analyze/stop`; only that user's active scan is affected.

## Saved archive

`GET /api/emails/archive` loads that user's encrypted archive. `DELETE /api/emails/archive` clears it after
confirming that no active scan is running. Clearing the archive does not alter Gmail or remove the Gmail
connection.

The archive and connection store share the resolved encryption key. Changing or losing
`CONNECTION_STORE_KEY` makes existing token and archive files unreadable, and the backend reports an error
instead of overwriting an unreadable archive.

## Read state

`PATCH /api/emails/read-state` validates 1 through 100 unique Gmail message IDs and updates them with the
Gmail `batchModify` API. It also updates the archived email read state. This read-state operation changes
Gmail and the saved archive, whereas the Inbox-only Mark All Read view can remain independent from Gmail.

