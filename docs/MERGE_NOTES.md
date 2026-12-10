# Merge notes: SmartEdu Test4269 + Test25 (security)

Base for product/UI decisions: **Test4269** (newest). Base for security decisions: **Test25**.
Everything unique to either archive was kept; only genuinely overlapping edits needed a choice.

## Security (Test25 wins)
- Session invalidation via `User.tokenVersion` (password change/reset ends old sessions).
- `NODE_ENV` defaults to production; `RATE_LIMIT_DISABLED` is refused in production.
- Daily AI limit; prompt-injection wrapping, extended to 4269's new `/ai/search`.
- Self-registration: every new account is `PENDING` (4269 auto-activated students); `publicRoles`
  stops ADMIN/PRINCIPAL self-registering. Client notice updated to match.
- Admin-lockout guards, `guardianEmail` privacy rules, CSV formula-injection guard, `onDelete: Restrict`
  on relations that used to cascade, teachers must pick a class when sharing files.

## Product / UI (Test4269 wins)
- Whole visual redesign and animations, live SSE notifications, due-soon reminders, notification priority
  and dedupe keys, subject totals + marks overview, audit-log panel (filters + cursor paging), dashboard
  priority ranking, calendar, command palette, SEC-A/SEC-B registration sections.
- **Mark caps: 100** (restored; 4269 had 100000). Exam/subject marks are capped in `marks.schema.js`,
  `subject.schema.js` and the matching BVA tests.
- **Assistants may post notices/files to a class or section** (4269). Test25 limited them to school-wide.
  They still cannot address an individual student or see other people's class-scoped notices.

## Kept from Test25 (not in 4269)
Timetable + substitutions + leave, year rollover and class archive, report cards, exam edit/delete and bulk
mark entry, per-period attendance, notice pin/expiry/attachments/read receipts, bulk "grade missing",
CSV user import, task template editing, notification pagination/clear-read (ported into 4269's live
notification context), reminder de-duplication.

## Merged by hand
- Audit: 4269's inline `EXAM_CREATED` / `MARK_RECORDED` / `MARK_UPDATED` and `TERM_MARKS_SAVED` entries;
  Test25's `audited()` wrapper for its own operations. `AUDIT_ACTIONS` matches the Prisma enum (a test checks).
- `listAuditLogs` validates input itself (400s) as well as in the controller.

## Errors fixed
- Test25 crashed on boot: `marks.controller.js` did not export `reportCard`/`sectionReportCards`.
- Dashboard test: stub lacked `taskSubmission.findMany` (student task ranking); now uses relative dates.
- Test log noise (`P2021`, "Request failed"): intentional output of the error-handler tests; logger is
  now silent under `node --test` (`LOG_IN_TESTS=true` to see it).
- Stale `notification.createMany` stubs, `express-rate-limit` v8-only option on v7, lint errors.

## Merged6 + Merged_5 reconciliation (this pass)
Base: **Merged6** (kept its performance-categories/priority-dot feature set, see
`CHANGES-performance-and-priority.md`, which Merged_5 did not have). One real regression from
Merged6 was fixed using Merged_5's copy, and Merged_5's missing regression test was restored:

- **Security regression fixed**: `section.service.js` `studentScope()`'s `OR` clause had picked up two
  loose duplicate entries (`{ assignments: { some: { teacherId } } }` and
  `{ schoolClass: { assignments: { some: { teacherId } } } }` with no `sectionId: null` guard) alongside
  the correct ones. Net effect: a teacher assigned to just **one** section of a class could see the
  roster of **every** section in that class. Only a whole-class assignment (`sectionId: null`) should
  open every section. Resolved by dropping the two loose clauses, matching Merged_5's fix.
- Restored `tests/integration/teacherAssignment.test.js` (present in Merged_5, missing from Merged6),
  which pins this exact rule (asserts the `OR` has exactly 3 clauses, no duplicates, and that every
  class-level clause requires `sectionId: null`).
- Removed two stray duplicate test files found in both archives, `authSchema.blackbox.test (1).js` and
  `noticeSchema.blackbox.test (1).js` (byte-identical to their un-suffixed counterparts and, since
  `npm test` globs `*.test.js`, never actually executed — dead weight, not a behavioral issue).
- Everything else that differed between the two zips was Merged6-only feature work (performance
  categories/filters, clickable chart points, the dashboard's `framer-motion` transitions, the
  redesigned audit-log cards) that Merged_5 simply predates; none of it conflicted with the fix above.

## After pulling this
1. `cd server && npm i && npx prisma generate && npx prisma db push` (schema gained columns/models).
2. `npm test` (Merged6's suite plus the restored `teacherAssignment.test.js`; this merge was done without
   network access, so the full suite was reviewed by hand but **not actually executed** — run it before
   you rely on it), `npm run lint` in server and client.
3. e2e tests (`npm run test:e2e`) need Postgres and were **not** run when this was merged.
4. `server/.env` is intentionally not included. Use `.env.example`; rotate any secrets from the old zip.

## Running a second, completely separate copy
Ports and the database are overridable, so nothing needs editing. In the new folder:
1. `docker compose -p smartedu_merged up -d` with `POSTGRES_PORT=5434` set (own container + own volume).
2. `server/.env`: `PORT=4101`, `CLIENT_URL=http://localhost:5274`, a new `JWT_SECRET`,
   `DATABASE_URL=postgresql://smartedu:smartedu-local@localhost:5434/smartedu?schema=public`.
3. `cd server && npm i && npx prisma generate && npx prisma db push && npm run seed:all`.
4. Run `npm run dev` from the project root. Ports are read from `server/.env`, so nothing else is needed.
