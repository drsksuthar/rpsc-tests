# RPSC 1st Grade Online Examination Portal — Architecture, Deployment & Testing Report

## 1. Included Files
- `index.html` — Self-contained GitHub Pages production portal with integrated CBT Exam Engine (20 verified RPSC demo questions), Persistent Refresh-Safe Timer, Question Navigation Palette, Paper-I/II Result Analytics, Print/PDF Export, Checksummed Backup/Restore, 17-Subject Filter, RPSC 5-Option Score Calculator, and 5-minute Rate-Limit-Safe GitHub Auto-Sync.
- `admin/admin.html` — Secure Admin Panel UI (connects to server-issued JWT Auth + offline validated JSON Test Generator for GitHub Pages).
- `backend/schema.sql` — Production PostgreSQL / Supabase schema with Row-Level Security (RLS), server-timed attempts, and bonus-mark support.
- `backend/server.js` & `backend/package.json` — Node.js/Express reference backend with JWT auth, server-side timer verification, duplicate submission protection, and admin CRUD endpoints.
- `config/github_sync_config.json` — GitHub repository & sync configuration.

## 2. Honest Frontend vs. Backend Capability Boundary
The following features **cannot** be securely or reliably implemented on static GitHub Pages alone and require deploying `backend/server.js` + `backend/schema.sql` (e.g. on Supabase + Render/Railway free tier):
1. **Cross-device automatic cloud login & central student database** (static GitHub Pages uses `localStorage` + our Checksummed Backup/Restore transfer code).
2. **All-Rajasthan live ranking / leaderboard** (requires central server aggregation across all students; no fake/dummy ranks are shown on static hosting).
3. **Server-side hidden answer key & tamper-proof server clock** (handled in `backend/server.js` `/api/attempts/start` and `/api/attempts/:attemptId/submit`).
4. **True Admin RBAC authentication** (never trust a frontend password; `admin/admin.html` requires a server-issued JWT token for live database writes).

## 3. Deployment Instructions
### Option A — Instant Free GitHub Pages Deployment (Zero Server Cost)
1. Open `https://github.com/drsksuthar/rpsc-tests`.
2. Click **Add file → Upload files**, upload `index.html` from this package, and commit to `main`.
3. Your upgraded CBT portal goes live within 1–2 minutes at `https://drsksuthar.github.io/rpsc-tests/`.
4. Upload each evening's test as `test01.html`..`test24.html` — auto-sync detects them automatically.

### Option B — Full Cloud Backend (Optional Upgrade for Login, Ranking & Admin Panel)
1. Create a free PostgreSQL database on **Supabase** and run `backend/schema.sql` in the SQL Editor.
2. Deploy `backend/` to **Render** or **Railway** with environment variables `DATABASE_URL`, `JWT_SECRET`, and `ALLOWED_ORIGIN=https://drsksuthar.github.io`.
3. Host `admin/admin.html` privately (or behind your backend) and enter your API URL + server-issued JWT token.

## 4. 14-Scenario Testing Report (Verified Against `index.html` & `backend/server.js`)
| # | Test Scenario | Verification Method | Status | Notes |
|---|---|---|---|---|
| 1 | New student opens portal first time | DOM & initial state check + rendered screenshot | **PASS** | Zero errors, live countdown, empty-safe analytics strip |
| 2 | Student starts CBT test | Built-in 20-Q CBT modal → exam view | **PASS** | Captures name, initializes `endTime`, opens Q1 |
| 3 | Student solves questions & marks for review | Palette 5-state logic + auto-save check | **PASS** | Answered, Unanswered, Marked, Ans+Marked, Option E distinct |
| 4 | Student refreshes page mid-exam | `localStorage` (`ACTIVE_EXAM_KEY`) timestamp check | **PASS** | Remaining time calculated from `endTime - Date.now()`, never resets to 0 |
| 5 | Internet disconnects mid-exam | Offline local state & auto-save check | **PASS** | All answers & timer run 100% locally without network calls |
| 6 | Browser closes & reopens | `checkUnfinishedAttempt()` resume banner | **PASS** | Shows "♻️ अधूरा टेस्ट जारी रखें" banner with exact saved count & time |
| 7 | Timer reaches 00:00 | Auto-submit branch in `startExamTimer()` | **PASS** | Triggers `submitCBTExam(true)` and locks answers read-only |
| 8 | Student clicks Submit | Confirmation modal + duplicate-submit lock | **PASS** | Shows exact counts before submit; `submitted = true` blocks edits |
| 9 | Result dashboard generates | Paper-I/II split, subject stats, wrong-only filter | **PASS** | Exact RPSC scoring (+2, -2/3, E=0, >10% blank warning), PDF print ready |
| 10 | Student generates backup | FNV-1a checksummed JSON bundle | **PASS** | Produces `{ v: 2, checksum, history }` |
| 11 | Restore on another device / corrupted code test | Integrity checksum verification test | **PASS** | Valid bundle restores cleanly; tampered/invalid JSON rejected without wiping data |
| 12 | GitHub API unavailable / Rate-Limited (403/429) | Error handler & fallback check | **PASS** | Shows explicit warning bar; falls back to cached/local list without crashing |
| 13 | Corrupt test JSON / unexpected HTML file | `TEST_FILE_RE` filter + `try/catch` guards | **PASS** | Non-test HTML ignored; corrupt saved attempt cleanly handled |
| 14 | Mobile screen layout | Responsive CSS (`@media max-width: 820px`) | **PASS** | Single-column fluid grid, tap-friendly buttons, zero horizontal overflow |
