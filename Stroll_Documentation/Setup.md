# Local Setup

## Prerequisites

- Node.js
- npm, supplied with Node.js
- Git
- A Supabase project
- A Google Cloud Web OAuth client for Gmail and optionally Google Calendar
- A Gemini API key and an enabled Gemini model

The manifests are [frontend/package.json](../frontend/package.json) and
[backend/package.json](../backend/package.json).

## Install dependencies

From the project root:

```sh
cd frontend
npm install

cd ../backend
npm install
```

## Configure Supabase

Create `frontend/.env`:

```dotenv
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-publishable-or-anon-key
VITE_API_BASE_URL=http://localhost:3000
VITE_BACKEND_URL=http://localhost:3000
```

`VITE_API_BASE_URL` and `VITE_BACKEND_URL` are optional; their code defaults are
`http://localhost:3000`. Never place a Supabase service-role key in frontend environment variables.

Run [20261123200000_user_app_data.sql](../supabase/migrations/20261123200000_user_app_data.sql) in the
Supabase SQL Editor for the configured project. Enable Email password authentication for account sign-in
and account creation.

## Configure the backend

Copy [backend/.env.example](../backend/.env.example) to `backend/.env` and provide values for the enabled
integrations.

| Variable | Required for | Purpose |
| --- | --- | --- |
| `PORT` | Backend | HTTP port; default in code is `3000`. |
| `FRONTEND_URL` | Backend | Frontend origin used for CORS and OAuth redirects. |
| `FRONTEND_ORIGIN` | Calendar | Calendar origin allow-list setting; defaults or fallback behavior should match `FRONTEND_URL`. |
| `GOOGLE_CLIENT_ID` | Gmail | Gmail OAuth Web application client ID. |
| `GOOGLE_CLIENT_SECRET` | Gmail | Gmail OAuth Web application client secret. |
| `GOOGLE_REDIRECT_URI` | Gmail | Gmail OAuth callback, commonly `http://localhost:3000/auth/google/callback`. |
| `GOOGLE_CALENDAR_CLIENT_ID` | Calendar override | Optional separate Calendar client ID. |
| `GOOGLE_CALENDAR_CLIENT_SECRET` | Calendar override | Optional separate Calendar client secret. |
| `GOOGLE_CALENDAR_REDIRECT_URI` | Calendar | Calendar callback, commonly `http://localhost:3000/auth/google/calendar/callback`. |
| `SUPABASE_URL` | Backend | Same Supabase project as the frontend. |
| `SUPABASE_ANON_KEY` | Backend | Publishable/anon key used to validate access tokens. |
| `GEMINI_API_KEY` | Email analysis | Gemini API key. |
| `GEMINI_MODEL` | Email analysis | Primary Gemini model. |
| `GEMINI_FALLBACK_MODEL` | Optional | Fallback model for quota or service failures. |
| `GEMINI_BATCH_SIZE` | Optional | Maximum emails in one Gemini request; code default is `10`. |
| `CONNECTION_STORE_KEY` | Optional | Secret used to derive the AES-256-GCM key. |

Never commit `frontend/.env` or `backend/.env`. The repository ignores both files and
`backend/.ontrack-data/`.

## Register Google OAuth

For Gmail:

1. Enable the Gmail API in Google Cloud.
2. Create or use a Web application OAuth client.
3. Register `http://localhost:3000/auth/google/callback`.
4. Set the Gmail variables in `backend/.env`.
5. Enable the Google provider in Supabase if Gmail connection should also coexist with Google sign-in.

For Google Calendar:

1. Enable the Google Calendar API.
2. Register `http://localhost:3000/auth/google/calendar/callback`.
3. Add the client to testing-mode users if the OAuth app is in testing mode.
4. The backend reuses Gmail OAuth credentials unless Calendar-specific credentials are set.

## Start the services

Start the backend:

```sh
cd backend
npm run dev
```

The backend entry is `src/index.ts`. It watches the source and starts on the configured port.

Start the frontend in a separate terminal:

```sh
cd frontend
npm run dev
```

Vite commonly serves the application at `http://localhost:5173`.

Restart each process after changing its environment file.

## Available commands

Frontend:

```sh
npm run dev
npm run build
npm run lint
npm run preview
```

Backend:

```sh
npm run dev
npm run build
npm start
```

The backend currently has no package script for linting or tests. Test files exist under
`backend/tests/` and `frontend/tests/`; representative commands are maintained in the existing project
[README](../README.md).

