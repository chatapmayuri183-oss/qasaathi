# QASaathi — Complete Project Guide and Roadmap

> **Owner:** Mayuri Chatap · **Status:** all 12 modules working locally, tested end to end · **Last updated:** 31 Dec 2026
>
> The single place to understand QASaathi: what it is, how it is built, how to log in, where every page is, how
> data flows, what each module does, how it is tested, and what comes next. Updated as the project grows.

---

## Contents

1. [What QASaathi is](#1-what-qasaathi-is)
2. [Where the project lives](#2-where-the-project-lives)
3. [How to run it and log in](#3-how-to-run-it-and-log-in)
4. [Architecture](#4-architecture)
5. [The 12 modules — status](#5-the-12-modules--status)
6. [Navigation map and page-by-page walkthrough](#6-navigation-map-and-page-by-page-walkthrough)
7. [End-to-end demo flow](#7-end-to-end-demo-flow)
8. [What happens behind one click](#8-what-happens-behind-one-click)
9. [Roles and permissions](#9-roles-and-permissions)
10. [Data model](#10-data-model)
11. [REST API](#11-rest-api)
12. [Folder structure](#12-folder-structure)
13. [Security built in](#13-security-built-in)
14. [Testing strategy and results](#14-testing-strategy-and-results)
15. [Configuration reference](#15-configuration-reference)
16. [GitHub, deployment and ownership](#16-github-deployment-and-ownership)
17. [What's next](#17-whats-next)
18. [Questions waiting for Mayuri](#18-questions-waiting-for-mayuri)
19. [How to explain this project in an interview](#19-how-to-explain-this-project-in-an-interview)
20. [Change log](#20-change-log)

---

## 1. What QASaathi is

A web application for software testers and QA teams that covers the Software Testing Life Cycle in one place:

| STLC stage | Where in QASaathi |
|---|---|
| Requirement analysis | Requirements, Documents (upload specs, extract requirements with AI), traceability matrix |
| Test planning | AI assistant writes test plans and strategies; Reports |
| Test design | Test cases (manual, Excel, CSV, or AI-generated) with shared steps, data rows, versions and reviews, suites, Test Data Generator, boundary values |
| Test execution | Test runs per build or release, exploratory sessions, scheduled runs, results from build servers, API Testing, Playwright Automation Lab, Performance Lab, Security Lab |
| Defect management | Bugs with an enforced lifecycle, attachments, notifications |
| Reporting and closure | Release readiness with a go or no-go decision and a page to share, Dashboard, Reports & Analytics (Excel, CSV, PDF), traceability coverage |

It is a real full-stack application (React, Node.js/Express, PostgreSQL), not a mock-up. Everything is stored in the database.

---

## 2. Where the project lives

| Item | Location |
|---|---|
| Source code (local) | `C:\playwright javascript\testpilot-ai` |
| GitHub repository | https://github.com/chatapmayuri183-oss/qasaathi (public; code pushed 26 Dec 2026; called `testpilot-ai` until 1 Jan 2027) |
| Live website | **https://qasaathi.vercel.app** (frontend live on Vercel since 26 Dec 2026). Backend API: https://testpilot-api-wzj2.onrender.com (Render, free plan: sleeps after ~15 min idle, first request can take ~1 min). Database: Neon project `qasaathi` (Singapore) |
| Local app | http://localhost:5173 (app) · http://localhost:4000 (API) · http://localhost:5173/demo/ (Demo Shop) |
| In-app API docs | http://localhost:5173/api-docs |
| Other guides | `README.md` (setup), `DEVELOPMENT_STATUS.md` (short tracker), `docs/HOW_IT_WORKS.md` (code tour), `docs/DEPLOYMENT.md` |

---

## 3. How to run it and log in

### First time
Node.js 22.12 or newer. In Git Bash or PowerShell, in the project folder:

```bash
npm install                    # dependencies
npm run setup:env              # creates backend/.env (or adds new settings to it)
npx playwright install chromium   # browser for the Automation Lab (skip if already installed)
```

### Every time

| Terminal | Command | Notes |
|---|---|---|
| 1 | `npm run db` | Local PostgreSQL. **Keep it open.** |
| 2 | `npm run migrate -w backend` (after updates), `npm run seed -w backend` (first time), then `npm run dev` | API on 4000, app on 5173 |

### After pulling new code
Stop `npm run dev` (Ctrl+C) → `npm install` → `npm run setup:env` → `npm run migrate -w backend` → `npm run dev`.

### Demo accounts (local only, password `Demo@12345`)

| Email | Role | Can do |
|---|---|---|
| `admin@qasaathi.local` | Admin | Everything: user management, reset links, run automation |
| `qa@qasaathi.local` | QA Engineer | Projects, requirements, test cases, bugs, API/performance/security tests, AI |
| `viewer@qasaathi.local` | Viewer | Read-only |

The Demo Shop (practice site for automation and load tests) has its own login: `demo@qasaathi.local` / `Demo@123`.

> The seed script refuses to run in production, so the public site never has these accounts.

### Optional extras
- **AI assistant:** free Groq key → `AI_PROVIDER="groq"`, `GROQ_API_KEY="…"` in `backend/.env` → `npm run ai:check`.
- **Semantic document search:** `EMBEDDINGS_PROVIDER="gemini"` (needs `GEMINI_API_KEY`) or `"ollama"`.
- **k6:** install k6 (for example `winget install k6`) and the Performance Lab uses it automatically.
- **Email:** `SMTP_*` settings for password-reset and notification emails.

---

## 4. Architecture

### 4.1 System architecture

```mermaid
flowchart LR
    U([Tester in a browser])

    subgraph FE["Frontend · React + Vite + Tailwind · :5173"]
        P[30 pages + notification bell]
        AC[api.js · upload · exporters<br/>Word / Excel / CSV / text]
    end

    subgraph BE["Backend · Node.js + Express 5 · :4000"]
        MW[helmet · CSRF header · authenticate<br/>canWrite · projectAccess]
        R[Routes: auth · sso · projects · requirements · testcases · runs<br/>sessions · schedules · imports · jira · bugs<br/>api-tests · ai · documents · reports · test-data<br/>automation · performance · security · notifications]
        SR[safeRequest<br/>SSRF-protected HTTP]
        AI[AI provider layer<br/>Groq · Gemini · Ollama + fallback]
        RAG[RAG: extract → chunk → BM25 / embeddings → cite]
        SB[Security sandbox<br/>sql.js in-memory · CSP-sandboxed pages]
        DEMO[Demo Shop<br/>/demo]
    end

    subgraph W["Worker processes (separate, time-limited, no secrets)"]
        PW[Playwright runner]
        LOAD[k6 or built-in load engine]
    end

    DB[(PostgreSQL 17<br/>Prisma · 47 tables)]
    EXT[(Public APIs / sites)]
    LLM[(LLM provider)]

    U --> P --> AC -->|JSON + login cookie| MW --> R --> DB
    R --> SR --> EXT
    R --> AI --> LLM
    R --> RAG --> DB
    R --> SB
    SCH[Scheduler<br/>checks once a minute] --> R
    R -->|queue| PW -->|approved hosts only| DEMO
    R -->|queue| LOAD -->|approved hosts only| DEMO
```

### 4.2 Layers

| Layer | Technology | Job |
|---|---|---|
| Frontend | React 19, Vite 8, Tailwind CSS 4, Recharts, React Router, react-markdown, lucide icons; docx and write-excel-file loaded on demand | Pages, forms, charts, exports. No security decisions. |
| Backend | Node.js 22, Express 5, zod, bcryptjs, jsonwebtoken, helmet, express-rate-limit | Authentication, authorisation, validation, business rules, integrations |
| Database | PostgreSQL 17 via Prisma 6 | All data, including uploaded files and run artifacts (simple to deploy) |
| Workers | Child processes: Playwright Test, k6 or a Node load engine | Run untrusted or heavy work away from the API process |
| AI | Groq / Gemini / Ollama over HTTP | Chat, test case generation, documents, scripts, requirement extraction |

---

## 5. The 12 modules — status

Legend: ✅ done and tested

| # | Module | Status | What it does |
|---|---|---|---|
| 1 | Dashboard & Project Management | ✅ | Live KPIs, charts, project table, activity feed; projects with keys, members, suites, archive, delete; project switcher; **project roles (Lead, Tester, Developer, Viewer), invitations, My work, first steps guide, sample project, own fields, activity log** |
| 2 | Test Case Management | ✅ | CRUD, duplicate, search/filter/sort/paging, 9 types, suites, step-by-step execution with history, Excel and CSV import, CSV export, auto-link to requirements, "report bug from failure"; **test runs and releases, shared steps, data rows, versions, reviews, bulk changes, exploratory sessions, automated results from JUnit reports or a build server** |
| 3 | API Testing Playground | ✅ | All methods, params, headers, body, Bearer/Basic, 5 assertion types incl. JSON Schema, history, collections, **environments with `{{variables}}` and encrypted secrets, extract variables between requests, collection runner with run history**, SSRF protection |
| 4 | Bug Management | ✅ | Auto IDs, severity/priority, enforced lifecycle, comments, assignee, **attachments (screenshots, logs, PDF; checked by content; paste with Ctrl+V)**, notifications, history, @names, bulk changes, retest after a fix, **Jira issues** |
| 5 | Automation Testing Lab | ✅ | Playwright scripts in an editor, 7 ready examples for the built-in Demo Shop, **separate worker process** (2-minute limit, no secrets, approved hosts only, script guard), live log, per-test results, screenshots, traces, HTML report download, history, **AI writes scripts** |
| 6 | Performance Testing Lab | ✅ | Smoke/Load/Stress/Spike presets, stage editor with VU profile, think time, thresholds (p95, error rate), **k6 when installed or a built-in engine**, live charts, avg/median/p90/p95/p99/max, RPS, throughput, status codes, timeline CSV, JSON report, k6 script download, approved targets only |
| 7 | AI QA Assistant + RAG | ✅ | Conversations; modes: QA chat, generate test cases (review → save), write test documents, **ask your documents (cited answers)**; reads live project data; knows the app; copy buttons; Word/Excel/CSV/text/Markdown downloads; generate for a requirement; use documents as context |
| 8 | Requirements Management | ✅ | CRUD, CSV import, **extract from uploaded documents with AI**, link tests, traceability matrix, coverage %, CSV export |
| 9 | Test Data Generator | ✅ | 30+ field types, valid/invalid/mixed with reasons, India/US/UK formats, presets, repeatable seeds, boundary value analysis, CSV/JSON/Excel, saved data sets |
| 10 | Security Testing Lab | ✅ | **Self-assessment of QASaathi's own API (OWASP categories)**, header checker with grade, SQL-injection and XSS labs (vulnerable vs fixed), rate-limit checker, payload library |
| 11 | Reports & Analytics | ✅ | **Unstable automated tests**; execution, defect, API and coverage reports by period; charts; Excel of all tables; CSV per area; print / save as PDF |
| 12 | User & Settings Management | ✅ | Register/login, 4 roles, profile, password change, **forgot/reset password (email or admin link)**, **notification bell + email preferences**, **owner alerts by email (new sign-ups, returning users) and last-login column**, **two-step login, company sign-in (Google, Microsoft or any OpenID Connect provider), account events**, theme, AI status |
| + | Schedules | ✅ | API collections, automation scripts and new test runs started on chosen days and times, with a notification when something fails |
| + | API documentation | ✅ | OpenAPI 3.1 spec of 216 endpoints, in-app API Docs page with "Try it", Postman import |
| + | CI | ✅ (file ready) | GitHub Actions: integration tests, build, Playwright tests, report artifact |

```mermaid
pie showData
    title Module progress (12 modules)
    "Done and tested" : 12
```

---

## 6. Navigation map and page-by-page walkthrough

### 6.1 Navigation map

```mermaid
flowchart TD
    L[Login · Register · Forgot password] -->|success| D
    RP[Reset password page<br/>from email or admin link] --> L
    subgraph Shell["App shell: sidebar · page search · ❔ documentation · theme · 🔔 notifications · account menu (Settings, Log out)"]
        D[Dashboard]
        PR[Projects]
        RQ[Requirements]
        TC[Test Cases]
        TR[Test Runs]
        ES[Exploratory Sessions]
        SC[Schedules]
        RL[Releases]
        BG[Bug Management]
        AT[API Testing]
        AU[Automation Lab]
        PF[Performance Testing]
        AI[AI QA Assistant]
        DOC[Documents]
        TD[Test Data Generator]
        SEC[Security Testing]
        REP[Reports & Analytics]
        UM[User Management · admin]
        AD[API Docs]
        ST[Settings]
    end
    DOC -->|Extract requirements| RQ
    DOC -->|Ask| AI
    RQ -->|Write tests with AI| AI
    AI -->|Save selected| TC
    TC -->|Start a run| TR
    TR -->|Failed → Report bug| BG
    TR -->|Release| RL
    RQ -->|Link tests| TC
```

### 6.2 Login — `/login`
Log in, register (8+ characters with letters and numbers), or **Forgot password?** (same message for any email, so
nobody can find out who has an account). Reset links work once and for 1 hour; `/reset-password?token=…` sets the new
password and signs out other sessions. With **two-step login** on, the page then asks for the code from the phone app (or a
recovery code). Google, Microsoft or company buttons appear only when the site owner has filled in their settings (section 15).

### 6.3 Dashboard — `/`

The top answers **Is it safe to ship?** for the project you choose, with four checkpoints: requirements covered, tests passed, serious bugs closed, decision made. It follows the release being tested; without one it uses the latest result of every test case, so projects from before test runs get an answer too (`GET /api/dashboard/ship/:projectId`).
Under the answer, every check that is not met is written out: what is needed and what it is now.
**Numbers for …** says which project the numbers belong to. They follow the project chosen at the top; **All my projects** adds
everything together. A release counts only the tests in its own runs, and the page says so when that number is lower.
Six number cards (test cases, passed, failed, blocked, not run, open bugs), one test case status chart, open-bug severity chart, recent activity: all live counts.
**New project** and the quick actions open the form or tab they name (add test case, report a bug, ask the AI, what to
test first). Viewers see only the ones they can use. **My work** lists the tests, bugs and reviews waiting for you, **First steps**
is a guide that can be hidden and shown again. **Your projects** shows every project as a card with its results; **Open** goes
to the project page. Releases being tested show whether they are ready.

### 6.4 Projects — `/projects`
**Open** leads to the project page, `/projects/SHOP`: progress, requirements, test cases, runs, open bugs, releases, documents,
your own AI conversations, API collections, scripts, performance tests, sessions, schedules, test data, members and activity,
each with a link to its module. The current project is always at the top of the side menu.
Create (key becomes the ID prefix: `SHOP-TC-001`, `SHOP-BUG-001`, `SHOP-REQ-001`), edit, archive (read-only), delete;
**Manage** → members (by email, with a project role; people without an account get an invitation link), suites inside
suites, own fields for test cases and bugs, the list of environments, and the Jira connection. **Activity log** (`/activity`): who did what and when, with
filters and CSV, for leads. **Sample project** creates an example to try everything.

### 6.5 Requirements — `/requirements`
Coverage cards (total, covered, uncovered, coverage %, passing %). **Requirements** tab: search/filter, **Link tests**,
The "⋯" menu has **Write tests with AI** (opens the assistant pre-filled; saved cases link back), edit and delete. CSV import.
**Traceability matrix** tab: each requirement, its test cases with latest result, and coverage
(Uncovered, Not run, In progress, Passing, Failing, Blocked). **Export matrix CSV**.
**Test first** tab (risk-based testing): each requirement has a business risk, High, Medium or Low. Score = risk (3, 2, 1) × what is
still open (failing or no test 4, blocked or not run 3, partly tested 2, plus 1 for an open bug and 1 for changed wording).
**Run the high risk tests** starts a run with them. `GET /api/projects/:id/requirements/test-first`.
Typing a requirement ID (e.g. `DEMO-REQ-001`) in a test case links it automatically.

### 6.6 Test Cases — `/test-cases`
Toolbar: Export/Import CSV, New test case. Filters and sort. Row actions: **Run**, Edit, Copy, Delete. The Run dialog
records step results and the actual result, shows linked requirements and history, and offers
**Report bug from this failure**. Select several rows to change them together.
**Shared steps** are written once and used in many test cases. **Data rows** fill `{{user}}` in the steps from a table and run
the test once per row. **History** compares versions and goes back; a **review** can be asked for before a test case is used.

**Test Runs** (`/test-runs`): one round of testing for a build or release. Its results and its copy of the steps never change
later. Choose tests by filter or from the failures of an earlier run, assign them, record with the keys P, F, B and S, and compare
two runs. **Releases** (`/releases`) have readiness rules, a go or no-go decision and a read-only link (`/share/releases/…`).
**Progress day by day** on the release page counts each test once per day, in the same way as the readiness check, and says how
many tests a day are needed to finish by the planned date.
**Import automated results** takes a JUnit report, or a build server sends it to `POST /api/ci/junit` with an access key.
**Exploratory sessions** (`/sessions`): a goal, a clock with pause, and notes that become bugs or test cases.
**Schedules** (`/schedules`): start an API collection, a script or a new test run on chosen days and times. The server checks once
a minute. A free server that is asleep runs a missed schedule once, late, after it wakes.

### 6.7 Bug Management — `/bugs`
Report bugs (with attachments), filter/sort, open a bug to change assignee, **Move to** allowed statuses only,
comment, attach files (button or Ctrl+V for screenshots), archive. Assignees and reporters get notifications. The history shows every change. When the project is connected to Jira, a bug
can become a Jira issue or be linked to one, and shows its Jira status.

### 6.8 API Testing — `/api-testing`
Pick an **Environment** (or none) → method + URL with `{{variables}}` → tabs Query, Headers, Auth, Body, Assertions,
**Extract** → Send. Response: pass/fail, status, time, checks, headers, body, unknown variables, extracted values.
**Environments** dialog: variables, **Secret** values encrypted on the server and never shown again.
**Collections** panel: save requests, **Run** a whole collection (values extracted by one request, such as a login
token, feed the next), "stop at first failure"; run results and **Collection runs** history.

### 6.9 Automation Lab — `/automation`
**Open Demo Shop**, **Add example scripts**, **Write with AI**, **New script**. Pick a script → edit code →
**Save and run** (Admin/Automation Engineer). The run view shows state, live log, each test with errors, screenshots,
trace downloads (open at trace.playwright.dev) and the HTML report (.zip). Unsafe code (for example `process.env`)
is refused with the reason before it runs.

### 6.10 Performance Testing — `/performance`
Test type presets, name, engine (Auto/Built-in/k6), method and URL (default: Demo Shop API), stages with a VU
profile chart, think time, pass thresholds → **Run test**, **Save test**, **Download k6 script**. The run view has
summary cards, threshold verdicts, response-time and requests/errors/VU charts, status codes, Timeline CSV,
Report JSON. Saved tests and recent runs on the right.

### 6.11 AI QA Assistant — `/ai-assistant`
Conversations on the left. Modes: **Ask a QA question**, **Generate test cases**, **Ask your documents**,
**Write a test document**. Options: **Use project data** (live test cases, bugs, requirements, runs), **Use documents**
(adds the most relevant passages). Test case answers have a review table → **Save N selected to Test Cases**.
Document answers show **Sources** with document, page and passage. Under each answer: **Copy**, **Copy test cases**
(pastes as a table into Excel/Word), **Copy document**, **Download** (Word, Excel, CSV in import format, text, Markdown),
code blocks have their own copy button. Shows provider, model and tokens.

### 6.12 Documents — `/documents`
Upload PDF, Word, text or Markdown (drag and drop). Each document shows status, pages and passages (the short parts it is split into). **View** (passages),
and in the "⋯" menu: **Ask about it** (assistant limited to that document), **Find requirements** (AI extraction → review → add to Requirements),
**Download**, **Delete**. **Search inside documents** shows exactly which passages the assistant would use:
useful for testing retrieval quality.

### 6.13 Test Data Generator — `/test-data`
Presets (Signup users, Login credentials, Addresses, Payment test cards, Orders API payload), column builder (type,
valid/invalid/mixed, options), rows, locale, seed → **Generate**. Preview (invalid rows highlighted with reasons),
CSV/Excel/JSON/Copy JSON, **Save data set**. **Boundary value analysis** for numbers or text length. Saved data sets.

### 6.14 Security Testing — `/security`
Tabs: **Self-assessment** (QASaathi probes its own API), **Header checker** (grade A–F with fixes), **SQL injection lab**
(login bypass and UNION data leak, vulnerable vs parameterised), **XSS lab** (vulnerable, escaped, CSP-blocked; runs in
an isolated frame), **Rate limits** (finds where 429 starts), **Payload library**.

### 6.15 Reports & Analytics — `/reports`
Period (7/30/90 days, all time) → KPIs, execution trend, status, by module, most-failing tests, runs by tester, defect
charts, oldest open bugs, defect density, API endpoints, requirement coverage. **Print / Save as PDF**,
**Defect leakage** is the share of real bugs that a customer found first (duplicates and "not a bug" are left out).
**By environment** compares the results of QA, Staging and the others. **Excel (all tables)**, CSV for executions, defects and API. **Unstable automated tests** lists tests that keep
changing between passed and failed (at least 5 automated results). Coverage as CSV is **Export matrix CSV** on Requirements.

### 6.15b Testing Gaps — `/testing-gaps`
Questions the testing itself. **Check my testing** compares and counts, without AI: requirements and customer bugs without a
test, modules with only happy-path tests, test cases that say the same, and tests that are old or were never run. **Ask the AI too**
shows only when AI is set up. A person accepts or rejects every point (`TestingPoint`); nothing is changed automatically.

Three related helpers: changing the wording of a requirement marks its test cases **Check again**; a bug can be **Found by a customer**,
with the reason testing missed it and a suggested test case, counted in Reports; and requirements remember the document they came from.

### 6.16 User Management — `/users` (admin)
See when each user joined, last logged in and how often. Change roles; **Reset link** creates a one-time password link to pass on when email isn't set up.
Switch off two-step login for someone who lost their phone. **Account events**: logins, failed logins, role and password changes.

### 6.17 API Docs — `/api-docs`
All endpoints grouped by area, filter box, **Try it** (calls the API as you), **OpenAPI JSON** download for Postman.

### 6.18 Settings — `/settings`
Opened from the account menu. **Notifications** (choose which events also come by email), profile, change password,
**two-step login** (scan a QR code, keep the recovery codes) and connected company accounts.

### 6.19 Documentation — `/docs`
Opened from the question mark icon in the top bar. A walkthrough of every module with a search box and an "On this page" list; every module name is a link that opens that page. **Rule: every page has one permanent link**, in the sidebar or in the top bar, never both. Top bar on every page: page search (Ctrl+K, lists every page), Documentation, theme (Light / Dark / System), notifications, and the account menu (name, email, role, Settings, Log out). Sidebar: grouped modules with coloured icons; **Collapse** shrinks it to icons on laptops; on phones and tablets ☰ opens it over part of the screen, closed with the ‹ arrow, Escape, a tap outside, or by choosing a page.

### 6.20 Design system — `/design-system`
Live examples of every colour, font and component, in both themes. Not in the sidebar; open it by address. The rules are in docs/DESIGN_SYSTEM.md.

---

## 7. End-to-end demo flow

```mermaid
flowchart LR
    A[Upload spec] --> B[Extract requirements] --> C[AI generates<br/>test cases] --> D[Execute]
    D -->|Fail| E[Bug + screenshot] --> F[Lifecycle → Closed]
    D --> G[API collection run]
    G --> H[Automation run] --> I[Load test] --> J[Security self-check] --> K[Reports + RTM]
```

| # | Page | Action | Shows |
|---|---|---|---|
| 1 | Login | Log in as `qa@qasaathi.local` | Auth |
| 2 | Documents | Upload a requirements document (PDF/Word/MD) | Text extraction, chunking |
| 3 | Documents → Requirements | Extract, review, add | AI + human review |
| 4 | Requirements → ⋯ → Write tests with AI | Generate cases for one requirement, untick, save | AI test design, traceability |
| 5 | Test Runs → New test run | Fail one step with an actual result | Manual execution, release readiness |
| 6 | → Report bug | Attach a screenshot (Ctrl+V) | Defect reporting |
| 7 | Bugs | Assign → … → Closed | Lifecycle, notifications |
| 8 | Test Data | Generate "Login credentials", mixed, seed 42 | Data-driven testing |
| 9 | API Testing | Environment `QA` with `baseUrl`, collection with login → token → protected call, Run | API testing, chaining |
| 10 | Automation Lab | Add examples, run "Login – negative cases", then the failing example | Playwright, reports, traces |
| 11 | Performance | Spike test on the Demo Shop API | Load testing, percentiles |
| 12 | Security | Self-assessment, SQL injection and XSS labs | Security testing |
| 13 | AI Assistant | Ask your documents; "Write a test summary report for this project" → Download Word | RAG, documentation |
| 14 | Reports | Last 30 days → Excel; Requirements → matrix | Reporting, coverage |
| 15 | Log in as viewer | Everything visible, nothing editable | Role-based access |

---

## 8. What happens behind one click

Example: **Mark Failed** on a test case.

```mermaid
sequenceDiagram
    actor T as Tester
    participant UI as React page
    participant EX as Express
    participant MW as Middleware
    participant RT as Route
    participant DB as PostgreSQL
    T->>UI: Click "Mark Failed"
    UI->>EX: POST /api/projects/:id/testcases/:tc/execute (cookie + X-Requested-With)
    EX->>MW: CSRF header → authenticate (401) → canWrite (403) → projectAccess (404)
    MW->>RT: continue
    RT->>RT: zod validation (400) · rules: no pass with failed steps, failure needs actual result
    RT->>DB: transaction: TestExecution + TestCase status · ActivityLog
    RT-->>UI: 201 { success, message, data }
    UI-->>T: toast + "Report bug from this failure"
```

Every feature follows: **page → api() → middleware → validation → rules → Prisma → same JSON shape → page updates**.
Long jobs (automation, load tests) are queued, run in a worker process, and the page polls for progress.

---

## 9. Roles and permissions

Enforced on the server; the UI only hides buttons.

| Action | Admin | QA Engineer | Automation Engineer | Viewer |
|---|:-:|:-:|:-:|:-:|
| See projects | All | Member | Member | Member |
| Create projects; edit, add suites | ✅ | ✅ | ✅ | ❌ |
| Members, project roles, own fields, Jira, activity log | ✅ | Lead | Lead | ❌ |
| Delete a project | ✅ | Creator | Creator | ❌ |
| Requirements, test cases, bugs, attachments | ✅ | ✅ | ✅ | read |
| API testing, environments, collection runs | ✅ | ✅ | ✅ | history |
| AI assistant, documents, test data | ✅ | ✅ | ✅ | read |
| Write automation scripts | ✅ | ✅ | ✅ | read |
| **Run automation scripts** | ✅ | ❌ | ✅ | ❌ |
| Performance tests | ✅ | ✅ | ✅ | read |
| Security lab | ✅ | ✅ | ✅ | ✅ |
| User management, reset links, account events | ✅ | ❌ | ❌ | ❌ |

Inside one project, each member also has a **project role**. The stricter of the two roles counts.

| In the project | Lead | Tester | Developer | Viewer |
|---|:-:|:-:|:-:|:-:|
| Read everything | ✅ | ✅ | ✅ | ✅ |
| Work on bugs | ✅ | ✅ | ✅ | ❌ |
| Requirements, test cases, runs, sessions, schedules | ✅ | ✅ | ❌ | ❌ |
| Members, fields, Jira, deleting for good | ✅ | ❌ | ❌ | ❌ |

The person who created the project is always a Lead. Everyone else archives instead of deleting.

---

## 10. Data model

47 tables, defined in `backend/prisma/schema.prisma`, created by 18 migrations. Simplified:

```mermaid
erDiagram
    User ||--o{ ProjectMember : ""
    Project ||--o{ ProjectMember : ""
    Project ||--o{ Requirement : ""
    Requirement }o--o{ TestCase : "traceability"
    Project ||--o{ TestSuite : ""
    Project ||--o{ TestCase : ""
    TestCase ||--o{ TestExecution : ""
    TestCase ||--o{ CaseVersion : ""
    Project ||--o{ Release : ""
    Release ||--o{ TestRun : ""
    TestRun ||--o{ TestRunItem : ""
    TestRunItem ||--o{ TestExecution : ""
    Project ||--o{ SharedStep : ""
    Project ||--o{ CustomField : ""
    Project ||--o{ ExploreSession : ""
    ExploreSession ||--o{ SessionNote : ""
    Project ||--o{ Schedule : ""
    Project ||--o{ ProjectInvite : ""
    Project ||--o| JiraConnection : ""
    Project ||--o{ Bug : ""
    Bug ||--o{ BugComment : ""
    Bug ||--o{ BugAttachment : ""
    Project ||--o{ ApiRequest : ""
    Project ||--o{ ApiEnvironment : ""
    Project ||--o{ ApiExecution : ""
    Project ||--o{ ApiCollectionRun : ""
    Project ||--o{ ChatSession : ""
    ChatSession ||--o{ ChatMessage : ""
    Project ||--o{ Document : ""
    Document ||--o{ DocumentChunk : ""
    Project ||--o{ TestDataSet : ""
    Project ||--o{ AutomationScript : ""
    AutomationScript ||--o{ AutomationRun : ""
    AutomationRun ||--o{ AutomationArtifact : ""
    Project ||--o{ PerformanceTest : ""
    Project ||--o{ PerformanceRun : ""
    Project ||--o{ ActivityLog : ""
    User ||--o{ Notification : ""
    User ||--o{ PasswordReset : ""
    User ||--o{ Identity : ""
    User ||--o{ AuditEvent : ""
```

---

## 11. REST API

216 endpoints. Open **API Docs** in the app (try any endpoint as yourself) or download
`/api/docs/openapi.json` and import it into Postman. A test checks that every documented endpoint exists.
Conventions: JSON `{ success, message, data }`; writes need `X-Requested-With: qasaathi`; login cookie `tp_token`
(httpOnly). Groups: System, Auth, Users, Notifications, Dashboard, Projects, Requirements, Test cases, Test runs, Exploratory testing, Schedules, Automated results,
Bugs, Jira, Search, API testing, AI assistant, Documents, Reports, Test data, Automation, Performance, Security.

---

## 12. Folder structure

```
testpilot-ai/
├── PROJECT_GUIDE.md · README.md · DEVELOPMENT_STATUS.md · LICENSE
├── package.json                 workspaces + scripts (db, dev, test, test:e2e, ai:check)
├── playwright.config.js         end-to-end test settings
├── render.yaml                  backend deployment blueprint
├── .github/workflows/ci.yml     GitHub Actions
├── scripts/                     local-db.js, setup-env.js
├── backend/
│   ├── prisma/                  schema.prisma, 18 migrations, seed.js
│   ├── public/demo/             Demo Shop (practice site)
│   ├── src/
│   │   ├── app.js · server.js · scheduler.js · config.js · db.js · notify.js · openapi.js · constants.js
│   │   ├── middleware/auth.js
│   │   ├── routes/              28 route modules
│   │   ├── ai/                  providers.js, prompts.js, context.js, parseTestCases.js, check.js
│   │   ├── rag/                 extract.js, chunk.js, search.js, embeddings.js, retrieve.js
│   │   ├── automation/          worker.js, guard.js, examples.js
│   │   ├── performance/         runner.js, engine.js, k6.js, stats.js
│   │   ├── security/            headers.js, selfcheck.js, sandbox.js
│   │   ├── testdata/            generators.js
│   │   └── utils/               http.js, safeRequest.js, assertions.js, secrets.js, files.js, readiness.js, twoFactor.js, audit.js and others
│   └── tests/                   26 integration test files + fake AI server
├── frontend/
│   ├── vercel.json              frontend deployment + API proxy rewrites
│   └── src/
│       ├── App.jsx · main.jsx · index.css
│       ├── styles/              tokens.css, base.css, components.css, fonts.css, markdown.css
│       ├── lib/                 api.js, exporters.js (Word, Excel, CSV, text, clipboard)
│       ├── components/          ui.jsx, BannerArt.jsx
│       └── pages/               27 pages
├── e2e/                         27 test files
└── docs/                        HOW_IT_WORKS.md, DESIGN_SYSTEM.md, DEPLOYMENT.md, screenshots/
```

---

## 13. Security built in

| Risk | Protection |
|---|---|
| SSRF (API tester, header checker) | DNS resolved and checked, private/reserved IPs blocked (IPv4 + IPv6), redirects re-checked, IP pinned, timeouts, size limit |
| Broken access control | Membership checked on every project request; other projects return 404; role checks on the server |
| Privilege escalation | Role never accepted from requests; mass-assignment tested by the self-assessment |
| Token theft / forgery | httpOnly SameSite cookie; HS256 only; forged, tampered and expired tokens rejected (self-tested) |
| CSRF | Custom header required on all writes |
| Stolen password | Optional two-step login (6-digit codes from a phone app, encrypted key, one-time recovery codes stored as hashes) |
| Company sign-in | OpenID Connect with state, nonce and PKCE, signed ID token checked; an existing account is never joined by email alone, its owner connects it in Settings |
| Unnoticed changes | Activity log per project, account events for admins |
| Brute force | Rate limits on login, register, reset, password change, API tester, AI, security checks |
| Secrets | bcrypt passwords; reset tokens stored as SHA-256; API environment secrets AES-256-GCM encrypted; keys only in `.env`; credentials stripped from history |
| Untrusted code (automation) | Separate process, 2-minute limit, environment without secrets, browsing limited to approved hosts, static script guard, role check, kill switch; off on public servers |
| Load abuse | Performance and rate-limit bursts only to the Demo Shop or approved hosts; VU and duration limits |
| Malicious uploads | Type decided from file content; SVG/HTML refused; size limits; served with nosniff and sandboxing CSP |
| Vulnerable demos | SQL demos on a fresh in-memory SQLite per request; XSS page served in a CSP sandbox (opaque origin) |
| Injection | Parameterised queries (Prisma); zod validation everywhere; CSV formula escaping; AI output rendered without raw HTML |
| Information leaks | Generic 500 messages; clear 503 when the database is down; same answer for unknown emails |
| Headers | helmet (CSP, nosniff, frame protection …) |

---

## 14. Testing strategy and results

| Level | Tool | Files | Tests | Result |
|---|---|---|---|---|
| Integration (API + real PostgreSQL) | node:test + supertest | `backend/tests/*.test.js` (27) | 135 | ✅ all pass |
| End-to-end (real browser) | Playwright, Chromium | `e2e/*.spec.js` (28) | 87 | ✅ all pass |
| Real tools inside tests | Playwright worker runs, k6 v2.4 runs, PDF/Word parsing, Excel/Word files opened and checked | | | ✅ |
| CI | GitHub Actions | `.github/workflows/ci.yml` | all of the above | ready |

Techniques worth mentioning: a fake AI server (Groq and Gemini formats) so AI features are tested without keys;
Playwright `page.route` network mocking; boundary value tests; concurrency test for unique IDs; security tests that
attack the app (SSRF, token forgery, IDOR, CSRF, SQL injection); a test that every documented API endpoint exists.

Bugs found by these tests and fixed: generic messages hiding provider errors; chat question/answer order; document
chunks labelled with the wrong section; API docs page not loading; demo viewer missing from the demo project.

Planned: use QASaathi on itself (QASaathi's own test cases, bugs and runs inside QASaathi).

---

## 15. Configuration reference

All in `backend/.env` (template: `backend/.env.example`; `npm run setup:env` adds new keys).

| Area | Variables |
|---|---|
| Core | `DATABASE_URL`, `JWT_SECRET`, `PORT`, `CLIENT_ORIGIN`, `SEED_PASSWORD` |
| API tester | `API_ALLOWED_PRIVATE_HOSTS` (local only) |
| AI | `AI_PROVIDER`, `AI_FALLBACK_PROVIDER`, `GROQ_API_KEY`, `GROQ_MODEL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `OLLAMA_URL`, `OLLAMA_MODEL` |
| Documents | `EMBEDDINGS_PROVIDER`, `GEMINI_EMBEDDING_MODEL`, `OLLAMA_EMBEDDING_MODEL` |
| Automation | `AUTOMATION_ENABLED`, `AUTOMATION_ALLOWED_HOSTS` |
| Performance | `PERF_ALLOWED_TARGETS`, `PERF_MAX_VUS`, `PERF_MAX_DURATION_SEC`, `K6_PATH` |
| Security lab | `SECURITY_ALLOWED_TARGETS` |
| Email | `BREVO_API_KEY` (recommended on Render: HTTPS) or `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`; `SMTP_FROM` is the sender for both |
| Company sign-in (optional) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`; `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT` (one company's tenant ID); `OIDC_NAME`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`; `SSO_ALLOWED_DOMAINS`. Redirect address to enter at the provider: `<CLIENT_ORIGIN>/api/auth/sso/google/callback` (or `microsoft`, `company`) |
| Owner alerts | `OWNER_EMAILS` — these emails become admins when they sign up and get an email for every new sign-up and when another user logs in (once a day per user). Production: chatapmayuri183@gmail.com, mayurichatap04@gmail.com |

---

## 16. GitHub, deployment and ownership

- **GitHub:** public repository `qasaathi`; `.gitignore` excludes `.env`, `.pgdata`, `node_modules`, run folders and
  reports, so no secrets or local data are uploaded. CI runs on every push.
- **Deployment:** step-by-step in `docs/DEPLOYMENT.md` (Neon → Render via `render.yaml` → Vercel via
  `frontend/vercel.json`, which proxies `/api` so the login cookie works). On the public site: no demo accounts,
  `AUTOMATION_ENABLED=false`, no private hosts.
- **Ownership:** `LICENSE` — Copyright (c) 2026 Mayuri Chatap, all rights reserved. Viewing on GitHub is allowed;
  copying, modifying, redistributing or deploying needs written permission. Commit history records authorship.
  (Not legal advice.)

---

## 17. What's next

1. **Ship:** create the GitHub repository, push, watch CI go green, deploy (needs Mayuri's accounts — section 18).
2. **Use QASaathi on itself:** a "QASaathi" project with its own requirements, test cases and bugs.
3. **Polish ideas:** AI answer evaluation dashboard (rate accuracy, relevance, hallucination); a code editor with highlighting for scripts; containerised automation worker
   so the Automation Lab can be on in production; Swagger-style schemas for request/response bodies.

---

## 18. Questions waiting for Mayuri

| # | Question | Why it matters | Blocking? |
|---|---|---|---|
| 1 | Your GitHub username, and should I prepare the first commit and push commands? | Publishing the public repository | Only publishing |
| 2 | Render + Neon + Vercel accounts (free) — do you have them, or should we pick other hosts? | Deployment | Only deployment |
| 3 | On the public site, keep the Automation Lab off (recommended) or pay for a container host to enable it? | Running user code safely | No — off by default |
| 4 | Email for password resets: Gmail app password, a service like Resend/Brevo, or no email (admin links)? | Forgot-password emails | No — admin links work |
| 5 | Optional: install k6 on your PC (`winget install k6`) to use k6 instead of the built-in engine | Performance Lab engine | No |
| 6 | Optional: a free Gemini key for semantic document search and as AI fallback | Better RAG retrieval | No |

---

## 19. How to explain this project in an interview

> "QASaathi is a QA platform I designed, built and tested end to end. React frontend, Express REST API, PostgreSQL
> through Prisma. It covers the whole testing life cycle: requirements with a traceability matrix, test cases with
> step-by-step execution, a bug lifecycle the server enforces, a Postman-style API tester with environments,
> encrypted secrets and collection runs, a Playwright automation lab that runs scripts in an isolated worker, a
> performance lab on k6 or a built-in engine, a security lab with SQL-injection and XSS sandboxes plus a
> self-assessment of the app's own API, and reports. The AI assistant generates test cases straight into the
> repository, writes test documents, answers questions from uploaded documents with citations (RAG with BM25 or
> hybrid search), and writes Playwright scripts. It has 135 integration tests against a real database and 87
> Playwright end-to-end tests in CI, and the security choices — SSRF protection, role checks on the server, encrypted
> secrets, sandboxing — are tested by attacking the app itself."

Be ready for: why a backend proxy for API tests (CORS + SSRF) · how user scripts are isolated and why it stays off in
production · how RAG avoids hallucinations (retrieval threshold, citations, "not in the documents") · how coverage is
computed · how you tested AI without a key (fake provider) · p95 vs average · why IDs are unique under concurrency.

---

## 20. Change log

| Date | Change |
|---|---|
| 26 Dec 2026 | MVP: auth and roles, projects, test cases, bug lifecycle, API tester, dashboard, users, settings. |
| 26 Dec 2026 | AI assistant: conversations, generate-and-save test cases, test documents, Groq/Gemini/Ollama, `ai:check`; default model updated after Groq retired llama-3.3-70b. |
| 26 Dec 2026 | AI answers: copy buttons, Word/Excel/CSV/text/Markdown downloads, project-aware answers, app knowledge. |
| 26 Dec 2026 | Requirements + traceability matrix; Reports & Analytics; Test Data Generator. |
| 26 Dec 2026 | API environments, encrypted secrets, extract variables, collection runner; bug attachments. |
| 26 Dec 2026 | Documents + RAG (cited answers, requirement extraction, documents as context, optional embeddings). |
| 26 Dec 2026 | Security Testing Lab; Playwright Automation Lab with Demo Shop and worker; Performance Lab (k6 + built-in). |
| 26 Dec 2026 | Password reset, notifications, API Docs (OpenAPI 3.1), CI workflow, deployment files. 61 integration + 22 e2e tests passing. |
| 26 Dec 2026 | Owner alerts (OWNER_EMAILS), login tracking in User Management; public GitHub repository created. 62 integration tests. |
| 26 Dec 2026 | Code pushed to GitHub; frontend deployed to Vercel: https://testpilot-ai-seven.vercel.app |
| 26 Dec 2026 | UI redesign: separate Light and Dark themes plus System (saved, no flash), Geist fonts, status and module colours, grouped sidebar with icons that collapses on laptops and slides in on phones/tablets with a close arrow, user menu, in-app Documentation page (/docs) with links to every module, new login page, theme-aware charts. Every page checked at 375/768/1024/1366/1440/1920 px. Login rate limit now counts only failed attempts; owner alert race fixed. 63 integration + 26 e2e tests. |
| 27 Dec 2026 | Project separation made visible: a Project bar on every project page, a Project choice when creating a test case and when saving test data, isolation tests (IDs, lists, suites, requirement links, data sets, non-members). Softer lavender light theme, page search (Ctrl+K), VS Code tasks, `npm run update`, dev startup waits for the backend. 67 integration + 27 e2e tests. |
| 28 Dec 2026 | Email through Brevo's HTTPS API (`BREVO_API_KEY`) because Render's free plan blocks SMTP ports; forgot-password and notifications never wait for email; CI installs Chromium before backend tests (first green CI run). 70 integration + 27 e2e tests. |
| 29 Dec 2026 | Flightpath design system: one set of colours, type and components for every page, light and dark, with a guide (docs/DESIGN_SYSTEM.md) and a live page (/design-system). New login page and dashboard banner with a pass rate ring. Fixed: dashboard too wide at 1024 px, pale text, missing eye button on secret environment variables. 70 integration + 35 e2e tests. |
| 29 Dec 2026 | New logo, a pilot's helmet with a passed test in the visor: login page, sidebar, phone top bar, loading screen, browser tab and phone home screen icons. One shared component (`Logo.jsx`) replaces two copies of the old tick. 36 e2e tests. |
| 29 Dec 2026 | Login page simplified: one gradient over the whole page instead of two panels, no illustration, larger headline, shorter form titles. Password reset uses the same background. |
| 29 Dec 2026 | Duplicates removed: one link each for Documentation and Settings, one theme switch, one AI status, one test status chart, one coverage CSV, no breadcrumb. Dashboard quick actions open the form they name. Fixed: page search and notifications were cut off on phones; the AI assistant said the Automation, Performance and Security labs were not built. 43 e2e tests, including one that fails if a page gets a second menu link. |
| 31 Dec 2026 | Design review points built: calmer tables with a "⋯" menu, one Filters button and cards on phones, red only for problems, navy and mint as signature colours, a quieter sidebar, plain words instead of developer terms, three text sizes, and a login form that works while the free server is starting. Pages now load when they are opened, so the first download fell from 303 KB to about 99 KB. 70 integration and 49 e2e tests passing. |
| 31 Dec 2026 | Renamed from TestPilot AI to **Plimsure** (Plimsoll line + sure: the mark that shows if a ship is safe to sail). New ring-and-waterline logo in the app, browser tab and phone icons, new login headline, dashboard picture, email, AI assistant and export wording. The design system is now called Waterline. Addresses, repository, database names, the `X-Requested-With: qasaathi` header and the demo logins keep the old name. |
| 31 Dec 2026 | All 24 points of the QA review built. Testing: test runs and releases with readiness rules, a decision and a page to share; step results with screenshots; exploratory sessions; shared steps, data rows, versions and reviews; bulk changes; archive instead of delete. Teamwork: project roles, invitations, My work, @names, bug history, own fields, Jira issues, activity log. Automation: results from JUnit reports and build servers, schedules, unstable tests. Safety: two-step login, company sign-in, account events. Report totals now come from the database: a report over 10,000 test cases and 30,000 results took under 0.2 seconds on a test computer. Only additions to the database; existing data stays. 118 integration and 72 e2e tests passing. |
| 31 Dec 2026 | Projects really open: a grid of all projects on the dashboard, and a project page with everything that belongs to the project. The current project is always in the side menu; Releases, Exploratory Sessions and Schedules have their own menu entries. Fixed: Open only marked the project as chosen. A broken card or page now shows a message instead of an empty window. |
| 31 Dec 2026 | Every point of both reviews checked again in the running app. The dashboard banner now answers "Is it safe to ship?" with real results, also for a project without a release. The first visit to Test Runs shows the four ways to test. Fixed: the test case count beside Suites stayed old after adding one, the module table in Reports was cut off, and advice after saving looked like an error. |
| 31 Dec 2026 | The ideas after the 24 points built too: Testing Gaps, Check again after a requirement changes, bugs found by customers, what was not tested and known risks on the release page, and links between documents and requirements. |
| 1 Jan 2027 | Risk and progress: business risk on requirements with a Test first list, progress of a release day by day, defect leakage, results by environment, a list of environments for each project, and a Specialised testing group in the side menu. The dashboard now says which project its numbers belong to and what exactly keeps a release back. Fixed: the numbers below the banner were for all projects while the banner was for one, so they seemed to disagree. Left out on purpose: booking and server tracking of environments. |
| 1 Jan 2027 | Renamed from Plimsure to **QASaathi** (saathi is Hindi for companion), a name that Indian users understand at once. New Lifecycle Ring logo in the app, browser tab and phone icons, new login headline "Plan. Test. Track. Release." and dashboard banner. The ship and waterline pictures are gone. Addresses, repository and demo logins followed the same day, see below. |
| 1 Jan 2027 | One sea green (#18A581) for the S and the tick of the logo, in every icon size and both themes. It is the deeper shade of the green on the login page. Page icons and the line beside the open page use it too, so the logo matches the whole app. |
| 1 Jan 2027 | The new name everywhere: website https://qasaathi.vercel.app, backend service `qasaathi-api`, GitHub repository `qasaathi`, demo logins `...@qasaathi.local` (same accounts and passwords) and the request header `X-Requested-With: qasaathi` (the old value still works). Kept on purpose: the local database name, and the word inside the key for saved secrets, because changing it would make saved secrets unreadable. |
