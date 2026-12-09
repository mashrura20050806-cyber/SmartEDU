# Database

PostgreSQL 16, managed through Prisma. The schema is [`../server/prisma/schema.prisma`](../server/prisma/schema.prisma); there are no hand-written migrations, the development flow is `prisma db push`.

```bash
docker compose up -d postgres                       # from the project root, port 5433
cd server
npx prisma db push --schema prisma/schema.prisma    # create or update the tables
npm run seed:all                                    # permissions, administrator, demo school
```

## Main tables

| Area | Tables |
|---|---|
| People | `users` (role, status, section, roll number, guardian phone), `code_reservations`, `account_recovery_tokens` |
| Structure | `school_classes`, `sections` (with `class_teacher_id`), `subjects`, `teacher_assignments`, `section_info` (class routine, syllabus, exam notes, remarks) |
| Academics | `exams`, `marks`, `term_marks` (MT1 / HY / MT2), `attendance_records`, `staff_attendance` |
| Communication | `notices` (scope SCHOOL / CLASS / SECTION / STUDENT), `notifications` |
| Class work | `learning_files` (materials and tasks), `task_submissions`, `submission_comments`, `task_templates` |
| Access and audit | `permissions` (role x module x view/write/modify), `audit_logs` |

Pull changes that add models (for example `section_info`) by stopping the server, running `db push`, then `npm run seed` or `npm run seed:all`.
