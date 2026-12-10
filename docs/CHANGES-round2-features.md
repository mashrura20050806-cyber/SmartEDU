# Round 2: new features

**Required before starting the server:** `cd server && npx prisma db push` (new tables/columns: `NoticeRead`, `PromotionRecord`, notice pin/expiry/attachment fields, `AttendanceRecord.period`).

## Per-period attendance
Period 0 = whole-day register (default); 1-12 = single periods. Each (student, date, period) is its own row, so two teachers no longer overwrite each other. Percentages and reports collapse periods into one status per day (whole-day register wins; otherwise any ABSENT-majority -> ABSENT, then LATE, else PRESENT/EXCUSED). Inactive students can no longer be marked.

## Notices
Pin to top, optional expiry (hidden from the audience after it passes; authors and leadership still see it), one attachment (PDF/image, 10 MB), read receipts (authors/leadership see who has and has not read). Clicking a notice or notification opens `/app/notices?notice=<id>` and scrolls to it.

## Year rollover and promotion (Administrator only: Year rollover)
Generic policy, pass mark 60:
- Each subject's term marks are converted to % of that term's maximum (marks are out of 100) and averaged per subject; the student's result is the average across subjects.
- 60% or more: promoted to the next grade. Under 60%: repeats the same grade. Final grade: graduates (account set inactive).
- A student with no marks in some subject is HELD (not processed) until marks are entered, or the admin overrides.
- The preview shows each suggestion; the admin can override any student before applying. Every decision is stored in `PromotionRecord` and audited. "Prepare year" creates the next year's classes/sections/subjects.

## Report cards
Reports > Report cards: per student or whole section, with a pass/fail result. Use Print > Save as PDF (browser print with print CSS; no PDF library is bundled).

## Marks out of 100
Exam and term maximums are capped at 100 in the validators and inputs.

## Round 3: security and logic fixes from the audit (S2, S3, S5, S7, S8, S9, S11, L4, L9, L10, L11)
Run `npx prisma db push` again (new `User.tokenVersion` column and audit actions).
- **S3** `NODE_ENV` now defaults to **production** (fail closed). `.env.example` sets `NODE_ENV=development`. The reset link is only returned in the API response when `NODE_ENV` is not production AND `ALLOW_DEV_RECOVERY_LINK=true` and SMTP is not set up.
- **S2** Every self-registered account (students too) starts PENDING until an administrator approves it. ADMIN and PRINCIPAL can no longer be requested through the public form (validator and service).
- **S5** Sessions carry a version; changing or resetting a password (or an admin changing it) ends every older session.
- **S7** An administrator cannot suspend/demote themselves or another administrator; a principal cannot change another principal; the last active administrator is protected.
- **S8** A locked account now takes as long to reject as any other failure.
- **S9** The `<data>` delimiter is stripped from untrusted text before it goes to the AI provider; added a per-user daily cap (`AI_DAILY_LIMIT`, default 150).
- **S11** The audit trail now records exam create/edit/delete, mark changes, term-mark saves, password changes/resets, class/section/subject/teacher-assignment changes. `GET /audit` validates the action (400 instead of 500) and filters by actor, from, to, and `before` (paging).
- **L4** Changing only a subject's maximum is now checked against recorded term marks.
- **L9** A class teacher sees their class's subjects even with no teaching assignment.
- **L10** Sign-up offers every section, not only SEC-A/SEC-B. Academic year must be `2026` or `2026-2027` (`2026-27` is stored as `2026-2027`).
- **L11** The app signs out in the UI when the server reports the session ended, and reloads permissions when the tab regains focus.
- Hygiene: two stray `... (1).js` test files were renamed so they actually run.

## Round 4: remaining items, timetable, and the unread areas
Run `npx prisma db push` again (new tables `timetable_periods`, `timetable_entries`, `timetable_substitutions`, `staff_leaves`; new columns `guardian_email`, `archived_at`, `duration_days`; stricter delete rules). New permission rows (TIMETABLE, LEAVE) are added automatically on server start; the unused AUTH row was removed.
- **Timetable** (Timetable in the menu): school bell schedule (periods 1-12 with times and breaks); a weekly grid per section (day x period -> subject, teacher, room); a teacher cannot be double-booked; one-day substitutions or cancellations with a list of teachers who are actually free; "My timetable" for students and staff showing cover and cancellations. Students, teachers and the substitute are notified.
- **Staff leave** (Leave): staff request days off; leadership approves or rejects; approved leave marks the teacher unavailable and lists their lessons that still need a substitute.
- **Guardian email alerts**: an optional guardian email on the student; a whole-day absence emails the guardian (needs SMTP). Guardian *accounts* (a login for parents) are not built.
- **CSV import of accounts** (People > Import CSV, administrator only): up to 300 rows, per-row errors, one-time temporary passwords and login codes returned for the admin to hand out.
- **Notifications**: paging ("Show older"), delete one, clear read, automatic clean-up (read after 60 days, any after 180).
- **Classes**: archive/restore a finished year's class (refused while active students remain); archived classes leave everyday lists.
- **Templates**: edit, due date from a duration, administrators can list all.
- **Submissions**: "return for changes" and resubmission.
- **Data safety**: deleting a teacher can no longer delete their exams, files or notices (Restrict); deleting a section with students is refused.
- **Unread areas checked**: mailer, logger, CodeFactory, PermissionRegistry, seed scripts, authorize and authenticate: no further defects found. Client pages were checked by searching for risky patterns (HTML injection, stored tokens, unsafe links, unhandled promises, date handling) and by reading the pages changed in these rounds, not line by line.
- **Tests**: 357 unit/RBAC tests now run against the real `zod` and all pass. The HTTP integration tests (`tests/integration`) and Selenium tests still need `npm install` and were not run.

## Known limits
- The browser's "today" uses the computer's clock; the server uses the school time zone (`SCHOOL_TIMEZONE`). Someone using the app from another time zone near midnight may see a one-day difference.
- `authorize` still reads the permission table on every request. That is deliberate: changes take effect immediately and are correct with several server instances. The cache is used only for dashboards.
- The dashboard still loads full notice and task lists to show a count and three items.
- Not built: guardian login accounts, SMS, MFA, email verification, rubric/late-penalty grading, per-type notification preferences.

## Not fixed (and why)
- **S4** rotate your own secrets if the first zip was shared (`.env` is removed from every zip I produce).
- **S1/S6/S10/L2/L3/L5/L6/L7/L8, L12, L13, L15 and attachTaskStats** are fixed (rounds 1-4).
- **S8 registration enumeration (409)** and the password-strength policy: left as is. Registration needs a distinct error and every account is now approved by hand.
- **L12 dead AUTH/RBAC permission rows**: documented only. Removing rows from the matrix touches the database seed and the Permissions page.
- **L13 templates, L14 two marks systems, L15 cascade rules**: design decisions, not changed.
- **Other performance items** (dashboard loading full lists, per-request permission reads, notification paging, the 10-minute task toast).
- **Features**: guardian accounts and alerts, timetable, email/SMS notifications, MFA, CSV import, CSV export, resubmission/return-for-revision, archive of classes.

## Not built
Guardian accounts and alerts. Not run for real: the full test suite needs the real `zod`; new tests were run against a stand-in.
