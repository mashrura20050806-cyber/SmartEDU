# Backend

The SmartEDU API lives in [`../server`](../server) (Express + Prisma + PostgreSQL). This folder is kept as a pointer so the repository layout matches the project plan.

## Layers

```
routes/        URL -> middleware chain -> controller        (routes/index.js mounts everything under /api/v1)
middleware/    authenticate, authorize(module, action), validate(schema), uploadSingle(field), notFound, errorHandler
controllers/   parse the request, call a service, answer with utils/apiResponse
services/      business rules (who may see or change what)  - scope.service.js is the one place that answers "which sections can this user see?"
repositories/  Prisma queries for files, permissions and the audit log
core/          singletons (AppConfig, Logger, DatabaseConnection, PermissionRegistry) and factories (CodeFactory, DashboardFactory)
utils/         apiResponse, pagination, graphData (progress-graph series), hashing, tokens, file storage
```

## Commands (run from `../server`)

| Command | What it does |
|---|---|
| `npm run dev` | API on http://localhost:4001 with auto-reload |
| `npm test` | Unit, RBAC-matrix and API integration tests (no database needed) |
| `npm run test:e2e` | Selenium tests against the running app |
| `npm run seed:all` | Default permissions, administrator and demo school |

The API reference is in [`../docs/api/openapi.yaml`](../docs/api/openapi.yaml).
