# Privacy, access and marks fixes

## Fixed
- Notification / notice click now opens `/app/notices?notice=<id>`, scrolls to that notice and highlights it. Works when the page is already open (it refetches if the notice is newer than the list).
- Black page when creating an exam: the create response lacked `_count`, and the list read `exam._count.marks`. Exams now always carry the count, the page is defensive, and an error boundary around every page stops a render error from blanking the app.
- Privacy/access: section scope (#1), user directory (#2), assistant file/attendance access (#3), `.env` removed from the zip and production start-up refuses `RATE_LIMIT_DISABLED=true` or a placeholder `JWT_SECRET` (#4).
- Logic: term marks null-to-value (#5), bulk grading notifications + "grade missing" (#6), teacher file scope (#7), teachers correct marks in their assigned class/subject (#8), assistants can check in (#9), inactive students and cross-teacher overwrite in attendance (#10), notice author typo edits (#11), task stats query (#12).
- Features: edit/delete exam, bulk mark entry ("Save all"), clear a mark, CSV export of an exam's marks, task comments also notify the section's class teacher.

## Not done (need design decisions or schema changes)
Per-period attendance, guardian accounts/alerts, notice pinning/expiry/attachments/read receipts, academic-year rollover/promotion, PDF report cards.

No schema change in this round, so no `prisma db push` is needed.
