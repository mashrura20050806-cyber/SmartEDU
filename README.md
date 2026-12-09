# SmartEDU

SmartEDU is a school academic management and communication app. The first working slice includes the React sign-in and student registration experience, a responsive authenticated dashboard shell, and an Express authentication API backed by PostgreSQL.

## Getting started on macOS (from the zip to a running app)

Everything below is typed in the **Terminal** app. Lines starting with `#` are comments.

### 1. Unzip the project
```bash
cd ~/Downloads
unzip SmartEdu-MashruraTest-v3-updated.zip -x "__MACOSX/*"   # creates a folder called v3
mkdir -p ~/Projects && mv v3 ~/Projects/SmartEDU
cd ~/Projects/SmartEDU
```
(Double-clicking the zip in Finder also works; then `cd` into the extracted `v3` folder.)

### 2. Install the tools (once)
You need Node.js 20 or newer, a PostgreSQL 16 database, and Google Chrome (for the Selenium tests).
```bash
# Homebrew (skip if `brew --version` already works)
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

brew install node          # check with: node -v   (must be 20 or newer)
brew install --cask docker # Docker Desktop - open it once from Applications and wait until it says "running"
brew install --cask google-chrome   # only needed for npm run test:e2e
```
No Docker? Use Homebrew PostgreSQL instead: `brew install postgresql@16 && brew services start postgresql@16`, then create the database with `createdb smartedu` and set `DATABASE_URL` in step 4 to `postgresql://YOUR_MAC_USERNAME@localhost:5432/smartedu?schema=public`.

### 3. Install the project's packages
From the project root (`~/Projects/SmartEDU`):
```bash
npm install
```

### 4. Check the settings file
`server/.env` is already included and matches the Docker database below (port 5433). If it is missing, create it with `cp server/.env.example server/.env` and set:
- `DATABASE_URL=postgresql://smartedu:smartedu-local@localhost:5433/smartedu?schema=public`
- `JWT_SECRET=` any random string of 32+ characters (generate one with `openssl rand -hex 32`)
- `ADMIN_EMAIL` and `ADMIN_PASSWORD` (the real administrator the seed creates)

### 5. Start the database
```bash
docker compose up -d postgres
docker compose ps          # wait until postgres shows "healthy" (about 10 seconds)
```

### 6. Create the tables and load the sample data
```bash
cd server
npx prisma db push --schema prisma/schema.prisma
npm run seed:all           # permissions + administrator + the demo school and demo accounts
cd ..
```
The seed prints a table of demo accounts. It also prints the real administrator's generated sign-in code once; copy it if you plan to use that account.

### 7. Start the app
```bash
npm run dev
```
This starts the API (http://localhost:4001) and the web app. Open **http://localhost:5174**. Stop it with `Ctrl+C`.

### 8. Sign in with one click
Open **http://localhost:5174/quick** (also linked from the sign-in page) and click any role card. All demo accounts use the password `Demo@1234` if you prefer the normal form; the sign-in codes are in the seed output (for example `TCH-DEMA22`).

### 9. Run the tests
Open a second Terminal tab in the project folder.
```bash
cd server
npm test                   # unit, RBAC-matrix and API integration tests - need no database or browser
```
For the Selenium end-to-end tests the app must be running (step 7) and the sample data loaded (step 6). Also add this line to `server/.env` and restart `npm run dev`, because a full run makes many requests:
```
RATE_LIMIT_DISABLED=true
```
Then:
```bash
cd server
npm run test:e2e                      # headless Chrome
E2E_HEADED=true npm run test:e2e      # watch the browser work
```
Selenium finds a matching ChromeDriver for your installed Chrome automatically. Remove `RATE_LIMIT_DISABLED=true` afterwards.

### Troubleshooting
- **`Cannot reach the SmartEDU API`**: `npm run dev` is not running, or the database is down (`docker compose ps`).
- **`Can't reach database server at localhost:5433`**: Docker Desktop is not running; open it and repeat step 5.
- **Port already in use (4001 or 5174)**: stop the other process with `lsof -i :5174` then `kill <PID>`.
- **Quick page says "switched off"**: `NODE_ENV=production` or `QUICK_LOGIN=false` is set in `server/.env`.
- **Quick cards say "Not seeded"**: run `npm run seed:all` again in `server/`.
- **Start fresh**: `docker compose down -v` deletes the database; then repeat steps 5 and 6.

## About the app

SmartEDU is a school academic management and communication app: a React sign-in and student registration experience, a responsive authenticated dashboard shell, and an Express API backed by PostgreSQL.

The server rejects startup when required configuration is missing. Sign-up reserves a server-generated, role-prefixed code for 15 minutes and stores only password hashes and a keyed digest. Each code reservation can be used once. Student sign-up requires a mobile number, guardian phone, roll number, and an existing class/section; every self-registered account (students included) stays pending until an administrator or the principal approves it. Seeded demo accounts are already active. Login checks email, password, selected role, and generated code together; the optional mobile number is checked only when supplied. Five failed attempts pause an account for 2 minutes (`LOGIN_LOCKOUT_SECONDS`). Administrators can manage accounts and roles from **People**, and manage role/module permissions from **Permissions**.

## Current scope

Authentication includes registration, login/logout, session restoration, password changes, bcrypt password hashing, HTTP-only JWT cookies, account lockout, and short-window request rate limiting (see below). Administrators can set up Classes 1-10 with SEC-A and SEC-B for an academic year, manage subjects and their MT1/HY/MT2 maximum scores, assign section class teachers and teaching assignments, and view student rosters. Principals and assigned teachers can view the sections they are authorized for; students can view their fixed-term results. Authorized teachers can record MT1/HY/MT2 marks, with class teachers allowed to modify recorded marks. Authorized users can publish audience-scoped notices and create other exams. Users can also upload, browse and download PDF/image study materials and class tasks; uploads are limited to 10 MB and stored locally under `server/uploads/`. The dashboard shows notices, tasks, marks or exams, and class information according to the signed-in role and permissions.

Administrators can open **Permissions** from the workspace navigation to manage the role/module view, write, and modify matrix. Permission changes are checked by the API; the permissions editor itself is restricted to the `ADMIN` role.

After pulling changes that add or alter Prisma models, stop the running development server, switch to `server`, run `npx prisma db push --schema prisma/schema.prisma`, then run `npm run seed` to apply the default role permissions. Restart the development server afterward. Administrators can use **Classes → Set up Classes 1-10** to create the standard classes and sections for an academic year; rerunning setup for the same year is safe. Locally uploaded files remain on that server and are not stored in PostgreSQL.

## Classroom-style tasks, attendance, AI and quality-of-life features

After pulling this version, stop the server and run `npx prisma db push --schema prisma/schema.prisma` from `server`, then restart. The server adds any missing default permission rows on start-up (`npm run seed` still works and resets them to the defaults).

### Faster rate limits
Limits now use short windows and tell people exactly how long to wait. Sign-in counts only *failed* attempts, per IP + email (a mistyped password at a shared school IP no longer blocks the whole class), and the sign-in page shows a countdown. Recovery emails are limited to 5 per 2 minutes. The AI endpoints are limited per user, and a broad per-IP safety net covers the rest of the API. Safe `GET` requests retry automatically once when the wait is 5 seconds or less. Every value is configurable (see `server/.env.example`); set `TRUST_PROXY=1` behind nginx or a load balancer.

### Tasks (Google Classroom style)
- **Files & tasks** is now a classwork stream: topics, search, Tasks/Materials tabs, and for students *To do / Missing / Done* filters. Your view settings are remembered.
- **Create / edit** (`/app/files/new`, `/app/files/:id/edit`): title and instructions on the left; class/section, points, due date (with quick buttons), topic and a late-work policy on the right. Tasks can be posted without an attachment; attachments can be dragged in, replaced or removed. Unsaved work is autosaved as a local draft. Posts can be duplicated ("reuse post").
- **Task page** (`/app/tasks/:id`): instructions and attachment, plus a *Your work* card for students with file upload, a typed answer, *Save draft*, *Turn in* and *Unsubmit* (until graded), the grade and teacher feedback.
- **Student work** (`/app/files/:id/submissions`): a two-pane reviewer with every assigned student (including those who have not turned anything in), status filters, previous/next student, inline image preview, grade out of the task's points, feedback, *Return*, *Return & next*, *Ask for revision*, and CSV export.

### Attendance
- **Students** see a month calendar, their percentage (late counts as attended; excused days are not held against them) and a warning below `ATTENDANCE_WARNING_PERCENT`.
- **Teachers** pick one of their sections and a date, tap P / A / L / E per student (or *Mark rest present*), add remarks, and save. They can see a date-range report with CSV export. Teachers can edit the last `ATTENDANCE_EDIT_WINDOW_DAYS` days; older edits need the *modify* permission. Students get a notification when marked absent or late.
- **Staff attendance**: teachers and other staff check in/out themselves (check-ins after `STAFF_LATE_AFTER` count as late). The administrator and principal see a daily staff roster, can correct records, and export a 30-day report. Dates use `SCHOOL_TIMEZONE`.
- Permissions live in the new `ATTENDANCE` module and can be changed on the **Permissions** page.

### AI helper
Set `AI_API_KEY` in `server/.env` to switch it on (leave it empty to hide/disable AI everywhere). `AI_PROVIDER=anthropic` (default) or `openai` (any OpenAI-compatible endpoint via `AI_BASE_URL`); `AI_MODEL` is optional. No extra packages are needed.
- **AI helper chat**: available inside a task page (the standalone AI helper menu page has been removed).
- **Ask about this task** on the task page (the task's instructions are given as context).
- **Draft with AI** in the task and notice editors, and **Improve my wording**.
- **Suggest feedback** while grading (uses the typed answer only; student names are never sent to the provider).
- The `AI` permission module controls access: *view* = chat, *write* = drafting tools. Students get chat only by default.
- AI output is always a draft for a person to review.

### Quality of life
Quick search / command palette (`Ctrl`/`Cmd` + `K`) to jump to pages and tasks, proper confirm dialogs instead of browser pop-ups, per-page browser tab titles, drag-and-drop uploads, due-date labels ("due in 3h", "overdue"), saved filters, CSV exports for attendance and grades, keyboard-friendly rosters, and responsive layouts for phones.

### Class hub, teacher information and performance graphs
- **My class** (`/app/class`): every student sees their **class teacher** and a **subject teacher** for each subject (name, email, phone), plus the class routine, syllabus, exam notes and remarks. Teachers see the sections they teach; the principal and administrator see all of them.
- **Class information** is kept by the section's **class teacher** (also the principal and administrator): edit the four boxes and save. Edits are written to the audit log. Other teachers can read but not edit.
- **Student progress** (staff only, on the same page): a paged, searchable and sortable table with each student's average, trend, attendance and an "needs attention" flag, with a link to that student's graph.
- **Performance graph** (`/app/performance`): an improvement line chart (overall and per subject, MT1 -> HY -> MT2 and exam dates), best and weakest subject and an improving / steady / declining label. Students see their own; staff open a student from the progress table (`?student=<id>`).
- API: `GET /api/v1/class-info/me`, `GET|PUT /api/v1/class-info/sections/:sectionId`, `GET /api/v1/class-info/sections/:sectionId/progress`, `GET /api/v1/performance/students/:studentId`, `GET /api/v1/dashboard`. Full reference: `docs/api/openapi.yaml`.
- After pulling this version run `npx prisma db push --schema prisma/schema.prisma` in `server` (adds the `section_info` table), then `npm run seed:all`.

## Sample data, Quick login and tests

### Sample data
`npm run seed:all` in `server/` (same as `npm run seed` then `npm run seed:demo`).

`seed:demo` is safe to re-run and refuses to run when `NODE_ENV=production`. It creates Classes 5 and 6 with SEC-A/SEC-B, four subjects, teacher assignments, one account per role (plus a pending teacher for the approval flow), eight students, six notices (school, role, class, section and single-student), class tasks and materials, student submissions in every state (draft, submitted, late, graded, returned, missing) with comments, term marks and two exams per class, two weeks of student and staff attendance (one student is deliberately below the 75% warning line), notifications, task templates and audit-log entries. All accounts are defined in `server/src/config/demoAccounts.js`; they share the password `Demo@1234` (override with `DEMO_PASSWORD`) and have fixed sign-in codes such as `TCH-DEMA22`.

### Quick login
Open [http://localhost:5174/quick](http://localhost:5174/quick) (also linked from the sign-in page in development) and click a card to sign in as that demo account: Admin, Principal, two Teachers, two Class Teachers, Assistant and two Students.

- Only the accounts listed in `demoAccounts.js` can be reached, by fixed key. The endpoint (`POST /api/v1/auth/quick-login`) never accepts an email or an id, so real accounts are out of reach.
- It is **always off when `NODE_ENV=production`**; set `QUICK_LOGIN=false` in `server/.env` to switch it off in development too. When off, the API answers 404 and `/quick` says it is switched off.

### Tests
Run from `server/`: `npm test` (unit, RBAC-matrix and API integration tests; no database or browser needed) and `npm run test:e2e` (Selenium, Chrome). Full steps are in step 9 above.
The unit tests cover the schemas, services, middleware, factories and singletons, the demo-account data (unique keys/emails/codes, every role present) and Quick login (gating, safe user shape, lockout reset, controller validation, production switch-off).

The end-to-end tests drive a real Chrome through Quick login for every role, check each role's menu against the permission matrix, open every page in each menu, test route guards, the regular sign-in form, and workflows (publish a notice and read it as a student, turn in and unsubmit a task, take attendance, view marks, approvals and permissions). Options: `E2E_BASE_URL` (default `http://localhost:5174`) and `E2E_HEADED=true` to watch the browser.
