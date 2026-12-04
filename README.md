# How to run the project:

## Requirements:
- Nodejs
	- https://nodejs.org/en/download
- Git
	- https://git-scm.com/install/
- Gemini API key
  - https://ai.google.dev/gemini-api/docs/api-key

## Steps:
### Clone the project:
1. Create a folder on your system where you want the project to be stored.
2. Open that folder in VSCode or whatever editor you want to use.
3. Open a terminal in that directory within vscode, the shortcut for windows should be Ctrl + `
4. Enter "git clone https://github.com/j-klamerus/ontrack.git" in the terminal
5. Enter "cd ontrack" into the termial to change directories into the one that was just created
6. If everything worked properly you should see a folder called ontrack and the project files within this folder.

### Setup the Frontend
1. You will need to navigate to the frontend folder from the terminal. The easiest way to do this is probably to right click on the frontend folder within vscode and click "Open in Integrated Terminal".
2. Type "npm install" in the terminal window that you just opened. This will install necessary dependencies for the project.
3. Type "npm run dev" in the same terminal window. This will start the development server and it should give you a url in the terminal that opens to the frontend running within your browser:
~~~
> react-ts@0.0.0 dev
> vite


  VITE v8.3.4  ready in 324 ms

  ➜  Local:   http://localhost:5173/ <----- CTRL+CLICK HERE
  ➜  Network: use --host to expose
  ➜  press h + enter to show help
~~~

### Set Up Login
The frontend login uses Supabase Auth. Create `frontend/.env` (in the frontend folder, not `frontend/src/`) with the Supabase project URL and publishable/anon key:
~~~
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-supabase-publishable-key
~~~
Restart Vite after changing this file. In Supabase, enable the Email provider for password sign-in and account creation. To use "Continue with Google", enable the Google provider under Authentication > Sign In / Providers, add the Supabase callback URL shown there to your Google OAuth client's authorized redirect URIs, and add your local and deployed frontend origins to Supabase's allowed redirect URLs. The app keeps the auth session only in memory, so users must sign in again after a normal page reload. During Gmail or Google Calendar authorization redirects, On Track keeps a short-lived sign-in snapshot in the current tab, restores it when Google returns, and opens Settings. Gmail API access is separate from Google sign-in and requires its own Gmail authorization flow. Gmail and Google Calendar connections are stored (encrypted) by the backend, so they remain connected when you sign out and back in or restart the backend; see [Persistent Google connections](#persistent-google-connections).

The dashboard and Student Profile show details from the signed-in account. Profile fields are read-only; email/password accounts do not provide a name during registration, so the dashboard uses the email address when no name is available.

On wider screens, drag the handle on the sidebar's right edge to resize it, or focus the handle and use the arrow keys, Home, and End. The width remains while navigating and resets after signing out or reloading. On narrow screens the compact sidebar remains fixed.

### Set Up Supabase User Data
1. In the Supabase dashboard for the project configured in `frontend/.env`, open **SQL Editor**.
2. Run the migration in `supabase/migrations/20261123200000_user_app_data.sql`. It creates `public.user_app_data` and row-level security policies that allow authenticated users to access only their own rows.
3. Restart Vite. User-owned planner changes, settings, categories, rules, and review state will load from Supabase and sync as they are changed.

The browser keeps a per-account cache so the app can work across page reloads. If a cloud save fails, On Track displays an error and offers a retry; signing out waits for pending saves. On first sign-in, existing unscoped browser data is offered for import rather than silently assigned to an account. Bundled demo email/calendar fixtures are not copied to Supabase or shown in the planner. Gmail OAuth tokens and Gmail message bodies are not stored in this table. The Inbox loads previously analyzed messages from the encrypted backend-local archive described below. The Dashboard greets you with "Welcome" the first time this browser sees your account and "Welcome back" on later sign-ins; it is shown once per sign-in session and hidden when you return to the Dashboard, until you sign out and back in. Suggested commitments that appear to be the same item (same day, similar title, compatible time) across several emails are shown once, with the number of emails noted; confirming or dismissing one hides the rest, and suggestions matching an existing commitment are not shown. Suggested calendar events are extracted from Gmail messages only when the event has a clear date and start time; matching event suggestions from several emails are consolidated for review. If confirmed commitments already contain duplicates, a **Merge N duplicates** button appears at the top of the Commitments page; it keeps the highest-priority copy of each repeated item (completed and active items are never merged together). Dashboard email totals reflect the saved inbox and are refreshed after each scan. The Dashboard Events count and Upcoming list cover today through the next 30 days from On Track events plus the selected Google Calendar (when connected; if Google is unavailable only On Track events are shown). Commitments and local calendar events use only the signed-in user's saved items and reviewed Gmail suggestions. On Track uses Gmail access to analyze messages and update their read status; it does not send email or add events to Google Calendar without an explicit user action. Google Calendar selection, sync metadata, Google refresh tokens, and analyzed emails remain in the backend-local prototype store (`backend/.ontrack-data`), not Supabase. Never put a Supabase service-role key in the frontend.


### Setup the Backend
1. Basically the same process as the frontend but you will need to navigate to the backend folder instead of the frontend. I like to have a split terminal running so I can see both at the same time without having to click back and forth, you can do this by pressing "Ctrl + Shift + 5" while your cursor is inside the existing terminal.
2. The previous step opened your split terminal in the same directory as the frontend but we need to be in the backend, so from the terminal enter "cd .." to jump backward in the file tree then enter "cd backend" to change to the backend directory.
3. Once you have navigated to the backend you can enter "npm install" and "npm run dev" same as before.
4. Copy `backend/.env.example` to `backend/.env` and fill in the values described below. Never commit `backend/.env` or place these secrets in frontend variables. Restart the backend after any change.

   | Variable | Required | Purpose |
   | --- | --- | --- |
   | `PORT`, `FRONTEND_URL`, `FRONTEND_ORIGIN` | Yes | Backend port and the frontend origin used for CORS and OAuth redirects (default `http://localhost:5173`). |
   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | For Gmail | Google Web-application OAuth client for Gmail. |
   | `GOOGLE_CALENDAR_REDIRECT_URI` | For Calendar | Calendar callback URI. Calendar-specific `GOOGLE_CALENDAR_CLIENT_ID`/`GOOGLE_CALENDAR_CLIENT_SECRET` are optional overrides. |
   | `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Yes | Same Supabase project as the frontend; used only to validate sign-ins. |
   | `GEMINI_API_KEY`, `GEMINI_MODEL` | For analysis | Gemini key and model for email analysis. |
   | `GEMINI_FALLBACK_MODEL` | Optional | Model used if the primary is rate limited or overloaded. |
   | `GEMINI_BATCH_SIZE` | Optional | Maximum emails per Gemini request (default 10). |
   | `CONNECTION_STORE_KEY` | Optional | Secret used to encrypt stored Google tokens. Blank uses an auto-generated key file. |

   If analysis reports an invalid API key even though `backend/.env` is correct, a `GEMINI_API_KEY` set in your shell, system environment, or PowerShell profile overrides the `.env` value; remove it and restart.
5. If everything worked properly you should see something similar to:
~~~
> backend@1.0.0 dev
> tsx watch src/index.ts

◇ injected env from .env
On Track backend listening on port 3000
~~~
appear in your terminal.

### Run the Frontend Linter

From the project root, run:

```sh
cd frontend
npm run lint
```
For the local Google Calendar prototype, add the calendar redirect URI to `backend/.env`. Calendar reuses the Gmail OAuth client ID and secret by default; only set the Calendar-specific ID and secret if you use a separate OAuth client. Copy the Supabase URL and publishable/anon key from `frontend/.env`; do not use a Supabase service-role key:
~~~
GOOGLE_CALENDAR_REDIRECT_URI=http://localhost:3000/auth/google/calendar/callback
SUPABASE_URL=your-supabase-project-url
SUPABASE_ANON_KEY=your-supabase-publishable-key
FRONTEND_ORIGIN=http://localhost:5173
PORT=3000
~~~
The OAuth client must be a Web application with the redirect URI above. Google tokens are stored encrypted by the backend (see [Persistent Google connections](#persistent-google-connections)). `backend/.env` is ignored by Git; never commit or share its secrets.

#### Google Calendar setup
1. In Google Cloud, enable the **Google Calendar API** for the project that contains the OAuth client. If the OAuth app is in testing mode, add your Google account as a test user.
2. Register `http://localhost:3000/auth/google/calendar/callback` as an authorized redirect URI. If reusing the Gmail OAuth client, keep its existing `http://localhost:3000/auth/google/callback` URI too. The app requests the `calendar.calendarlist.readonly` and `calendar.events` scopes.
3. The frontend contacts `http://localhost:3000` by default. If the backend runs elsewhere, set `VITE_BACKEND_URL` (Calendar) and `VITE_API_BASE_URL` (Gmail and email rules) in `frontend/.env` and `FRONTEND_ORIGIN` in `backend/.env`, then restart both.
4. Start the backend from the `backend` directory (calendar choices, sync records, and connections are saved in `backend/.ontrack-data`). In Settings, click **Connect Google Calendar**, choose a **Primary calendar for On Track**, and click **Save Changes**. After connecting, On Track returns you to Settings.

Calendar stays connected across sign-outs and backend restarts; use **Disconnect** to remove it.

### Persistent Google connections

Gmail and Google Calendar refresh tokens are saved by the backend in `backend/.ontrack-data/connections`, one AES-256-GCM encrypted file per provider and user, so connections survive signing out/in and backend restarts. Nothing is stored in the browser or Supabase.

- **Encryption key:** set `CONNECTION_STORE_KEY` in `backend/.env`, or leave it blank and the backend creates `backend/.ontrack-data/connections/connection-store.key` on first run. No setup is needed for teammates.
- **Git:** `backend/.ontrack-data/` is ignored; never commit it or the key.
- **Per machine:** each developer connects once on their own machine. Deleting `.ontrack-data/connections` or changing the key disconnects everyone. The same key also protects saved email archives; see the warning below before changing or deleting it.
- **Revoked access:** if Google rejects a stored token (for example access was removed at myaccount.google.com/permissions), the token is deleted and the app asks you to reconnect.
- **Limits:** this is a local prototype store. It suits development, not hosts with disks that reset on deploy; a shared database could replace `backend/src/connectionStore.ts` later.

### Saved analyzed emails

The backend keeps the newest 100 analyzed Gmail messages per On Track account, including their fetched text and Gemini results, encrypted in `backend/.ontrack-data/email-archive`. A successful scan keeps the saved analysis of messages already in the archive (they are not sent to Gemini again) and analyzes only new ones, matched by Gmail ID; older saved messages beyond 100 are removed. Messages without a usable date sort last. This is a local archive of messages actually scanned, not a full Gmail backup.

The archive uses the connection-store encryption key described above. The backend must be running to load it; it survives navigation, sign-out and backend restarts, but is not synchronized to other machines. The key is on the same machine by default, so encryption does not protect against someone who can access both the key and data. Changing or losing the key makes existing archives unreadable; an error is shown rather than overwriting them. Deleting the `email-archive` directory removes all locally saved email archives, not the messages in Gmail or saved planner suggestions. This directory is gitignored.

Back-end tests (from `backend`): `npx tsx --test tests\email-archive-api.test.ts tests\email-archive.test.ts tests\connection-store.test.ts tests\gemini-batching.test.ts tests\calendar.test.mjs tests\calendar-selection-api.test.mjs`.

Calendar tests use mocked Google and Supabase responses, they do not verify a live Google connection (test live connection with actual Google account with calendar and events):
- `npx tsx --test tests\calendar.test.mjs tests\calendar-selection-api.test.mjs` (from `backend`): calendar choices are saved per user and resets are respected; timed events convert to the user's time zone while all-day dates are kept; sync records avoid duplicates; and the API authenticates users, saves selections, and returns normalized Google events.
- `node --test tests\google-calendar-selection.test.mjs` (from `frontend`): an older browser calendar choice migrates to the backend once without overwriting a backend choice or reset, and the default calendar is chosen correctly.
- `node --test tests\gmail-inbox.test.mjs tests\gmail-oauth-session.test.mjs` (from `frontend`): the analysis progress stream is parsed correctly, Mark all read stays available, and both Google connections return to Settings.

### Setup guide

Settings has a **Setup guide** button that walks through first-time setup. It checks your real connection status at each step, so anything already connected is shown as connected and you can simply continue (or reconnect).

1. **Gmail** and **Google Calendar:** connect each one, or skip and connect later. For Calendar you can also choose which calendar On Track uses; the choice is saved immediately.
2. **Tour:** a small card in the corner moves through Dashboard, Inbox, Commitments, Calendar, Premium and Settings, opening each real page while it explains how it works.
3. **Summary:** shows the current Gmail and Calendar status.

Connecting leaves the app for Google. The guide saves its place in the tab (for up to 10 minutes) and reopens on the same step when you return to Settings. Close it at any time with the X or Escape. Save or discard pending Settings changes before starting it.

Frontend tests (from `frontend`): `node --test tests\setup-guide.test.mjs` (resume handling, step order, and the guide and Settings button render).

### Test Everything is working Properly

#### Where to read the code

- `backend/src/index.ts` defines HTTP routes, verifies the Supabase bearer session, starts/completes Gmail OAuth, streams analysis progress, and connects the services.
- `backend/src/googleCalendar.ts` holds the Google Calendar OAuth and API routes.
- `backend/src/connectionStore.ts`, `backend/src/connections.ts`, and `backend/src/emailArchive.ts` handle encrypted local Google connections and analyzed emails.
- `backend/src/services/gmail.ts` lists Gmail message IDs, fetches full message resources, decodes MIME bodies, and normalizes message metadata.
- `backend/src/services/gemini.ts` defines the analysis data shape, Gemini JSON schema and prompt, batches requests, retries, falls back to another model, calls `generateContent`, then validates the response.
- `frontend/src/services/gmailAnalysis.ts` attaches the signed-in Supabase access token to backend requests, reads the progress stream, and validates the response shape.
- `frontend/src/services/supabase.ts` and `frontend/src/LogInToAppBridge.tsx` handle sign-in and restoring the session after Google redirects.
- `frontend/src/pages/Settings.tsx` starts Gmail and Calendar consent; `frontend/src/pages/Inbox.tsx` requests analyses and displays the returned data and progress.

This runs ESLint on the frontend code and can help catch common issues while developing. The backend does not currently have a lint script.

### Gmail Inbox and Email Rules

After connecting Gmail, On Track returns you to Settings. Use **Disconnect Gmail** there to remove On Track's saved Gmail connection; saved email analyses remain available and are not deleted. If Google revokes access, the next scan asks you to reconnect Gmail.

The Inbox loads saved analyzed messages rather than bundled sample emails. Click **Analyze Gmail** to fetch the number of recent messages selected in Premium (10–100; default 20); these are merged into the newest 100 previously analyzed messages. Gemini analyzes batches of at most 10 messages by default. The Inbox automatically applies your saved category, priority, and spam rules after a Gmail fetch and when loading saved Gmail messages. Click **Scan emails** to manually rescan with updated rules through the backend endpoint `POST /api/email-rules/evaluate`. Scans only classify messages; they do not modify or label messages in Gmail. Use **Hide spam** to hide flagged messages below the configured priority threshold from the regular list; the Spam filter ignores this visibility toggle.

During Gmail analysis, the batch counter shows completed original batches; the per-batch animation is only an estimate. Status messages show when requests are retried, a batch is split, or the fallback model is used.

Click **Stop** during a scan to end it early. The batch being analyzed is cancelled and discarded; every batch that already finished is saved and shown, and the remaining messages are analyzed on the next scan. Closing the tab also stops the scan. Only one scan per user can run at a time.

Click **Clear saved emails** in the Inbox (after confirming) to delete every analyzed email from the app and from the encrypted archive file on the backend. Your Gmail account is untouched, and the next scan re-analyzes from scratch. It is unavailable while a scan is running.

To stay under Gmail's per-minute quota, the backend downloads at most 10 messages at once, does not download messages that are already saved and up to date, and retries a rate-limited request a few times with a short wait. If Gmail still refuses, the scan stops with a "wait a minute and try again" message.
On wider screens, drag the divider between the Inbox list and message details to resize them. The focused divider also supports the left and right arrow keys, Home, and End. The split resets when you leave Inbox; on narrower screens, the panels remain stacked.
The Inbox's **Mark all read** button changes the current On Track view only; Gmail remains unchanged, and the read status resets when leaving Inbox or fetching messages again.

If Gemini returns invalid JSON or no analysis text, the backend logs the batch size, output limit, finish reason, and available token counts without logging email content.
Set `GEMINI_BATCH_SIZE` in `backend/.env` to a positive whole number to change the maximum emails per Gemini request; leave it blank or unset to use the default of 10. Restart the backend after changing it. This does not change the total selected for a scan. If Gemini reaches its output limit or returns invalid JSON, the backend splits the batch and retries until it succeeds or a single email fails.

Optionally set `GEMINI_FALLBACK_MODEL` in `backend/.env` to a different Gemini model available to the same API key. After a rate/quota limit (HTTP 429), or a high-demand error (HTTP 503) after the existing retries, the backend switches to that model for the rest of the scan. Leave it blank to disable fallback and restart the backend after changes. Models may share quotas or have different costs and capabilities; the fallback must support this app's structured JSON requests.

Category rules determine group order, unmatched messages appear under `Other`, and messages within each group are newest-first. Priority rules are checked separately: when multiple rules match, High takes precedence over Medium, then Low; saved rule order breaks ties. Emails with no matching priority rule stay unprioritized. Scan results for fetched Gmail messages are temporary and are not saved with the messages. Spam detection checks enabled content rules and exact blocked sender addresses. A detected match is shown in the Inbox and included in the **Spam** filter, but Gmail messages are never moved or changed.

Premium includes a Baseline Categories rule set for Assignment, Exam, Meeting, Appointment, Deadline, and Other, plus an optional Campus & Study Extras set with academic and campus-service rules. The baseline now covers common campus events and singular “quiz” mentions in the expanded sample inbox. There's also a Baseline Priorities set for common urgency, school tasks, and general notices, plus a Student-focused priority refinements set with more specific student actions and explicit weekday deadlines. Within each priority level, refinements are evaluated before baseline rules; priority level takes precedence overall (High, then Medium, then Low). Load both priority sets to use them together.

Premium includes email scan-size controls, custom category and priority rules, and spam and phishing protection. Category and priority rules are saved in this browser. A Baseline spam rules set looks for common account-pressure and sensitive-information requests. Each set can be loaded or unloaded as a group. Individual spam rules can be enabled, disabled, or deleted, and custom spam rules are preserved when unloading a set. You can also add exact sender email addresses to the blocked-senders list and remove them individually. Spam is hidden by default, with Medium or higher priority spam remaining visible; choose a different priority threshold in spam settings. Spam settings, including the Inbox visibility choice, are saved to your account.

Gmail-derived commitment suggestions include an in-app source email preview and concise commitment-specific details. The full email body and summary are not copied into the saved suggestion.

For category, priority, and spam regex rules, Premium includes a guide and a phrase builder. Enter comma or line-separated phrases to create a pattern that matches any of them; the builder escapes regex symbols and can add whole-word boundaries. Regex matching ignores capitalization. Spam patterns are simple heuristics, so review flagged messages before moving them.

The frontend expects the backend at `http://localhost:3000`. To use another backend URL, set `VITE_API_BASE_URL` in the frontend environment.

### Test the Backend

With the backend running, open `http://localhost:3000/` in a browser or run:

```powershell
Invoke-RestMethod http://localhost:3000/
```

The response should contain `message: "Hello World!"`. This checks that the backend is reachable; the demo email scan is tested separately below.

### Verify the Gmail Inbox

1. Start the frontend and backend using the steps above and sign in to your account.
2. Connect Gmail using the app's Gmail authorization flow.
3. Open **Premium** and configure category, priority, or spam rules as needed.
4. Open **Inbox** and click **Analyze Gmail**. The Inbox should show the messages returned from Gmail; bundled sample messages are not displayed.
5. Confirm the Inbox automatically applies your rules; use **Scan emails** to rescan after changing them, or **Refresh Gmail** to fetch and analyze the latest messages again.

Gmail fetching, loading saved messages, and email-rule scanning require the backend to be running. Previously analyzed messages reload after navigating away or signing back in.

### LEGACY: Gemini Setup for the Separate `small-demo` Branch

> These instructions are for the separate `small-demo` branch only. The current OnTrack app does not use the `API_KEY` variable below; it uses `GEMINI_API_KEY` in `backend/.env` (see the backend variable table above).

To switch to the small-demo branch, navigate back to the root directory of the project (the `ontrack` folder) and enter `git switch small-demo`. You will also need to run `npm install` in both the frontend and backend directories because that branch uses additional libraries. Stop the frontend and backend servers before installing dependencies again by pressing `Ctrl+C` in each terminal.

Another Note: After stopping the frontend and backend servers you will need to restart them again if you want to view the app again. You can do this the same as before by entering "npm run dev" while within the corresponding directory.

1. Navigate to https://ai.google.dev/gemini-api/docs/api-key and click the "Create or view a Gemini API key" button. For some reason gemini is blocked on the umich school emails so you will need to switch to a different account in order to get a key.
2. Click the "Create a Key" button and name it something like capstone-test or capstone-demo.
3. Navigate back to VSCode and check within the backend folder for a file called ".env" it shouldn't exist so right click on the backend folder and select "New file...", name the new file ".env".
4. Select the .env file from the file tree and set it up as so:
~~~
API_KEY=copy paste your api key from the gemini website here
PORT=3000
~~~
Note: this has to be exact otherwise the backend will not work properly.

This is everything you need to get the code from the small-demo app running. To test it just enter something in the text box on the web page and click submit prompt, if everything is working correctly it should show the result of the prompt just under the submit prompt button as well as in the console.

### Other Notes that aren't really relevant yet but will be soon:
- When you first attempt to make changes and push them to the github repo its going to ask you to authenticate with your github if you've never done it before, so watch out for that.

### Known issues and loose ends
- **Backend type check:** `tsc` in `backend` reports an error in a `googleapis` type file (`developerconnect/v1.d.ts` inside `node_modules`). It is unrelated to the app code and does not affect `npm run dev` or the backend tests.
- **Unused asset:** `frontend/src/assets/hero.png` is not referenced anywhere in the source. It predates the latest work and can be deleted if it is no longer wanted.
- **Dark theme:** the dark theme (Settings > Appearance) was reviewed by reading the CSS and from screenshots of the login, Inbox and Commitments pages, not on every page in a browser. If something is hard to read, add an override in `frontend/src/styles/DarkTheme.css`.



