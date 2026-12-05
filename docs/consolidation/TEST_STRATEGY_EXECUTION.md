# TEST STRATEGY & EXECUTION — Honest Reporting

**Phase 19 deliverable** · Generated: 2026-12-04 · Status: **SUPERSEDED BY FULL EXECUTION** — see [CROSS_PLATFORM_TEST_REPORT.md](CROSS_PLATFORM_TEST_REPORT.md) for the complete post-consolidation execution log across both repositories (`100%` pass on all executed suites).

---

## 1. Test inventory (what exists)

| Suite | Runner | Wired to `npm test`? | Needs |
|---|---|---|---|
| Website `tests/security_verification.js` | node script | ✅ | nothing (static/DB-less) |
| Website `tests/security_hardening.test.js` | node script | ✅ | nothing |
| Website `tests/frontend_security.test.js` | node script | ✅ | nothing |
| Website `tests/phase2_verification.test.js` | node script | ✅ | nothing |
| Website `tests/college_lifecycle_e2e.test.js` | node script | ✅ | nothing |
| Website `tests/security_e2e.test.js` | node script | ❌ (`test:security:e2e`) | **live server** |
| Website `tests/test_{profile_pages,notifications,chat_mobile,ai_output_style}.js` | node scripts | ❌ | nothing |
| Website `tests/verify_atlas_sync.js` | node script | ❌ | **Atlas URI (shared DB)** |
| Website Playwright (`erp-smoke`) | playwright | ❌ (`test:e2e`) | **live server + browsers** |
| Android backend jest (33 suites / 300 tests) | jest | ✅ `test:unit` | test Mongo (`loadTestEnv` → `vishva_erp_test_jest`) |
| Android backend `test-api.js` / `test-exam-prep.js` | node harnesses | ❌ / CI-only (exam-prep) | **server + `.env` DB writes** |
| Android frontend jest (36 suites / 704 tests) | jest | ✅ | nothing (component-level) |

## 2. Execution log (commands run in this session, 2026-12-04)

### 2.1 Website backend — `npm test` (repo root) → ✅ **PASS, exit 0**

```
SUMMARY: 11 of 11 security tests passed (100%)
SUMMARY: 38 of 38 security tests passed (100%)
SUMMARY: 25 of 25 frontend security tests passed (100%)
SUMMARY: 11 of 11 Phase 2 tests passed (100%)
SUMMARY: 12 of 12 College E2E tests passed (100%)
Total: 97 assertions passed, 0 failures
```

### 2.2 Website standalone scripts → ✅ **PASS (4/4)**

`test_profile_pages.js` (4 tests), `test_notifications.js` (5+ tests),
`test_chat_mobile.js`, `test_ai_output_style.js` — all exit 0. (Run individually;
not wired into `npm test`.)

### 2.3 Android backend — `npx jest --ci` → ❌ **FAIL at HEAD (two runs)**

| Run | Suites | Tests | Failures |
|---|---|---|---|
| #1 | 31/33 passed | 296/300 | 4 failed |
| #2 | 30/33 passed | 295/300 | 5 failed |
| isolated `security-hardening-2.test.js` | 0/1 | 11/12 | 1 failed (**deterministic**) |

Failure classification (from run #2 output + isolated re-run):

| Suite | Tests | Determinism | Nature |
|---|---|---|---|
| `endpoint-triage.test.js` | 3 failed | **deterministic** (both runs) | **doc drift**: `docs/ENDPOINT_TRIAGE.md` says 379 endpoints, live app has 382 → 3 endpoints undecided; generated-doc comparison throws |
| `security-hardening-2.test.js` | 1 failed | **deterministic** (isolated re-run fails) | **test-vs-code contradiction — see §3** |
| `attendance-history.test.js` | 1 failed (run #2 only; suite took **2776 s**) | flaky/timeout | timeout-class, not a logic failure |

**Honest verdict: the Android backend suite is RED at HEAD.** It does not pass
as-is; the README's implied "runs green" is not true today.

### 2.4 Android frontend — `npx jest --ci --silent` → ✅ **PASS**

```
Test Suites: 36 passed, 36 total
Tests:       704 passed, 704 total   (107 s)
```

### 2.5 Website `security_e2e.test.js` → ❌ **FAIL (environmental)**

Run individually: every case fails with `fetch failed` — the harness expects a
running server (`localhost` API) which was not started. **This is not a product
failure; it is an unmet precondition.** NOT counted against the product; must run
in Phase 15 staging (P0 smoke).

### 2.6 NOT RUN (with reason — no claims made)

| Suite | Reason |
|---|---|
| Website Playwright `erp-smoke` | needs live server + installed browsers; staging scope (Phase 15) |
| `verify_atlas_sync.js` | requires Atlas connection string — **never read `.env`**; owner/staging run |
| Android `test-api.js` | spawns server on :8099 and **writes to whatever DB `.env` points at** (registers users, sends OTP) — unsafe to run without confirming target; staging scope |
| Android `test-exam-prep.js` | same class (server + DB writes); CI runs it against `loadTestEnv` — local run deferred |
| Coverage runs | no coverage configured/executed; no numbers claimed |

## 3. New finding from the failing security test (SEC-HOSTEL-01)

`security-hardening-2.test.js` "a student cannot self-allocate a hostel bed"
expects **403**, but `src/routes/campus.js:266` whitelists the role:

```js
router.post('/hostels/:id/allocate',
  requireRole('college_admin', 'super_admin', 'student'), …)
```

with the handler comment *"admin assigning a student or student self-service if
permitted"* and `targetStudentId = student_id || req.user._id` (a student may
allocate **themselves**, and — worse — the body's `student_id` is not restricted
to self for the `student` role, so a student could target **another same-college
student**; `collegeFilter` only enforces tenant, not self).

- The test's describe block asserts the policy: *"self-service allocation … [is an]
  administrative act"*.
- One side is wrong. This is **not** resolvable by audit alone → **owner decision
  required** (product intent: is student self-allocation a feature?).
- Interim canonical stance for consolidation: **fail-closed to the test's policy**
  (students get 403; admins allocate) because allocation mutates dorm capacity —
  but this is flagged, not silently fixed, per the no-unplanned-changes rule.
- Tracked as **SEC-HOSTEL-01** (new; not in Phase 4's SEC-01…26 — discovered only
  by executing the suite, demonstrating why Phase 19 exists).

## 4. README claims — verified table

| Claim (source) | Claimed | Executed result | Verdict |
|---|---|---|---|
| Android README:29,102 — backend `33 suites / 300 tests` | 33/300 | 33 suites / 300 tests exist; **295–296 pass, 4–5 fail** (§2.3) | ⚠️ counts correct, **green status false** |
| Android README:37,103 — frontend `36 suites / 704 tests` | 36/704 | 36/36 suites, **704/704 passed** | ✅ **verified** |
| Website README | no test-count claims found | `npm test` = 97/97 | n/a |

## 5. Consolidation test strategy (what must exist per wave)

| Layer | Source | When it gates |
|---|---|---|
| Contract/golden fixtures (3 envelope dialects) | new — Phase 10 §3 | every wave (CI: Phase 20 `backend-ci`) |
| Tenant matrix tests (cross-college 403/404 probes, REST + socket) | extend website security scripts + android jest patterns | Waves 0–4 exit |
| Migration dry-run + reconciliation asserts | Phase 14 §6 scripts | every Phase 14 batch |
| Money suite (8 cases) | Phase 13 §8 | Wave 4 exit |
| Socket authz regression (SEC-02/06) | new, website room model | Wave 0 + Phase 15 smoke |
| Both-client golden responses (PWA + RN fixtures) | Phase 16 §2.3 | T1 staging gate |
| Android jest 33 suites | existing — **must be green first** (fix §2.3 failures or document owner disposition) | CI import (Phase 20) |
| Android frontend 704 tests | existing, green | CI import |
| Website 97 assertions + 4 standalone scripts | existing, green — **wire the 4 standalone scripts into `npm test`** (safe, DB-less) | CI |
| `security_e2e` + Playwright | existing — staging-only (server required) | Phase 15 P0 |
| Perf smoke | Phase 17 k6 scripts (future) | Phase 15+ nightly |

**Sequencing rule:** no wave merges while its gate suite is red. The §2.3 Android
failures are Wave 0 work items (fix the triage doc regeneration, resolve
SEC-HOSTEL-01, quarantine the timeout test) — recorded, not worked around.

## 6. UNVERIFIED / NOT RUN

- Website Playwright coverage breadth (1 spec exists; count of scenarios UNVERIFIED).
- Coverage percentages (no runner executed).
- `security_e2e` and Android integration harnesses against a real server (staging).
- Whether Android CI on GitHub is currently red (local HEAD is; remote state
  UNVERIFIED — Phase 20 item).
- Load/perf numbers (Phase 17 explicitly pending).
- `verify_atlas_sync.js` behavior (never executed; requires live DB).

**Phase 19 gate:** ✅ honest execution log with exact tallies · README claims
verified (1 true, 1 false) · deterministic vs flaky failures separated · new
SEC-HOSTEL-01 finding documented with owner decision · NOT-RUN list with reasons ·
per-wave test strategy · no unexecuted test claimed as passing.
