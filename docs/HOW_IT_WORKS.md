# How TestPilot AI works

> For the full list of modules, pages and the roadmap see [PROJECT_GUIDE.md](../PROJECT_GUIDE.md). This file is a gentle code tour of the core.

This guide explains the project from the top down, so you can understand it and explain it to others
(interviewers, recruiters, teammates). Read it in order.

---

## 1. The big picture: three layers

```
 Browser (what the user sees)          Server (the rules)                Database (the memory)
 ┌──────────────────────────┐   HTTP   ┌───────────────────────────┐ SQL ┌──────────────────┐
 │ React app  (port 5173)   │ ───────▶ │ Express API  (port 4000)  │ ──▶ │ PostgreSQL       │
 │ pages, forms, charts     │ ◀─────── │ login, permissions, logic │ ◀── │ users, projects, │
 └──────────────────────────┘   JSON   └───────────────────────────┘     │ test cases, bugs │
                                                                         └──────────────────┘
```

- **Frontend** (`frontend/`): React. It only *displays* data and *sends* what the user typed. It makes no
  security decisions, because anything in the browser can be changed by the user.
- **Backend** (`backend/`): Node.js + Express. Every request comes here. It checks who you are, whether you
  are allowed, whether the data is valid, and then reads or writes the database.
- **Database**: PostgreSQL. Tables for users, projects, test cases, executions, bugs, comments, API runs and
  activity logs. We talk to it through **Prisma**, which turns JavaScript calls into SQL.

**One-line explanation for an interview:** "It's a three-tier app: a React frontend talks to an Express REST
API over JSON, and the API stores everything in PostgreSQL through Prisma, with authentication and role-based
authorization enforced on the server."

---

## 2. Folder map: where to find things

| Path | What it is |
|---|---|
| `backend/prisma/schema.prisma` | **The data model.** Every table, column and relationship. Start here. |
| `backend/prisma/migrations/` | SQL generated from the schema; creates the tables |
| `backend/prisma/seed.js` | Demo users and demo project |
| `backend/src/server.js` | Starts the server |
| `backend/src/app.js` | Wires everything: security headers, routes, error handler |
| `backend/src/middleware/auth.js` | "Who are you?" and "are you allowed?" |
| `backend/src/routes/*.js` | One file per module: auth, projects, testcases, bugs, apitests, dashboard |
| `backend/src/utils/safeRequest.js` | Sends API-tester requests safely (SSRF protection) |
| `backend/src/utils/assertions.js` | Checks responses (status, JSON path, JSON Schema…) |
| `backend/tests/api.test.js` | Backend integration tests |
| `frontend/src/App.jsx` | Layout: sidebar, header, project switcher, page routing |
| `frontend/src/pages/*.jsx` | One file per page |
| `frontend/src/components/ui.jsx` | Reusable pieces: modal, toast, badge, loading/error states |
| `frontend/src/lib/api.js` | The single function every page uses to call the backend |
| `e2e/core-flow.spec.js` | Playwright tests that click through the real UI |

---

## 3. Follow one click from start to finish

The best way to understand the app: follow what happens when a tester clicks **Mark Failed** on a test case.

**Step 1: the page (frontend/src/pages/TestCases.jsx).**
The `Execute` component collects the step results and the actual result, then calls:
```js
api(`/projects/${id}/testcases/${tcId}/execute`, { method: 'POST', body: { status: 'FAILED', actualResult, stepResults } })
```

**Step 2: the API helper (frontend/src/lib/api.js).**
It sends an HTTP POST with the data as JSON. The browser automatically attaches the login cookie. It also adds
the header `X-Requested-With: testpilot` (explained in section 5).

**Step 3: Vite forwards it.** In development, the frontend runs on port 5173 and `vite.config.js` forwards every
`/api/...` call to the backend on port 4000.

**Step 4: Express receives it (backend/src/app.js).** The request passes through a chain of checks, in order:
```js
app.use('/api/projects/:projectId/testcases', authenticate, canWrite, projectAccess, testcases);
```
1. `authenticate`: reads the cookie, verifies the login token, loads the user. No valid token → **401**.
2. `canWrite`: Viewers may only read. A viewer trying to POST → **403**.
3. `projectAccess`: is this user a member of this project? If not → **404** (we don't even admit the project exists).

**Step 5: the route (backend/src/routes/testcases.js → `/:id/execute`).**
- Validates the body with **zod**: status must be one of the allowed values, text not too long, etc. → **400** if not.
- Applies business rules: you can't mark a test Passed if a step failed; a Failed result needs an actual result.
- Saves in a **transaction**: creates a `TestExecution` row (history) *and* updates the test case's status.
  Both succeed or neither does.
- Writes an activity log entry ("Executed DEMO-TC-004: FAILED") — that's what appears on the dashboard.

**Step 6: the response.** Every endpoint answers with the same JSON shape:
```json
{ "success": true, "message": "Execution recorded", "data": { ... } }
```
Errors use the same shape with `"success": false` and a readable message, from one central error handler at
the bottom of `app.js`.

**Step 7: back in the browser.** The page shows a green toast, reloads the data and offers
**"Report bug from this failure"**, which opens the bug form already filled with the steps, expected and actual
results, linked to the test case.

Every other feature follows exactly this pattern: **page → api() → middleware checks → route validates →
Prisma writes → JSON back → page updates.**

---

## 4. Each module in one paragraph

**Authentication.** Passwords are hashed with bcrypt (never stored readable). On login the server creates a
signed **JWT** and stores it in an **httpOnly cookie**, which page JavaScript cannot read, so an injected script
can't steal it. Changing your password increments `tokenVersion`, which invalidates all your other sessions.
New accounts are always QA Engineer; a user cannot send `"role": "ADMIN"` to promote themselves (there is a test for this).

**Roles.** Admin (everything + user management), QA Engineer and Automation Engineer (work inside their
projects), Viewer (read only). Enforced on the server; the frontend only hides buttons for convenience.

**Projects.** Each project has a short key like `SHOP`, used to build readable IDs: `SHOP-TC-001`, `SHOP-BUG-001`.
IDs come from a counter on the project that is increased inside a database transaction, so two people creating
test cases at the same moment never get the same ID (tested with 5 parallel requests).

**Test cases.** Full CRUD plus duplicate, search, filters, sorting and pagination done in the database (not in the
browser, so it stays fast with thousands of rows). CSV import is **all-or-nothing**: if row 7 is invalid, nothing is
imported and you're told which rows are wrong. CSV export protects against **CSV formula injection** (a cell like
`=HYPERLINK(...)` would run in Excel; we prefix it with `'`).

**Bugs.** The lifecycle is a **state machine** (`TRANSITIONS` in `routes/bugs.js`): from NEW you can only go to
ASSIGNED, from FIXED to RETEST or REOPENED, and so on. The server rejects illegal jumps such as NEW → CLOSED with
**409 Conflict**. The UI only shows the allowed next steps.

**API tester.** Your request goes to *our backend*, which sends it on your behalf and measures the time. This is
needed because browsers block most cross-site calls (CORS) — and it creates a security risk, covered next.
Assertions supported: status code, response time, body contains, JSON path value (`data.items[0].id`) and
JSON Schema validation.

**Dashboard.** All numbers come from live database queries (`routes/dashboard.js`) using `groupBy`
counts — nothing is hard-coded.

---

## 5. Security features (great interview talking points)

| Risk | What could happen | How TestPilot prevents it |
|---|---|---|
| **SSRF** (Server-Side Request Forgery) | A user puts `http://169.254.169.254/` in the API tester and makes *our server* read cloud secrets or internal services | `safeRequest.js` resolves the hostname, blocks private/local/reserved IPs (IPv4 and IPv6), re-checks every redirect, and connects to the exact IP it checked (prevents DNS rebinding) |
| Broken access control | User A opens User B's project by changing the ID in the URL | `projectAccess` middleware checks membership on every request |
| Privilege escalation | Registering with `role: ADMIN` | Role is never read from the request |
| Token theft (XSS) | A script steals the login token | Token lives in an httpOnly cookie |
| CSRF | Another website submits forms using your cookie | Every write must carry `X-Requested-With: testpilot`, which other sites can't add; cookie is `SameSite=Lax` |
| Brute force | Guessing passwords | Rate limit on login/register (30 per 15 min) |
| Secret leakage | Tokens saved in API history | Auth headers and secret-looking query values are removed before saving |
| CSV injection | Exported file runs formulas in Excel | Dangerous cells are escaped |
| Bad input | Huge or malformed data | zod validation on every endpoint, body size limit |

---

## 6. How it is tested

**Backend integration tests** (`backend/tests/api.test.js`, run with `npm test`): 10 tests that call the real
API against a real, separate database (`testpilot_test`, wiped before each run). They cover: role-injection on
register, validation errors, project isolation, unique IDs under concurrency, execution rules, CSV import/export,
every bug transition, SSRF blocking (including via redirect), assertions, secrets not stored, viewer
read-only, live dashboard counts, and session revocation after password change.

**End-to-end tests** (`e2e/core-flow.spec.js`, run with `npm run test:e2e`): Playwright opens Chromium and
clicks through the app like a user: wrong-password error, create test case → fail it → report a bug from it,
send an API request with an assertion, and confirm a viewer sees no edit buttons.

The e2e tests use `getByRole` / `getByLabel` locators, the approach Playwright recommends: they find elements the
way a user (or screen reader) does, so they don't break when styling changes. Every form field has a real label,
which is also good accessibility.

---

## 7. What each technology does (and why)

| Technology | Role | Why this choice |
|---|---|---|
| React + Vite | UI and fast dev server | Industry standard; Vite reloads instantly |
| Tailwind CSS | Styling via classes | Consistent design without writing CSS files; easy dark mode |
| Recharts | Dashboard charts | Simple React charts |
| Express 5 | Web server and routing | Most common Node.js framework; v5 handles async errors automatically |
| Prisma | Database access + migrations | Readable queries, schema file documents the database |
| PostgreSQL | Database | Reliable relational DB; free hosting on Neon |
| embedded-postgres | Local DB without installation | One command to start; same PostgreSQL as production |
| zod | Input validation | Clear rules and error messages per field |
| bcryptjs / jsonwebtoken | Passwords / login tokens | Standard, well-tested |
| node:test + supertest | Backend tests | Built into Node, no extra framework |
| Playwright | End-to-end tests | Your core skill; reliable auto-waiting |

---

## 8. A 60-second explanation you can give

> "TestPilot AI is a QA management platform I designed, built and tested. It's a React frontend with an
> Express REST API and PostgreSQL through Prisma. Testers manage projects, write test cases, execute them
> step by step with history, and turn a failed test into a pre-filled bug report. Bugs follow an enforced
> lifecycle — the server rejects invalid transitions. There's a Postman-style API tester with assertions and
> JSON Schema validation, and because the server sends those requests, I protected it against SSRF by blocking
> private IPs, re-checking redirects and pinning the resolved IP. Access is role-based and enforced on the server,
> and I covered it all with integration tests and Playwright end-to-end tests. Next I'm adding an AI assistant
> with RAG, plus Playwright and k6 execution in isolated workers."

---

## 9. Try it yourself to learn

1. Open `backend/prisma/schema.prisma` and find how `Bug` links to `TestCase`.
2. Log in as viewer, open DevTools → Network, and try a POST with the API tester on
   `http://localhost:4000/api/projects/...` — see the 403.
3. In the API tester, send `GET http://169.254.169.254/` and read the "Blocked" message — that's the SSRF guard.
4. Break a rule on purpose (move a NEW bug to CLOSED with the API tester) and see the 409.
5. Change a message in `routes/testcases.js`, run `npm test`, and watch which test notices.
