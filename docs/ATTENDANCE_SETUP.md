# Tanmoy Flute Classes — Attendance System Setup & Deployment Guide

This guide walks through setting up the private Google Sheets database, Google Apps Script backend, Google Sign-In authentication, and frontend connection for `attendance.html`.

---

## Security Architecture (Static Hosting + Google Apps Script)

Because the portfolio is a static site (hosted on GitHub Pages) and cannot hold server-side secrets:

1. **Private Google Sheet**: Your spreadsheet remains **Restricted** (only your Google account has access). Never make it publicly readable or editable.
2. **No Hardcoded Secrets in Frontend JS**: The Spreadsheet ID, authorized teacher email, and scripts run strictly inside Google Apps Script (`PropertiesService.getScriptProperties()`).
3. **Why Apps Script Web App Access Uses "Anyone" + Verified Google Sign-In**:
   - In Google Apps Script, deploying with *"Who has access: Only myself"* causes Google to respond to cross-origin `fetch()` calls from `github.io` / `localhost` with an unauthenticated `302` redirect to `accounts.google.com` without CORS headers, which browsers block.
   - Apps Script `doPost(e)` also cannot read HTTP `Authorization` headers.
   - Therefore, the safest practical architecture for static hosting is:
     - Deploy the Web App as **Execute as: Me** and **Who has access: Anyone** (so CORS `fetch()` requests reach `doPost`).
     - Require a real **Google Identity Services ID Token (`idToken`)** on every single request.
     - Inside `Code.gs`, verify the signed `idToken` against Google's `oauth2.googleapis.com/tokeninfo` endpoint, verify the `aud` matches your `GOOGLE_CLIENT_ID`, verify `email_verified === true`, check token expiry, and reject any email other than your `AUTHORIZED_EMAIL` (`403 Forbidden`).
   - This ensures there is **no unrestricted public read or write endpoint** and **no hardcoded password or PIN in frontend JavaScript**.

---

## 1. Create the Private Google Spreadsheet

1. Open [Google Sheets](https://sheets.google.com) while signed into your teacher Google account.
2. Create a new blank spreadsheet named e.g. `Tanmoy Flute Classes - Attendance`.
3. Keep sharing set to **Restricted** (Only you).
4. Copy the **Spreadsheet ID** from the URL:
   ```text
   https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit
   ```

---

## 2. Create the Required Sheets and Headers

You can either let `setupDatabase()` in Apps Script create these automatically (Step 3), or create these three tabs manually with exact header names in Row 1:

### `Students`
| student_id | student_name | created_at | active_status |
| --- | --- | --- | --- |

### `AttendanceCycles`
| cycle_id | student_id | cycle_number | started_at | completed_at | cycle_status |
| --- | --- | --- | --- | --- | --- |

### `AttendanceRecords`
| record_id | cycle_id | student_id | class_number | attended | marked_at |
| --- | --- | --- | --- | --- | --- |

Notes:
- `attended` is stored strictly as a Google Sheets boolean (`TRUE` = completed, `FALSE` = pending).
- `active_status` is stored as a boolean (`TRUE` = active).
- `cycle_status` uses `"ACTIVE"` or `"COMPLETED"`.

---

## 3. Create a Google OAuth 2.0 Web Client ID (for Teacher Sign-In)

1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create/select a project (e.g. `tanmoy-flute-attendance`).
2. Open **APIs & Services -> OAuth consent screen**:
   - Choose **External** (or Internal if using Google Workspace).
   - Fill in App Name (`Tanmoy Flute Classes`) and your email.
   - Add yourself as a Test User if the app stays in Testing mode (or publish to Production for your own personal account without needing to re-add test users every 7 days — note that basic `email`/`profile`/`openid` sign-in does not require sensitive scope verification).
3. Open **APIs & Services -> Credentials -> Create Credentials -> OAuth client ID**:
   - Application type: **Web application**
   - Name: `Tanmoy Flute Attendance Web`
   - **Authorized JavaScript origins**:
     - `http://localhost:5173` (local Vite dev)
     - `http://localhost:4173` (local Vite preview)
     - `https://<your-github-username>.github.io` (your live GitHub Pages origin, with no trailing slash or path)
4. Copy the generated **Client ID** (`xxxxx.apps.googleusercontent.com`). *(A Web Client ID is a public identifier, not a secret, and is origin-restricted by Google.)*

---

## 4. Add the Google Apps Script Backend

1. Open [Google Apps Script](https://script.google.com/) -> **New project** (or from your spreadsheet: **Extensions -> Apps Script**).
2. Replace the contents of `Code.gs` with `backend/google-apps-script/Code.gs`.
3. (Optional) Enable **Project Settings -> Show "appsscript.json" manifest file in editor**, and replace `appsscript.json` with `backend/google-apps-script/appsscript.json`.
4. Open **Project Settings -> Script Properties -> Add script property** and add these three properties:
   - `SPREADSHEET_ID`: your spreadsheet ID from Step 1
   - `AUTHORIZED_EMAIL`: your Google email address (e.g. `84.tanmoy.84@gmail.com`)
   - `GOOGLE_CLIENT_ID`: your OAuth Web Client ID from Step 3
5. In the editor toolbar, select the function **`setupDatabase`** and click **Run**:
   - Approve permissions when prompted (`Review permissions -> Advanced -> Go to ...` if personal Gmail).
   - Confirm in your Google Sheet that `Students`, `AttendanceCycles`, and `AttendanceRecords` tabs and bold frozen headers are present.

---

## 5. Deploy the Apps Script Web Application

1. In Google Apps Script, click **Deploy -> New deployment**.
2. Click the gear icon -> select **Web app**.
3. Configure:
   - **Description**: `Attendance API v1`
   - **Execute as**: `Me (<your email>)`
   - **Who has access**: `Anyone` *(required for CORS `fetch()` from GitHub Pages; `Code.gs` enforces Google ID Token auth on every request)*
4. Click **Deploy**.
5. Copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).

> Whenever you edit `Code.gs` in the future, always use **Deploy -> Manage deployments -> Edit -> New version** (or create a new deployment and update `VITE_ATTENDANCE_API_URL`), because `/exec` always serves the pinned deployment version.

---

## 6. Connect the Website (Environment Configuration)

Keep configuration out of git commits by using `.env.local` locally and GitHub Repository Variables for GitHub Pages.

### Local development / manual builds
1. Copy `.env.example` to `.env.local` (`.env.local` is already listed in `.gitignore`):
   ```env
   VITE_ATTENDANCE_API_URL=https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec
   VITE_GOOGLE_CLIENT_ID=YOUR_CLIENT_ID.apps.googleusercontent.com
   ```
2. Start the dev server:
   ```sh
   npm run dev
   ```
3. Open `http://localhost:5173/attendance.html`.

### GitHub Pages deployment (`.github/workflows/static.yml`)
1. In your GitHub repository, open **Settings -> Secrets and variables -> Actions -> Variables**.
2. Add two Repository Variables:
   - `VITE_ATTENDANCE_API_URL`
   - `VITE_GOOGLE_CLIENT_ID`
3. `.github/workflows/static.yml` is already configured to pass both variables into `npm run build`, so pushing to `main` (or re-running the workflow) deploys your connected Attendance page automatically.

---

## 7. Testing Attendance Marking and Renewal

1. Open `/attendance.html` and click **Sign in with Google** using your authorized Google account.
   - *(Try signing in with a second Google account to confirm it is rejected with an unauthorized error and displays zero student data.)*
2. Click **+ Add**, enter a student name, and save.
   - Confirm the candidate card appears immediately with blue slots `1`, `2`, `3`, `4`.
   - Confirm rows were added in `Students`, `AttendanceCycles` (`cycle_number = 1`, `cycle_status = ACTIVE`), and `AttendanceRecords` (4 rows with `attended = FALSE`).
3. Tap slot `1` (and `2`), wait for the save toast, and refresh the page.
   - Confirm completed slots remain green with checkmarks after refresh.
   - Confirm `attended` is `TRUE` with a `marked_at` timestamp in `AttendanceRecords`.
4. Tap the small gold refresh icon on that candidate card and confirm the dialog.
   - Confirm only that candidate's slots reset to blue `1`, `2`, `3`, `4`.
   - Confirm `AttendanceCycles` shows Cycle 1 as `COMPLETED` with `completed_at`, Cycle 2 as `ACTIVE`, and all Cycle 1 rows remain preserved in `AttendanceRecords`.
5. Tap the small red trash icon beside the refresh icon and confirm the delete dialog.
   - Confirm the candidate is removed from the active list and stays absent after refreshing the page.
   - Confirm `Students.active_status` is set to `FALSE` and the active cycle becomes `INACTIVE`, while all historical completed cycles and `AttendanceRecords` remain preserved in Google Sheets for future reporting.
