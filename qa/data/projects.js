// Project data for the QA data automation (qa/build-data.mjs).
// TestPilot (TPAI) is the real application; the other projects are SAMPLE data based on Mayuri's project summaries,
// so that every TestPilot module can be tried with realistic content. Nothing here is real customer data.

// tc(req, title, type, priority, steps, expected, result, actual)
const tc = (req, title, type, priority, steps, expected, result = null, actual = '') => ({ req, title, type, priority, steps, expected, result, actual });
// bug(tc, title, severity, priority, steps, expected, actual, status)
const bug = (tcIndex, title, severity, priority, steps, expected, actual, status = 'CLOSED') => ({ tc: tcIndex, title, severity, priority, steps, expected, actual, status });
const f = (name, type, variant = 'valid', options = {}) => ({ name, type, variant, options });

export const PROJECTS = [
  // ─────────────────────────────── TestPilot AI (real) ───────────────────────────────
  {
    key: 'TPAI', name: 'TestPilot AI', type: 'Web', environment: 'Production', real: true,
    description: 'TestPilot AI itself: an AI-powered QA platform (React, Node.js/Express, PostgreSQL). Requirements and manual test cases for all 12 modules; executions come from the automated end-to-end run.',
    doc: { name: 'testpilot-overview.md', text: `# TestPilot AI — Product overview

TestPilot AI is a web application for testers and QA teams that covers the whole testing life cycle in one place.

## Modules
1. Dashboard & Projects — live totals, charts, recent activity; projects with members, suites and keys.
2. Requirements — requirements, linked tests, traceability matrix and coverage.
3. Test Cases — create, import, run step by step, report bugs from failures.
4. Test Data Generator — valid and invalid data with reasons, boundary values, saved data sets.
5. Documents — upload PDF, Word, text or Markdown; search; ask questions with sources.
6. API Testing — requests with assertions, environments with secret values, collection runs.
7. Automation Lab — Playwright scripts in an isolated worker (off on the public site).
8. Performance Testing — smoke, load, stress and spike tests with thresholds.
9. Security Testing — header checker, self-assessment, SQL injection and XSS labs.
10. Bug Management — enforced lifecycle New → Assigned → In progress → Fixed → Retest → Verified → Closed.
11. Reports & Analytics — execution, defect, API and coverage reports; Excel, CSV and PDF.
12. AI QA Assistant — test cases, test documents and answers from project data and documents.

## Roles
Admin (only the site owner emails), QA Engineer, Automation Engineer, Viewer (read-only).

## Non-functional
Every page works from 375 px phones to large desktops, in light, dark and system themes. Pages load in under 2.5 s; API p95 under 300 ms locally. Projects never share data.` },
    requirements: [
      ['Users can register, log in, log out and reset a forgotten password', 'Authentication', 'P0'],
      ['Only owner emails are admins; other users cannot manage users', 'User Management', 'P0'],
      ['Projects keep their data separate; non-members cannot see a project', 'Projects', 'P0'],
      ['Dashboard shows live totals, status charts and recent activity', 'Dashboard', 'P1'],
      ['Requirements can be linked to test cases with a traceability matrix', 'Requirements', 'P1'],
      ['Test cases can be created, executed step by step and exported', 'Test Cases', 'P0'],
      ['Bugs follow the enforced lifecycle with comments and notifications', 'Bug Management', 'P0'],
      ['API requests can be sent with assertions, saved and run as a collection', 'API Testing', 'P1'],
      ['Performance tests run against approved targets with thresholds', 'Performance Testing', 'P1'],
      ['Security lab checks headers and demonstrates SQL injection and XSS safely', 'Security Testing', 'P1'],
      ['Test data generator creates valid and invalid data and saves data sets', 'Test Data Generator', 'P2'],
      ['Documents can be uploaded, searched and asked about with sources', 'Documents', 'P2'],
      ['AI assistant generates test cases and documents from project context', 'AI QA Assistant', 'P1'],
      ['Reports show execution, defect, API and coverage data for a period', 'Reports & Analytics', 'P2'],
      ['Every page works on phone, tablet, laptop and desktop in light and dark themes', 'UI', 'P1'],
    ],
    testCases: [
      tc(0, 'Register a new account with valid details', 'POSITIVE', 'P0', ['Open /login', 'Click "New here? Create an account"', 'Enter name, email and a password with letters and numbers', 'Click Register'], 'Account is created and the Dashboard opens.'),
      tc(0, 'Login fails with a wrong password', 'NEGATIVE', 'P0', ['Open /login', 'Enter a registered email and a wrong password', 'Click Log in'], '"Invalid email or password" is shown; no session is created.'),
      tc(0, 'Password eye shows and hides the password', 'UI', 'P2', ['Open /login', 'Type a password', 'Click the eye icon', 'Click it again'], 'The password becomes visible, then hidden again.'),
      tc(0, 'Forgot password answers immediately', 'FUNCTIONAL', 'P1', ['Click "Forgot password?"', 'Enter an email', 'Click Send reset link'], 'The same confirmation message appears at once for any email.'),
      tc(1, 'A normal user cannot open User Management', 'NEGATIVE', 'P0', ['Log in as a QA Engineer', 'Open /users'], 'User Management is not in the menu and the API answers 403.'),
      tc(2, 'A project is invisible to people who are not members', 'NEGATIVE', 'P0', ['Create a project as user A', 'Log in as user B (not a member)', 'Open the project list'], 'The project is not listed and its address answers 404.'),
      tc(3, 'Dashboard totals match the test cases', 'FUNCTIONAL', 'P1', ['Open the Dashboard', 'Compare totals with the Test Cases list'], 'Totals, charts and the pass rate match the data.'),
      tc(4, 'Traceability matrix shows coverage of a linked requirement', 'FUNCTIONAL', 'P1', ['Create a requirement', 'Link a test case', 'Run the test case as Passed', 'Open the Traceability matrix'], 'The requirement shows the test and coverage "Passing".'),
      tc(5, 'Create a test case with steps', 'POSITIVE', 'P0', ['Open Test Cases', 'Click New test case', 'Fill title, steps and expected result', 'Save'], 'The test case gets the next ID and appears in the list.'),
      tc(5, 'Mandatory fields are marked with a red star', 'UI', 'P2', ['Open New test case'], 'Title and Expected result show a red star.'),
      tc(5, 'Execute a test case as Failed and report a bug', 'FUNCTIONAL', 'P0', ['Click Run on a test case', 'Mark a step Failed and enter the actual result', 'Save', 'Click Report bug from this failure'], 'The execution is saved and a bug opens with the details filled in.'),
      tc(6, 'Bug cannot skip lifecycle steps', 'NEGATIVE', 'P1', ['Open a New bug', 'Try to move it straight to Closed'], 'Only the allowed next statuses are offered; the API answers 409.'),
      tc(7, 'Send an API request with a status assertion', 'POSITIVE', 'P1', ['Open API Testing', 'GET {{baseUrl}}/api/health', 'Add assertion status = 200', 'Send'], 'The response is 200 and the assertion passes.'),
      tc(7, 'Run a saved collection with an environment', 'FUNCTIONAL', 'P1', ['Save two requests in a collection', 'Choose the environment', 'Run the collection'], 'Every request runs and the run is stored in history.'),
      tc(8, 'Smoke performance test on the Demo Shop API', 'FUNCTIONAL', 'P1', ['Open Performance Testing', 'Choose Smoke', 'Run'], 'The run finishes with average, p95 and status codes.'),
      tc(9, 'Security header checker grades a site', 'FUNCTIONAL', 'P1', ['Open Security Testing → Header checker', 'Enter the TestPilot URL', 'Check headers'], 'A grade with each header and a fix is shown.'),
      tc(10, 'Generate mixed login data with reasons', 'FUNCTIONAL', 'P2', ['Open Test Data Generator', 'Choose Login credentials, mixed', 'Generate'], 'Invalid rows show the reason; the data set can be saved.'),
      tc(11, 'Upload a Markdown document and search it', 'FUNCTIONAL', 'P2', ['Open Documents', 'Upload a .md file', 'Search for a word in it'], 'The document is ready and matching passages are shown.'),
      tc(12, 'AI assistant answers using project data', 'FUNCTIONAL', 'P1', ['Open AI QA Assistant', 'Turn on Use project data', 'Ask about the open bugs'], 'The answer refers to the real bugs of the project.'),
      tc(12, 'AI generates test cases that can be saved', 'FUNCTIONAL', 'P1', ['Choose Generate test cases', 'Describe a feature', 'Save selected'], 'The chosen test cases appear in Test Cases.'),
      tc(13, 'Reports for the last 30 days export to Excel', 'FUNCTIONAL', 'P2', ['Open Reports', 'Choose 30 days', 'Click Excel'], 'An .xlsx file with all tables downloads.'),
      tc(14, 'Phone layout: menu opens and closes, no sideways scroll', 'UI', 'P1', ['Open the app at 375 px width', 'Open the menu', 'Close it with the arrow'], 'The menu covers part of the screen and closes; no page scrolls sideways.'),
      tc(14, 'Theme Light / Dark / System survives refresh', 'UI', 'P2', ['Choose Dark from the theme menu', 'Refresh the page'], 'The page stays dark; System follows the computer.'),
    ],
    dataSets: [
      ['Login credentials (valid and invalid)', [f('email', 'email', 'mixed'), f('password', 'password', 'mixed')], 25],
      ['New users for registration', [f('fullName', 'fullName'), f('email', 'email'), f('password', 'password')], 20],
    ],
    api: true, performance: true, security: true, automation: true,
    ai: [
      { mode: 'chat', content: 'Using the project data, summarise the test status of this project and the riskiest areas to retest before a release.' },
      { mode: 'testcases', content: 'Generate test cases for the password reset flow: request a link, open it within 1 hour, choose a new password, link used twice, expired link.', save: 3 },
      { mode: 'documents', content: 'According to the product overview, which roles exist and what can a Viewer do?' },
    ],
  },

  // ─────────────────────────────── Conspectus (sample) ───────────────────────────────
  {
    key: 'CONS', name: 'Conspectus — Document Intelligence', type: 'Web', environment: 'QA', startDate: '2026-08-01',
    description: 'SAMPLE DATA. AI-powered document intelligence platform: upload project documents, chat with an AI chatbot (RAG with sources) and generate Structured Project Data (SPD).',
    doc: { name: 'conspectus-requirements.md', text: `# Conspectus — Requirements specification (sample)

## Purpose
Conspectus lets project teams upload documents, ask an AI chatbot questions answered only from those documents with sources, and generate Structured Project Data (SPD).

## Document upload
- Supported: PDF, DOCX, XLSX, TXT up to 200 MB per file; up to 20 files at once.
- Each upload shows progress, then status Processing → Ready or Failed with a reason.
- Duplicate file names in one project get a numbered suffix.

## AI chatbot (RAG)
- Answers must cite the document name and page for every claim.
- When the answer is not in the documents, the bot says so and does not guess.
- Conversations are saved per project and user.

## Structured Project Data (SPD)
- SPD extracts project name, owner, budget, milestones, risks and stakeholders.
- Every SPD field links to its source passage; users can edit a field and the edit is audited.

## Non-functional
- 95 % of chatbot answers within 8 s for a 500-page corpus.
- Uploading a 200 MB PDF completes within 2 minutes on a 50 Mbps line.` },
    requirements: [
      ['Upload PDF, DOCX, XLSX and TXT files up to 200 MB', 'Document Upload', 'P0'],
      ['Show upload progress and Processing / Ready / Failed status', 'Document Upload', 'P1'],
      ['Chatbot answers only from uploaded documents with sources', 'AI Chatbot', 'P0'],
      ['Chatbot says when the answer is not in the documents (no hallucination)', 'AI Chatbot', 'P0'],
      ['Generate Structured Project Data (SPD) with source links', 'SPD', 'P0'],
      ['Edits to SPD fields are audited', 'SPD', 'P2'],
      ['Chatbot answers within 8 s for a 500-page corpus', 'Performance', 'P1'],
    ],
    testCases: [
      tc(0, 'Upload a 5 MB PDF', 'POSITIVE', 'P0', ['Open a project', 'Upload sample-spec.pdf (5 MB)'], 'Status moves to Ready; page count is shown.', 'PASSED'),
      tc(0, 'Upload a 210 MB PDF (over the limit)', 'BOUNDARY', 'P1', ['Upload a 210 MB PDF'], 'Upload is refused with "Files up to 200 MB".', 'PASSED'),
      tc(0, 'Upload an unsupported .exe file', 'NEGATIVE', 'P1', ['Upload installer.exe'], 'File is refused with the list of supported types.', 'PASSED'),
      tc(1, 'Progress bar during a 150 MB upload', 'UI', 'P2', ['Upload a 150 MB PDF', 'Watch the progress bar'], 'Progress increases to 100 % and then shows Processing.', 'PASSED'),
      tc(2, 'Answer cites document and page', 'FUNCTIONAL', 'P0', ['Ask "What is the project budget?"'], 'Answer gives the budget with the document name and page.', 'PASSED'),
      tc(3, 'Question not covered by the documents', 'NEGATIVE', 'P0', ['Ask "Who won the 2024 cricket world cup?"'], 'Bot says the documents do not contain this information.', 'FAILED', 'Bot answered from general knowledge without a source.'),
      tc(3, 'Conflicting values in two documents', 'EDGE', 'P1', ['Upload two specs with different budgets', 'Ask the budget'], 'Bot mentions both values with their sources.', 'BLOCKED', 'Second test document not provided yet.'),
      tc(4, 'Generate SPD from a project charter', 'FUNCTIONAL', 'P0', ['Open SPD', 'Click Generate'], 'Name, owner, budget, milestones, risks and stakeholders are filled with source links.', 'PASSED'),
      tc(5, 'Edit an SPD field', 'FUNCTIONAL', 'P2', ['Change the budget field', 'Save', 'Open the audit log'], 'The edit shows old value, new value, user and time.', 'PASSED'),
      tc(6, 'Response time on a 500-page corpus', 'REGRESSION', 'P1', ['Upload 500 pages', 'Ask 20 questions', 'Measure time'], '95 % of answers within 8 s.', 'FAILED', 'p95 was 11.4 s.'),
    ],
    bugs: [
      bug(5, 'Chatbot answers questions that are not in the documents (hallucination)', 'HIGH', 'P1', 'Ask a general-knowledge question in a project', 'Bot says the documents do not contain it', 'Bot answered from general knowledge without a source', 'IN_PROGRESS'),
      bug(9, 'Chatbot p95 response time 11.4 s on a 500-page corpus (target 8 s)', 'MEDIUM', 'P2', 'Upload 500 pages, ask 20 questions', '95 % under 8 s', 'p95 11.4 s', 'ASSIGNED'),
      bug(3, 'Progress bar jumps from 40 % to 100 % on large uploads', 'LOW', 'P3', 'Upload a 150 MB file', 'Smooth progress', 'Jumps 40 % → 100 %', 'CLOSED'),
    ],
    dataSets: [['Project documents metadata', [f('fileName', 'sentence'), f('pages', 'integer', 'valid', { min: 1, max: 600 }), f('owner', 'fullName'), f('uploadedOn', 'date')], 20]],
    ai: [
      { mode: 'chat', content: 'Using the project data, which Conspectus requirements are at risk and why?' },
      { mode: 'testcases', content: 'Generate RAG chatbot test cases for hallucination, source citation and conflicting documents.', save: 3 },
    ],
  },

  // ─────────────────────────────── Siteline (sample) ───────────────────────────────
  {
    key: 'SITE', name: 'Siteline — Construction Management', type: 'Web & Mobile', environment: 'Staging', startDate: '2025-12-01', endDate: '2026-01-31',
    description: 'SAMPLE DATA. Construction project management platform: projects and users, Siteline Daily reports, worklogs, PlanScan, P6 Excel uploads, RBAC, offline worklogs with sync.',
    doc: { name: 'siteline-functional-spec.md', text: `# Siteline — Functional specification (sample)

## Roles (RBAC)
- Company Admin: manages projects and users.
- Project Manager: manages one or more projects, approves daily reports.
- Foreman: creates daily reports and worklogs for assigned projects.
- Viewer: read-only.

## Siteline Daily
Foremen submit a daily report per project: weather, crew count, work done, delays, photos. Managers approve or return with a comment.

## Worklogs and offline mode
Worklogs (worker, hours, activity) can be created offline on mobile and are synced when the connection returns. Conflicts keep the latest edit and record both versions.

## PlanScan and P6 upload
Primavera P6 schedules are uploaded as Excel (.xlsx). Activities, start and finish dates are imported; invalid rows are reported with row numbers. PlanScan compares planned vs actual progress.` },
    requirements: [
      ['Company Admin can create projects and invite users with roles', 'Project & User Management', 'P0'],
      ['Role-based access: Foremen only see assigned projects', 'RBAC', 'P0'],
      ['Foremen submit Siteline Daily reports; managers approve or return them', 'Siteline Daily', 'P0'],
      ['Worklogs can be created offline and sync when online', 'Worklogs', 'P0'],
      ['Upload P6 schedules from Excel with row-level validation', 'PlanScan', 'P1'],
      ['PlanScan compares planned and actual progress', 'PlanScan', 'P2'],
    ],
    testCases: [
      tc(0, 'Create a project and invite a foreman', 'POSITIVE', 'P0', ['Log in as Company Admin', 'Create project "Tower B"', 'Invite a foreman by email'], 'Project is created; the foreman receives an invite.', 'PASSED'),
      tc(1, 'Foreman cannot open an unassigned project', 'NEGATIVE', 'P0', ['Log in as foreman of Tower B', 'Open the Tower A link'], 'Access denied; Tower A is not listed.', 'PASSED'),
      tc(1, 'Viewer cannot edit a daily report', 'NEGATIVE', 'P1', ['Log in as Viewer', 'Open a daily report'], 'No edit controls; API answers 403.', 'PASSED'),
      tc(2, 'Submit a daily report with photos', 'POSITIVE', 'P0', ['Log in as foreman', 'Fill weather, crew 12, work done', 'Attach 3 photos', 'Submit'], 'Report status is Submitted; manager is notified.', 'PASSED'),
      tc(2, 'Manager returns a report with a comment', 'FUNCTIONAL', 'P1', ['Log in as manager', 'Open the report', 'Return with "Add delay reason"'], 'Report status is Returned with the comment.', 'PASSED'),
      tc(3, 'Create a worklog offline and sync', 'FUNCTIONAL', 'P0', ['Turn on airplane mode', 'Create a worklog (8 h, Formwork)', 'Turn off airplane mode'], 'Worklog syncs once online and appears on the web.', 'FAILED', 'Worklog synced twice: duplicate entry created.'),
      tc(3, 'Offline edit conflict', 'EDGE', 'P1', ['Edit the same worklog offline on two phones', 'Reconnect both'], 'Latest edit wins; both versions are recorded.', 'BLOCKED', 'Second test phone not available.'),
      tc(4, 'Upload a valid P6 Excel file', 'POSITIVE', 'P1', ['Open PlanScan', 'Upload p6-schedule.xlsx (240 activities)'], 'All 240 activities are imported.', 'PASSED'),
      tc(4, 'Upload P6 file with invalid dates', 'NEGATIVE', 'P1', ['Upload a file with a finish date before the start date in row 17'], 'Import report lists row 17 with the reason.', 'PASSED'),
      tc(5, 'Planned vs actual chart', 'FUNCTIONAL', 'P2', ['Open PlanScan for Tower B'], 'Chart shows planned and actual progress per week.', 'PASSED'),
    ],
    bugs: [
      bug(5, 'Offline worklog is synced twice and creates a duplicate', 'HIGH', 'P1', 'Create a worklog offline, reconnect', 'One worklog', 'Two identical worklogs', 'FIXED'),
      bug(7, 'P6 import ignores activities with empty WBS code', 'MEDIUM', 'P2', 'Upload P6 file with empty WBS for 3 rows', 'Rows imported or reported', 'Rows silently skipped', 'CLOSED'),
    ],
    dataSets: [['Crew members', [f('worker', 'fullName'), f('trade', 'oneOf', 'valid', { values: 'Carpenter,Electrician,Plumber,Mason,Welder' }), f('hours', 'integer', 'valid', { min: 1, max: 12 }), f('date', 'date')], 30]],
    ai: [{ mode: 'testcases', content: 'Generate test cases for offline worklog creation and sync conflicts on mobile.', save: 2 }],
  },

  // ─────────────────────────────── Pulse EHR (sample, healthcare) ───────────────────────────────
  {
    key: 'EHR', name: 'Pulse EHR — Electronic Health Records', type: 'Web', environment: 'QA', startDate: '2023-07-01', endDate: '2025-11-30',
    description: 'SAMPLE DATA (fictional patients). Healthcare application for electronic health records: patient registration, appointments, clinical notes, prescriptions, lab results and integration between modules.',
    doc: { name: 'pulse-ehr-requirements.md', text: `# Pulse EHR — Requirements (sample, fictional data)

## Patient registration
Register patients with name, date of birth, gender, phone, email, address and insurance. A Medical Record Number (MRN) is generated. Duplicate detection warns when name and date of birth match an existing patient.

## Appointments
Book, reschedule and cancel appointments by doctor and slot. Double booking of a slot is not allowed. Reminders are sent 24 h before.

## Clinical notes and prescriptions
Doctors write SOAP notes. Prescriptions include drug, dose, frequency and duration; the system warns about known drug allergies.

## Lab results
Lab results arrive from the lab integration (HL7) and are attached to the patient; abnormal values are highlighted.

## Security and privacy
Role-based access (Doctor, Nurse, Front desk, Admin). Every view of a patient record is written to an audit log. Sessions expire after 15 minutes of inactivity.` },
    requirements: [
      ['Register a patient and generate an MRN', 'Patient Registration', 'P0'],
      ['Warn about duplicate patients (same name and date of birth)', 'Patient Registration', 'P1'],
      ['Book, reschedule and cancel appointments without double booking', 'Appointments', 'P0'],
      ['Prescriptions warn about known drug allergies', 'Prescriptions', 'P0'],
      ['Lab results from HL7 are attached and abnormal values highlighted', 'Lab Results', 'P1'],
      ['Every view of a patient record is audited', 'Security & Audit', 'P0'],
      ['Sessions expire after 15 minutes of inactivity', 'Security & Audit', 'P1'],
    ],
    testCases: [
      tc(0, 'Register a patient with all mandatory fields', 'POSITIVE', 'P0', ['Open Registration', 'Enter name, DOB, gender, phone', 'Save'], 'Patient is saved and an MRN is shown.', 'PASSED'),
      tc(0, 'Registration without date of birth', 'NEGATIVE', 'P0', ['Leave Date of birth empty', 'Save'], '"Date of birth is required" is shown.', 'PASSED'),
      tc(0, 'Date of birth in the future', 'BOUNDARY', 'P1', ['Enter tomorrow as date of birth', 'Save'], 'Validation error; patient not saved.', 'PASSED'),
      tc(1, 'Duplicate patient warning', 'FUNCTIONAL', 'P1', ['Register "Asha Patel", 1990-04-12 again'], 'Warning lists the existing patient with MRN.', 'PASSED'),
      tc(2, 'Book an appointment', 'POSITIVE', 'P0', ['Choose Dr. Rao, tomorrow 10:00', 'Book'], 'Appointment is confirmed.', 'PASSED'),
      tc(2, 'Double booking the same slot', 'NEGATIVE', 'P0', ['Book Dr. Rao 10:00 for a second patient'], 'Slot is unavailable; booking refused.', 'FAILED', 'Second booking was accepted.'),
      tc(3, 'Allergy warning on prescription', 'FUNCTIONAL', 'P0', ['Patient allergic to Penicillin', 'Prescribe Amoxicillin'], 'Allergy warning must be acknowledged before saving.', 'PASSED'),
      tc(4, 'Abnormal lab value highlighted', 'FUNCTIONAL', 'P1', ['Receive HL7 result HbA1c 9.2 %'], 'Value is shown in red as High.', 'PASSED'),
      tc(5, 'Audit log on patient view', 'FUNCTIONAL', 'P0', ['Nurse opens a patient record', 'Admin opens the audit log'], 'Entry shows nurse, patient MRN, time and action View.', 'PASSED'),
      tc(6, 'Session expires after 15 minutes', 'FUNCTIONAL', 'P1', ['Log in', 'Stay idle 15 minutes', 'Click anything'], 'User is logged out and must log in again.', 'BLOCKED', 'Waiting for a test build with a 1-minute timeout.'),
    ],
    bugs: [
      bug(5, 'Same appointment slot can be booked twice', 'CRITICAL', 'P0', 'Book Dr. Rao 10:00 twice for different patients', 'Second booking refused', 'Both bookings accepted', 'RETEST'),
      bug(3, 'Duplicate warning ignores names with different letter case', 'MEDIUM', 'P2', 'Register "asha patel" with the same DOB as "Asha Patel"', 'Warning shown', 'No warning', 'CLOSED'),
    ],
    dataSets: [
      ['Fictional patients', [f('mrn', 'sequence', 'valid', { start: 100001 }), f('fullName', 'fullName'), f('dob', 'dob'), f('gender', 'oneOf', 'valid', { values: 'Female,Male,Other' }), f('phone', 'phone'), f('email', 'email'), f('city', 'city')], 40],
      ['Patient registration (valid and invalid)', [f('fullName', 'fullName', 'mixed'), f('dob', 'dob', 'mixed'), f('phone', 'phone', 'mixed'), f('email', 'email', 'mixed')], 25],
    ],
    ai: [
      { mode: 'testcases', content: 'Generate test cases for appointment booking: double booking, reschedule, cancel, reminders 24 hours before.', save: 3 },
      { mode: 'chat', content: 'Using the project data, which open defects are the biggest patient-safety risk and what should be retested first?' },
    ],
  },

  // ─────────────────────────────── TestSherlock (sample, based on the real open-source tool) ───────────────────────────────
  {
    key: 'TSHK', name: 'TestSherlock — Failure Analyzer', type: 'Tool', environment: 'CI', startDate: '2026-11-01', endDate: '2026-11-30',
    description: 'SAMPLE DATA. Open-source Playwright + TypeScript tool that classifies UI/API test failures (application bug, script issue, missing data, environment, flaky) with rules plus Gemini AI, and produces GO/NO-GO reports in CI.',
    doc: { name: 'testsherlock-design.md', text: `# TestSherlock — Design notes (sample)

TestSherlock reads Playwright results and classifies each failure as Application bug, Script issue, Missing test data, Environment failure or Flaky test.

## Evidence
Rules look at the error message, the failed API calls (status and body), the page content and the retry history. Gemini AI explains the decision using only that evidence.

## Report
An HTML report with one card per failure and a GO / NO-GO decision for the build. GitHub Actions publishes it to GitHub Pages.

## Quality goal
Correctly explain all demo failures (16 of 16).` },
    requirements: [
      ['Classify each failure into one of five categories', 'Classification', 'P0'],
      ['Explanations cite evidence (API calls, errors, page content)', 'AI Explanation', 'P0'],
      ['Mark tests that pass on retry as flaky', 'Classification', 'P1'],
      ['Produce a GO/NO-GO HTML report in CI', 'Reporting', 'P1'],
    ],
    testCases: [
      tc(0, 'API 500 during a UI test is an application bug', 'FUNCTIONAL', 'P0', ['Run demo test "checkout"', 'Backend returns 500 on /orders'], 'Classified as Application bug with the 500 call as evidence.', 'PASSED'),
      tc(0, 'Wrong selector is a script issue', 'FUNCTIONAL', 'P0', ['Run demo test with a renamed button'], 'Classified as Script issue.', 'PASSED'),
      tc(0, 'Missing user in the database is missing test data', 'FUNCTIONAL', 'P1', ['Run login test with a deleted user'], 'Classified as Missing test data.', 'PASSED'),
      tc(0, 'DNS failure is an environment failure', 'FUNCTIONAL', 'P1', ['Point BASE_URL to an unknown host'], 'Classified as Environment failure.', 'PASSED'),
      tc(2, 'Test that passes on retry is flaky', 'FUNCTIONAL', 'P1', ['Run a test that fails once then passes'], 'Classified as Flaky test.', 'PASSED'),
      tc(1, 'Explanation does not invent evidence', 'NEGATIVE', 'P0', ['Run analysis with Gemini on a failure with no API calls'], 'Explanation mentions only the error and page content.', 'PASSED'),
      tc(3, 'NO-GO when an application bug exists', 'FUNCTIONAL', 'P1', ['Run the suite with one application bug'], 'Report shows NO-GO with the reason.', 'PASSED'),
    ],
    bugs: [bug(5, 'Explanation mentioned an API call that did not happen', 'MEDIUM', 'P2', 'Analyse a pure UI failure', 'No API evidence cited', 'Cited a /login call from another test', 'CLOSED')],
    dataSets: [['Failure samples', [f('testName', 'sentence'), f('category', 'oneOf', 'valid', { values: 'Application bug,Script issue,Missing test data,Environment failure,Flaky test' }), f('durationMs', 'integer', 'valid', { min: 200, max: 60000 })], 16]],
    ai: [{ mode: 'chat', content: 'Explain how to tell a flaky test from an application bug using retries, API calls and error messages.' }],
  },

  // ─────────────────────────────── High-QA PMI (sample) ───────────────────────────────
  {
    key: 'PMI', name: 'High-QA PMI — Engineering Drawings', type: 'Web', environment: 'QA', startDate: '2026-06-01', endDate: '2026-07-31',
    description: 'SAMPLE DATA. Web engineering application (Kubotek KOSMOS framework) for drawing workflows and Product Manufacturing Information: PMI and balloon creation, editing, grouping, cloning and moving.',
    doc: { name: 'pmi-workflows.md', text: `# High-QA PMI — Workflows (sample)

Users open an engineering drawing and create PMI annotations and balloons that number features for inspection.

## Balloon operations
Create, edit (number, shape, leader), group several balloons, clone a balloon with its PMI, and move balloons with or without the leader anchor.

## Data accuracy
Balloon numbers are unique and sequential per drawing. Cloned balloons get the next free number. Every PMI value keeps its tolerance and unit.

## Regression
Multi-step workflows (create → group → clone → move → save → reopen) must keep positions and numbering.` },
    requirements: [
      ['Create PMI annotations and balloons on a drawing', 'PMI', 'P0'],
      ['Balloon numbers are unique and sequential', 'Balloons', 'P0'],
      ['Group, clone and move balloons', 'Balloons', 'P1'],
      ['Positions and numbers survive save and reopen', 'Regression', 'P1'],
    ],
    testCases: [
      tc(0, 'Create a balloon on a hole feature', 'POSITIVE', 'P0', ['Open drawing D-1042', 'Select a hole', 'Add balloon'], 'Balloon 1 is attached with a leader.', 'PASSED'),
      tc(1, 'Clone a balloon gets the next number', 'FUNCTIONAL', 'P0', ['Create balloons 1–5', 'Clone balloon 3'], 'Clone is numbered 6.', 'FAILED', 'Clone was numbered 3 (duplicate).'),
      tc(2, 'Group three balloons and move the group', 'FUNCTIONAL', 'P1', ['Select balloons 1, 2, 3', 'Group', 'Drag the group'], 'All three move together; leaders stay on features.', 'PASSED'),
      tc(3, 'Save and reopen keeps positions', 'REGRESSION', 'P1', ['Create, group and move balloons', 'Save', 'Reopen'], 'Same positions and numbers.', 'PASSED'),
    ],
    bugs: [bug(1, 'Cloned balloon reuses the original number', 'HIGH', 'P1', 'Clone balloon 3 of 5', 'Clone numbered 6', 'Clone numbered 3', 'VERIFIED')],
    dataSets: [['PMI tolerances', [f('feature', 'oneOf', 'valid', { values: 'Hole,Slot,Chamfer,Fillet,Thread' }), f('nominalMm', 'decimal', 'valid', { min: 1, max: 200 }), f('tolerance', 'decimal', 'valid', { min: 0.01, max: 0.5 })], 20]],
    ai: [],
  },

  // ─────────────────────────────── Fractile (sample) ───────────────────────────────
  {
    key: 'FRAC', name: 'Fractile — AI Workflows', type: 'Web', environment: 'QA', startDate: '2026-03-01', endDate: '2026-05-31',
    description: 'SAMPLE DATA. Software application with project functionality and AI-based workflows; focus on functionality, API reliability and end-to-end workflow stability.',
    doc: { name: 'fractile-test-approach.md', text: `# Fractile — Test approach (sample)

Scope: project creation, AI workflow runs, API reliability and end-to-end stability.
Approach: requirement review, test scenarios, functional, API, regression and end-to-end testing, and verification of fixed defects.
API checks: every endpoint returns the documented status codes; timeouts and retries for AI workflow calls are handled; errors never expose stack traces.` },
    requirements: [
      ['Create projects and start AI workflow runs', 'Workflows', 'P0'],
      ['APIs return documented status codes and safe errors', 'API', 'P0'],
      ['AI workflow calls retry on timeout without duplicates', 'Workflows', 'P1'],
    ],
    testCases: [
      tc(0, 'Start an AI workflow run', 'POSITIVE', 'P0', ['Create project', 'Start workflow "Summarise"'], 'Run reaches Completed with output.', 'PASSED'),
      tc(1, 'Invalid payload returns 400 without stack trace', 'NEGATIVE', 'P0', ['POST /api/workflows with an empty body'], '400 with a validation message only.', 'PASSED'),
      tc(2, 'Timeout retry does not duplicate the run', 'EDGE', 'P1', ['Simulate a 30 s AI timeout'], 'One retry; one run record.', 'PASSED'),
    ],
    bugs: [],
    dataSets: [],
    ai: [],
  },
];
