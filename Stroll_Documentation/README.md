# On Track Project Documentation

This directory documents the verified structure and data flows in the On Track project.
The executable source remains under `frontend/`, `backend/`, and `supabase/`; this folder contains
documentation only.

## Project overview

On Track is a React and TypeScript application for combining Gmail-derived information with a personal
planner. A Supabase-backed account owns planner settings and data, an Express backend validates the
authenticated session and mediates Gmail and Google Calendar access, and Gemini analyzes selected email
messages into summaries, priorities, commitments, and calendar events.

## Repository layout

- [Frontend](../frontend/) - React 19 application built with Vite and TypeScript.
- [Backend](../backend/) - Express 5 API built with TypeScript and `tsx`.
- [Supabase migrations](../supabase/migrations/) - SQL for account-owned application data.
- [Project setup history](../README.md) - Existing project instructions and feature notes.

## Architecture

The browser runs the React application and communicates with Supabase and the Express backend:

1. Supabase Auth establishes the signed-in account.
2. Frontend account data is loaded and synchronized through `user_app_data`.
3. Gmail and Google Calendar OAuth are initiated through the backend.
4. The backend uses Google refresh tokens stored in encrypted local files.
5. Gmail messages are fetched by the backend, analyzed in Gemini batches, and stored in an encrypted
   backend-local archive.
6. The frontend converts archived analyses into Inbox, Dashboard, Commitment, and Calendar views.

## Notable systems

- [Setup Guide](Setup.md) - Verified local prerequisites and environment setup.
- [Authentication and Account Data](Authentication-and-Account-Data.md) - Sign-in, OAuth return handling,
  Supabase storage, browser caches, and legacy imports.
- [Gmail Analysis Flow](Gmail-Analysis-Flow.md) - OAuth, message fetching, Gemini batching, stopping,
  NDJSON progress, and saved archives.
- [Google Calendar Flow](Google-Calendar-Flow.md) - Calendar OAuth, calendar selection, sync, and
  backend-local connection state.
- [Email Rules and Inbox Flow](Email-Rules-and-Inbox-Flow.md) - Rule evaluation, priority/spam handling,
  read state, and Inbox presentation.
- [Planner and Dashboard Flow](Planner-and-Dashboard-Flow.md) - Dashboard counts, reviewed suggestions,
  commitments, calendar events, navigation markers, and duplicate consolidation.
- [Backend API](Backend-API.md) - Route groups, authentication, validation, and service boundaries.
- [Frontend Structure](Frontend-Structure.md) - Entry points, pages, components, services, and state
  ownership.
- [Variable Library](Variable-Library.md) - Important shared state, storage keys, configuration values,
  and persisted identifiers.

## Main entry points

- [Frontend bridge](../frontend/src/LogInToAppBridge.tsx) establishes authentication and account-data
  readiness before rendering the application.
- [Frontend application shell](../frontend/src/App.tsx) owns page navigation and cross-page selections.
- [Backend server](../backend/src/index.ts) configures Express, validates Supabase bearer tokens, and
  registers Gmail and email-rule routes.
- [Supabase migration](../supabase/migrations/20261123200000_user_app_data.sql) creates the user-owned
  JSON data table and row-level security policies.

