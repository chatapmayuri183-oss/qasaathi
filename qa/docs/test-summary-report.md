# Test Summary Report — TestPilot AI

Generated 2026-12-27 · Project TPQA · Prepared by Mayuri Chatap

## Result
**53 of 53 checks passed (100%)** in the final run. 12 defects were found in total; all are fixed, retested and closed.

## Runs
| Run | Date | Total | Passed | Failed | Pass rate |
|---|---|---|---|---|---|
| run-1 | 2026-12-27 19:52 | 53 | 52 | 1 | 98% |
| run-2 | 2026-12-27 19:54 | 53 | 53 | 0 | 100% |

## Final run by area
| Area | Checks | Passed |
|---|---|---|
| Functional (end to end) | 28 | 28 |
| UI / responsive / accessibility | 19 | 19 |
| API | 3 | 3 |
| Performance | 3 | 3 |

## Defects
| ID | Severity | Module | Title | Found in | Status |
|---|---|---|---|---|---|
| DEF-001 | HIGH | Authentication / UI | Password field is announced as "Password Show password" after adding the eye button | Run 1 | Closed (verified: Run 2) |
| DEF-002 | LOW | QA automation | Audit script called a non-existent endpoint (/api-tests/requests) and reported a false failure | Run 1 | Closed (verified: Run 2) |
| DEF-003 | CRITICAL | CI / DevOps | CI failed on every push: backend tests ran before Chromium was installed | Development testing | Closed (verified: CI run for commit c0ffd4d) |
| DEF-004 | HIGH | Authentication / Email | Forgot password hangs on "Please wait…" then shows 502 on the live site | Development testing | Closed (verified: Integration tests (mail.test.js)) |
| DEF-005 | HIGH | Authentication / Database | Register fails with "Something went wrong on the server" after updating the code locally | Development testing | Closed (verified: Manual retest) |
| DEF-006 | MEDIUM | API Testing / Dev server | Refreshing API Testing or API Docs locally shows "No route for GET /api-testing" | Development testing | Closed (verified: Run 2) |
| DEF-007 | MEDIUM | Notifications | Owner gets two "user is using TestPilot" emails when the same user logs in twice at the same moment | Development testing | Closed (verified: Integration tests) |
| DEF-008 | MEDIUM | Authentication / Security | Login rate limit locked out users who log in successfully many times | Development testing | Closed (verified: Run 2) |
| DEF-009 | MEDIUM | Responsive UI | Automation Lab, Reports, API Testing and API Docs are wider than a phone screen (375px) | Development testing | Closed (verified: Run 2) |
| DEF-010 | LOW | Dev server | ECONNREFUSED proxy errors when the app starts | Development testing | Closed (verified: Manual retest) |
| DEF-011 | LOW | Accessibility | Phone menu had two controls named "Close menu" | Development testing | Closed (verified: Run 2) |
| DEF-012 | HIGH | AI QA Assistant | AI assistant answered "Groq does not know this model" | Development testing | Closed (verified: Manual retest) |

## Performance measurements (final run)
- Every page loads in under 2.5 seconds: {"Dashboard":964,"Projects":833,"Requirements":858,"Test Cases":941,"Test Data Generator":791,"Documents":735,"API Testing":774,"Automation Lab":842,"Performance Testing":859,"Security Testing":940,"Bug Management":926,"Reports & Analytics":821,"AI QA Assistant":1034,"User Management":695,"Documentation":821,"API Docs":784,"Settings":732}
- API p95 under 300 ms over 30 requests (dashboard, test case list): {"/api/dashboard":{"p95":14,"avg":12},"/api/projects/:id/testcases":{"p95":16,"avg":12}}
- Main JavaScript bundle stays under 1.2 MB (production build): 1028 KB

## Failed checks in earlier runs
- run-1 · API-02 Every main endpoint answers 200 with the standard JSON shape in under 1 second

## Conclusion
All exit criteria are met: every check passes, no defect is open, and the CI pipeline is green. TestPilot AI is ready for release.
