# Test Plan — TestPilot AI

Owner: Mayuri Chatap · Project key: TPQA · Version under test: main branch, December 2026

## 1. Objective
Verify that TestPilot AI works end to end, looks right on every screen size and theme, keeps projects separate, and that its API is secure and fast enough, before every release to production.

## 2. Scope
In scope: all 12 modules (Dashboard & Projects, Requirements, Test Cases, Test Data, Documents, API Testing, Automation Lab, Performance Testing, Security Testing, Bug Management, Reports, AI QA Assistant), User Management, Settings, Documentation, API Docs, login, registration, password reset, themes, responsive layout.
Out of scope: load beyond the free hosting limits, third-party services themselves (Groq, Brevo, Neon), browsers other than Chromium for automation.

## 3. Test approach
| Level | What | Tool |
|---|---|---|
| Functional end-to-end | Real user flows in a real browser | Playwright (28 tests, e2e/) |
| UI audit | Every page at 375, 768 and 1280 px: overflow, one page heading, named buttons, labelled inputs, red star on mandatory fields, console errors, failed API calls | Playwright (qa/audit.spec.js) |
| API | Login required (401), CSRF header (403), validation (400), unknown route (404), standard JSON shape, response time under 1 s, security headers | Playwright request API |
| Performance | Page load under 2.5 s, API p95 under 300 ms over 30 requests, main bundle under 1.2 MB | Playwright + timings |
| Integration | Every route against a real PostgreSQL database, project isolation, email, security | node:test + supertest (70 tests) |
| Continuous | All of the above on every push | GitHub Actions |

## 4. Entry and exit criteria
Entry: build succeeds, database migrated and seeded, `npm run dev` running.
Exit: 100 % of checks pass; no open Critical or High defect; every defect retested and closed.

## 5. Environments
Local: Windows 11, Node 22, PostgreSQL 17 (embedded, port 5433), Chromium. Production: Vercel (frontend), Render (API), Neon (database).

## 6. Defect management
Defects are logged in TestPilot (Bug Management, project TPQA) with severity, priority, steps, expected and actual results, linked test case, and move through New → Assigned → In progress → Fixed → Retest → Verified → Closed.

## 7. Risks
Free hosting sleeps after inactivity (first request slow); AI answers depend on the provider; email depends on the Brevo API key.

## 8. Deliverables
Test cases and executions in project TPQA, QA run results (qa/results/run-1.json, run-2.json), defect list (qa/results/defects.json), this plan and the Test Summary Report.
