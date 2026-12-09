# Tests

| Command (run in `server/`) | What it runs | Needs |
|---|---|---|
| `npm run test:unit` | unit tests (`tests/unit`) | nothing running |
| `npm test` | unit + rbac + API integration tests | PostgreSQL for `tests/integration` |
| `npm run test:coverage` | unit + rbac with **function coverage**; fails below **80%** | nothing running |
| `npm run test:coverage:all` | same, plus `tests/integration` | PostgreSQL |
| `npm run test:e2e` | Selenium suite (`tests/e2e`): quick login, workflows, **integration** | the app running, seeded data, Chrome |
| `npm run test:e2e:coverage` | Selenium suite + **browser (client) function coverage** report | same as above |
| `npm run start:coverage` / `npm run coverage:report` | API server coverage while the Selenium suite runs | see below |

## Unit tests and the 80% function target
`npm run test:coverage` uses Node's built-in coverage (`--test-coverage-functions=80`), over every file in `src/`.
Shared fakes live in `tests/unit/support/autoFake.js` (an in-memory "auto" database, role fixtures, fake request/response).
Two kinds of unit test exist and are named accordingly:
* **Behaviour tests** (e.g. `submissionService`, `helpersAndSchemas`, `repositoriesAndSmallServices`, `aiService`,
  `dashboardAndReportCard`) assert specific rules: who may do what, limits, status codes, what is saved and who is notified.
* **Contract tests** (`controllerContracts`) call *every* controller handler with a failing service layer and check that
  each request ends exactly once, bad input is a 400 before any service call, service failures reach `next()` untouched,
  and no promise is left unhandled. They prove every handler runs and fails safely; they do not assert each handler's happy path.

## Selenium
Setup (once): PostgreSQL up, `npx prisma db push`, `npm run seed:all`, `RATE_LIMIT_DISABLED=true` in `server/.env`,
then `npm run dev` from the project root. The suite reads the client address from `CLIENT_URL` in `server/.env`
(override with `E2E_BASE_URL`). `E2E_HEADED=true` shows the browser.

* `quickLogin.e2e.test.js` - one-click login per role, every menu page loads, signed-out redirects.
* `workflows.e2e.test.js` - sign-in form, notices, tasks, attendance, marks, approvals.
* `integration.e2e.test.js` - **cross-layer journeys** that check the UI *and* the API/database behind it:
  account lifecycle (register -> pending -> admin approves -> signs in), role-based API access, UI equals API data,
  attendance round trip with notification, notice round trip, health / 404 / deep-link behaviour.

Files run one at a time (`--test-concurrency=1`) because they share one database.

## Coverage while Selenium runs
* **Client:** `npm run test:e2e:coverage` collects Chrome DevTools coverage of the React code as the tests browse and prints
  function coverage per `src/` file (`coverage/e2e-client/`, summary in `coverage/e2e-client-summary.json`).
* **Server:** start the API with `npm run start:coverage` (instead of the server half of `npm run dev`), run the Selenium
  suite, then stop the API with Ctrl+C so V8 writes its dump, and run `npm run coverage:report` for server + client together.
