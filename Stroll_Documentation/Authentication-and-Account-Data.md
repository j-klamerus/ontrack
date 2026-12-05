# Authentication and Account Data

## Authentication flow

[main.tsx](../frontend/src/main.tsx) mounts
[LogInToAppBridge.tsx](../frontend/src/LogInToAppBridge.tsx). The bridge:

1. Checks whether the frontend Supabase environment is configured.
2. Resolves the current Supabase session.
3. Restores a short-lived session snapshot if the browser is returning from a Google OAuth redirect.
4. Activates account-scoped browser and cloud data.
5. Offers to import pre-existing unscoped browser data.
6. Renders the login page or application shell.

The Supabase client disables persistent browser-session storage. Normal reloads require another sign-in.
Google redirects preserve a short-lived access and refresh token snapshot in `sessionStorage` for up to
10 minutes so the app can return to Settings; Gmail and Calendar have separate snapshot keys.

## Backend authentication

Backend routes that require an account read an `Authorization: Bearer <token>` header and call
`supabase.auth.getUser(token)`. The verified Supabase user ID is attached to the request and is used as
the key for user-scoped connections and archives.

The backend uses the publishable/anon key only to validate tokens. It does not use a Supabase
service-role key.

## Account-owned cloud data

[20261123200000_user_app_data.sql](../supabase/migrations/20261123200000_user_app_data.sql) creates
`public.user_app_data` with:

- `user_id`
- `data_key`
- `value` as JSON
- `updated_at`

The primary key is `(user_id, data_key)`. Row-level-security policies allow authenticated users to select,
insert, and update only rows belonging to their own `auth.users.id`.

The frontend service [userData.ts](../frontend/src/services/userData.ts) treats this table as a JSON
key/value store. It stores values as JSON-compatible strings and maintains an account-scoped cache in
`localStorage`.

## Cache and write behavior

On activation:

1. Account-scoped cache keys are loaded.
2. Remote rows replace matching cached values.
3. Pending local writes are retained and queued.
4. Cached values without remote rows are queued for an upsert.
5. Cloud saves are serialized to avoid concurrent write races.

Each write is also stored as a versioned pending item in `localStorage`. An upsert failure remains visible
to the app; the user can retry through the account-data sync event and error UI. Sign-out waits for queued
data writes and does not silently discard a failed write.

Deletions are written as `value: null` with an upsert so stale browser cache cannot restore a deleted key.

## Legacy import

The first sign-in only prompts for import when:

- No remote rows exist.
- The account's scoped cache and pending writes are empty.
- No import decision has been saved.
- Known unscoped legacy keys exist in the browser.

The user can explicitly import the recognized keys or record a skipped decision. Import is never performed
silently. The set of recognized keys is owned by `userData.ts`.

## Local connection and archive storage

Gmail and Calendar refresh tokens are not stored in Supabase or browser storage. They are kept in
`backend/.ontrack-data/connections` as one AES-256-GCM encrypted file per provider and user.

The backend resolves one encryption key:

- `CONNECTION_STORE_KEY`, when configured, is derived with `scrypt`.
- Otherwise, a random 32-byte key is saved to `connection-store.key` in the connection directory.

The AAD binding includes the provider and Supabase user ID. A swapped or unreadable token entry is treated
as disconnected. Analyzed Gmail messages have a separate encrypted archive per user under
`backend/.ontrack-data/email-archive`.

