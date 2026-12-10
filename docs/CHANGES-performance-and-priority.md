# Performance categories, exam notifications and priority dots

Run `npx prisma db push --schema prisma/schema.prisma` in `server/` after pulling this (adds `exams.category` and `notifications.due_at`), then `npm run seed:demo` for the sample quizzes, class tests, exams and projects.

- **Exam type.** Every exam is a Quiz, Class test, Exam or Project (default Exam), chosen when it is created or edited. MT1 / HY / MT2 term marks appear as "Term exams".
- **Performance page** (`/app/performance`, and `?student=<id>` for staff). Tabs: All, By subject, Quizzes, Class tests, Exams, Projects, Term exams. Subject chips narrow everything to one subject. The overall graph, every subject graph and every point on them are clickable; a point jumps to the assessment(s) behind it. The view is kept in the address bar (`?view=QUIZ&subject=Mathematics`). Students and staff are served by the same server function, so they see the same numbers.
- **API.** `GET /performance/me` and `GET /performance/students/:id` accept `?category=QUIZ|CLASS_TEST|EXAM|PROJECT|TERM` and `?subject=<name>`, and return `facets` (counts for the tabs) alongside the filtered `graph` and `results`.
- **Exam notifications.** Creating an exam dated in the future notifies every active student in the class (`EXAM_NEW`). Exams inside the next 24 hours also get one heads-up and one "very soon" reminder from the minute-by-minute job (`EXAM_DUE_SOON`), exactly like tasks.
- **Priority dot.** Notifications about a task or exam carry `dueAt`. The bell colours a dot from how long is left, updating every minute: red and pulsing under 3 hours, orange under a day, amber under 3 days, green further away, grey once passed.
