# QASaathi

An AI-powered QA platform covering the whole testing life cycle: requirements with a traceability matrix, test cases
with step-by-step execution, test runs with release readiness, exploratory sessions, scheduled runs, bug tracking with attachments, a Postman-style API tester with environments and collection
runs, a Playwright automation lab, a k6 / built-in performance lab, a security testing lab, a test data generator,
reports, and an AI assistant that generates test cases and documents and answers questions from uploaded documents with
citations. Built with React, Node.js/Express, PostgreSQL and Prisma.

![Dashboard](docs/screenshots/dashboard.png)

**Full walkthrough, architecture, module status and roadmap: [PROJECT_GUIDE.md](PROJECT_GUIDE.md).**
New to the code? Read **[docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md)**.

## Run it on your computer (Windows, macOS or Linux)

You need **Node.js 22.12 or newer** (`node -v` to check). Nothing else: the project ships a local PostgreSQL.

Open a terminal (on Windows: PowerShell or the VS Code terminal) in this folder.

```bash
npm install            # 1. install everything (first time only, takes a few minutes)
npm run setup:env      # 2. create backend/.env with a random secret (first time only)
npx playwright install chromium   # browser for the Automation Lab (first time only)
npm run db             # 3. start the database - KEEP THIS TERMINAL OPEN
```

Open a **second terminal** in the same folder:

```bash
npm run db:setup       # 4. create the tables and demo data (first time only)
npm run dev            # 5. start backend (port 4000) and frontend (port 5173)
```

Open **http://localhost:5173** and log in with one of the demo accounts (password `Demo@12345`):

| Email | Role | Can do |
|---|---|---|
| admin@testpilot.local | Admin | everything, including User Management |
| qa@testpilot.local | QA Engineer | create and run tests, report bugs |
| viewer@testpilot.local | Viewer | read only |

Next time you only need steps 3 and 5.

## AI assistant setup

The assistant works with any one of these (all have a free option):

| Provider | Get a key | Settings in `backend/.env` |
|---|---|---|
| Groq (recommended, fast) | https://console.groq.com/keys | `AI_PROVIDER="groq"` and `GROQ_API_KEY="..."` |
| Google Gemini | https://aistudio.google.com/apikey | `AI_PROVIDER="gemini"` and `GEMINI_API_KEY="..."` |
| Ollama (runs on your PC, no key) | install from https://ollama.com, then `ollama pull llama3.2` | `AI_PROVIDER="ollama"` |

1. Run `npm run setup:env`. It adds the AI settings to your existing `backend/.env` without changing anything else.
2. Open `backend/.env` in VS Code and fill in the two lines for your provider. Never share or commit this file.
3. Run `npm run ai:check`. It lists the models your key can use and sends one test request.
4. Restart `npm run dev`. The **AI QA Assistant** page shows the provider and model at the top right when it works.

Providers retire models from time to time. If the app says the model is unknown, run `npm run ai:check` and put one of the listed models in `GROQ_MODEL` (or `GEMINI_MODEL`).

Optional: set `AI_FALLBACK_PROVIDER` to a second configured provider; it is used when the first fails.
Free tiers have rate limits; the app tells you when one is reached.

## Optional extras

| Feature | What to do |
|---|---|
| k6 for the Performance Lab | Install k6 (Windows: `winget install k6`). QASaathi uses it automatically; otherwise its built-in engine runs. |
| Semantic document search | `EMBEDDINGS_PROVIDER="gemini"` (uses `GEMINI_API_KEY`) or `"ollama"`. Without it, keyword search (BM25) is used. |
| Password reset and notification emails | Fill in `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`. Without email, reset links appear in the server console and admins can create them in User Management. |
| Company sign-in (Google, Microsoft, or any OpenID Connect provider) | Create a free client ID at the provider, enter the redirect address `<CLIENT_ORIGIN>/api/auth/sso/google/callback` (or `microsoft`, `company`) there, and fill in the settings under "Company sign-in" in `backend/.env`. The button appears after a restart. |
| Results from your build server | Test Runs → Import automated results → From CI, automatically: create an access key and copy the command. Any tool that writes a JUnit report works. |
| Jira | Projects → Manage → Jira: your Jira address, email and API token. Bugs can then become Jira issues. |
| Your own systems in the labs | `AUTOMATION_ALLOWED_HOSTS`, `PERF_ALLOWED_TARGETS`, `SECURITY_ALLOWED_TARGETS` (host:port lists). Only systems you own. |

Deploying: see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). CI: `.github/workflows/ci.yml` runs all tests on every push.

## Updating after new code

Shortest way: stop `npm run dev` (Ctrl+C), keep `npm run db` running, then run **`npm run update`** (installs packages, adds new settings to `backend/.env`, updates the database) and start `npm run dev` again.
In VS Code you can do the same without typing: **Terminal → Run Task… → "QASaathi: 2. Update after new code"**, then **"QASaathi: 3. Start app"**.


```bash
# stop npm run dev first (Ctrl+C), keep npm run db running
npm install                  # new dependencies
npm run setup:env            # adds any new settings to backend/.env
npm run migrate -w backend   # adds new database tables; your data is kept
npm run dev
```

## Tests

```bash
npm test               # 133 backend integration tests (uses a separate testpilot_test database)
npx playwright install chromium   # first time only
npm run test:e2e       # 86 Playwright end-to-end tests (database must be running: npm run db)
```

## Project layout

```
backend/    Express API, Prisma schema, migrations, seed, integration tests
frontend/   React app (Vite + Tailwind CSS)
e2e/        Playwright end-to-end tests
scripts/    local database and .env helpers
docs/       guides, design system and screenshots
```

## Using your own PostgreSQL (for example Neon)

Skip `npm run db`, put your connection string in `DATABASE_URL` in `backend/.env`, then run `npm run db:setup`.

## Common problems

| Problem | Fix |
|---|---|
| `Missing environment variable JWT_SECRET` | Run `npm run setup:env` |
| `Can't reach database server at localhost:5433`, or "Database is not reachable" in the app | The `npm run db` terminal was stopped or closed. Start it again and leave it open |
| `EPERM: operation not permitted, rename ... query_engine-windows.dll.node` during `npm install` | `npm run dev` is still running and Windows has the file locked. Stop it with Ctrl+C, then run `npm install` again |
| Port 5433 already in use | Set `PGPORT=5434` before `npm run db` and change the port in `DATABASE_URL` |
| A page or card says it "could not be shown", or a new page misbehaves right after an update | The page is newer than the server. Check that the terminal is in this project's folder, stop `npm run dev` with Ctrl+C, run `npm run update`, then `npm run dev` |
| `Cannot reach the server` in the browser | The `npm run dev` terminal stopped; restart it |
| Automation Lab says Chromium is not installed | Run `npx playwright install chromium`, then restart `npm run dev` |
| Reset link needed but no email set up | Look in the `npm run dev` window for `[dev] Password reset link`, or ask an admin: User Management → Reset link |
| AI page says "not set up yet" | Follow "AI assistant setup" above, then restart `npm run dev` |
| `lock file "postmaster.pid" already exists` when running `npm run db` | The database was not shut down cleanly (for example the PC restarted). Make sure no other `npm run db` window is open, then delete `.pgdata/postmaster.pid` and run it again |
| API tester says "Blocked: this address is private" | Intended (SSRF protection). Allow a local service by adding it to `API_ALLOWED_PRIVATE_HOSTS` |

## License

Copyright (c) 2026 Mayuri Chatap. All rights reserved. See [LICENSE](LICENSE).
