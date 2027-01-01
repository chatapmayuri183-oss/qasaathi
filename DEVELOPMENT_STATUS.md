# Development status

Short tracker. The full module-by-module status, walkthrough and roadmap are in [PROJECT_GUIDE.md](PROJECT_GUIDE.md).

_Last updated: 1 Jan 2027_

## Where we are
**All 12 modules are built and tested** (26 Dec 2026), plus API docs, CI workflow and deployment files.
All 24 points of the QA review and all points of the design review are built on the `new-design` branch (31 Dec 2026).
The live site still runs `main`. Next: the owner checks `new-design`, then it goes live.

## Verified
- 133 backend integration tests pass against real PostgreSQL (`npm test`) — including real Playwright worker runs and real k6 runs
- 86 Playwright end-to-end tests pass in Chromium (`npm run test:e2e`)
- Production build succeeds; every page checked by screenshot; Word/Excel exports opened and checked

## Modules
| # | Module | Status |
|---|---|---|
| 1 | Dashboard & Projects | ✅ |
| 2 | Test Cases | ✅ |
| 3 | API Testing (environments, secrets, collection runner) | ✅ |
| 4 | Bugs (lifecycle, attachments) | ✅ |
| 5 | Automation Lab (Playwright worker, Demo Shop, AI scripts) | ✅ |
| 6 | Performance Lab (k6 or built-in engine) | ✅ |
| 7 | AI Assistant + RAG document Q&A | ✅ |
| 8 | Requirements + traceability | ✅ |
| 9 | Test Data Generator | ✅ |
| 10 | Security Testing Lab | ✅ |
| 11 | Reports & Analytics | ✅ |
| 12 | Users & Settings (password reset, notifications) | ✅ |
| + | Waterline design system (docs/DESIGN_SYSTEM.md, /design-system) | ✅ |
| + | Plimsure name and ring-and-waterline logo in the app, browser tab and phone icons | ✅ |
| + | One menu link per page, duplicates removed (e2e/no-duplicates.spec.js) | ✅ |
| + | Design review points: calm tables, phone cards, signature colours, three text sizes, faster first visit | ✅ |
| + | Test runs, releases, exploratory sessions, schedules | ✅ |
| + | Business risk and Test first, release progress, defect leakage, environments | ✅ |
| + | Shared steps, data rows, versions, reviews, own fields | ✅ |
| + | Project roles, invitations, My work, activity log | ✅ |
| + | Automated results (JUnit, build servers), unstable tests, Jira | ✅ |
| + | Two-step login, company sign-in, account events | ✅ |
| + | API Docs (OpenAPI), CI, deployment config | ✅ |

## Waiting for input (non-blocking)
1. `BREVO_API_KEY` in Render, for invitation, reset and notification emails.
2. Optional: a free Google or Microsoft client ID for company sign-in.
3. Optional: a Jira address and API token, to try the Jira connection.

## Decisions
- **JavaScript only**, no TypeScript (as requested).
- **Prisma 6** (stable) instead of the very new Prisma 7: fewer setup surprises.
- **embedded-postgres** for local development so nothing needs installing; production uses Neon via `DATABASE_URL`.
- **Login token in an httpOnly cookie**, not localStorage: JavaScript on the page cannot steal it.
- Saved API requests and history **never store credentials** (tokens and secret-looking values are removed).

## Future ideas
- AI answer evaluation dashboard (accuracy, relevance, hallucination ratings)
- Containerised automation worker so the Automation Lab can be on in production
- Code editor with syntax highlighting for scripts

## Known issues / limits
- Not tried with the real services yet: Google and Microsoft sign-in, Jira, and invitation emails. They were tested against stand-ins.
- Schedules need the server to be awake. On Render's free plan a missed schedule runs once, late, after the server wakes.
- `npm audit` reports 4 high issues in `deepmerge-ts` and `effect`, used only by the Prisma CLI's config loader at setup time (not shipped in the running app, and it only reads our own config). Fix arrives with the planned Prisma 8 upgrade; do not run `npm audit fix --force` (forces a breaking upgrade).
- Each page and its charts load when opened; the first download is about 99 KB (compressed).
