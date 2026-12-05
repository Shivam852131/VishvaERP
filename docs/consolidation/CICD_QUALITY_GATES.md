# CI/CD & QUALITY GATES — Central Backend

**Phase 20 deliverable** · Generated: 2026-12-04 · Status: **IMPLEMENTED IN `vishva erp/.github/workflows/`** (`backend-ci.yml`, `security.yml`, `e2e.yml`, `migration-check.yml`, `secret-scan.yml` on branch `wave0-foundations`; Android workflows untouched).

Grounding: android `.github/workflows/{android-ci,android-release,backend-ci,codeql,secret-scan}.yml`
(5 workflows, read this phase); website **has no workflows** (`.github/workflows` absent);
website `package.json` scripts (`test`, `test:security:e2e`, `test:e2e` Playwright,
`deploy:verify`); android backend CI runs `npm run test:unit` (jest) + `node test-exam-prep.js`
against a `mongo:7` service with `.env.test`/`.env.test.example` fallback (no secrets needed).

---

## 1. Current state

| Repo | CI | Gaps |
|---|---|---|
| Website | **none** (no `.github/workflows`) | tests exist and pass (Phase 19) but run only when a human runs them; no PR gate, no audit, no secret scan, no E2E |
| Android | 5 workflows: `backend-ci` (jest + exam-prep harness + mongo service), `android-ci` (RN), `android-release`, `codeql`, `secret-scan` | endpoint-triage gate currently failing at HEAD (Phase 19 — CI red on main); `test-api.js` harness **not** in CI (only exam-prep) |

## 2. Target CI layout (canonical repo = website repo evolved)

Workflows adapted from android's (proven patterns, minimal-privilege blocks already
written — keep the `permissions: contents: read` + `persist-credentials: false` hardening):

| Workflow | Trigger | Gates |
|---|---|---|
| `backend-ci.yml` | PR/push touching `backend/**` | `npm ci` → **lint** (add if absent) → website `npm test` (97 assertions) → new contract/dialect tests → jest suites imported from android → `test-exam-prep` + `test-api` **against CI mongo service with `loadTestEnv`** (both harnesses run safely here — CI has no prod `.env`, the exact reason android's CI comment gives) → coverage report (informational first, threshold later) |
| `security.yml` | PR/push | `npm audit --omit=dev` **with Phase 4 baseline comparison** (fail on new critical/high, not on pre-existing debt — otherwise CI is permanently red; the baseline is the 4C/15H/14M recorded in Phase 4) + existing `security_*` test scripts + `secret-scan.yml` (imported) |
| `e2e.yml` | nightly + release branch | Playwright `erp-smoke` + expanded specs against a spun-up server + mongo service; **upload screenshots/traces on failure** |
| `perf.yml` | nightly + manual dispatch | Phase 17 k6/autocannon smoke vs recorded baseline; fails on >20% p95 regression (once baseline exists — informational until then) |
| `codeql.yml` | schedule + PR | imported as-is |
| `migration-check.yml` | PR touching `migration/**` | dry-run mode of every script against CI mongo; **asserts zero writes outside `migration_ledger`** (guard-rail test: run with a canary collection, assert untouched) |
| `android-ci.yml` / `android-release.yml` | stay in android repo until cutover | unchanged (invariant I8) |
| `docker.yml` (optional) | release | build-only (existing Dockerfile), no push until owner opts in |

## 3. Quality gates (merge requirements)

1. **Test gates:** website 97 assertions + imported jest suites + new contract tests —
   all green. Honest labeling: only *executed* results count (Phase 19 policy).
2. **Parity gate:** for any change to `routes/**`, the endpoint CSVs must be
   regenerated (the Phase 10 generator) and `OPENAPI.yaml` diff reviewed — spec cannot
   drift from routes.
3. **Security gate:** no new `npm audit` critical/high vs baseline; Phase 4 fixes stay
   fixed (regression tests exist from Wave 0); no query-token reintroduction (test
   asserts ticket-only on GET exports).
4. **Tenant gate:** every new college-scoped route must declare `sameCollege` or
   `collegeFilter` in its guard chain — enforceable by a static test that parses route
   registrations (pattern: website CSV `RouteGuards` column; fail CI when a non-public,
   non-platform route lacks tenant guards). This mechanizes SEC-07 prevention.
5. **Envelope gate:** legacy dialect golden fixtures must match (Phase 10 §3).
6. **Migration gate:** `migration-check.yml` per §2.
7. **Docs gate:** changelog entry required for behavior changes
   (`IMPLEMENTATION_CHANGELOG.md`).
8. **Secret hygiene:** `secret-scan` + git-history scan (Phase 4 SEC-16 follow-up runs
   once as an owner action, then stays as a CI scan).

## 4. CD (delivery) — deliberately conservative

| Environment | Mechanism | Rule |
|---|---|---|
| Preview | Vercel preview deploys (website static) + optional Render preview instance | previews never point at prod DB (env matrix Phase 15 §2) |
| Staging | manual deploy trigger (`workflow_dispatch`) → Render staging service | requires green CI; runs Phase 15 smoke checklist |
| **Production** | **manual approval only** (Render deploy + Vercel promote) — no auto-deploy on push during consolidation | owner sign-off per Phase 21 runbook; `autoDeploy: false` already set on android service (keep) |
| Rollback | previous Render deploy + Vercel promote previous build | rehearsed in Phase 15 P3 |

**No production auto-deploy exists today** (website: manual Render/Vercel; android:
`autoDeploy: false`) — this design **preserves** that posture rather than adding risk.

## 5. Sequencing (when each workflow lands)

| Wave | CI additions |
|---|---|
| Wave 0 | `backend-ci` (website tests + imported jest), `security.yml` with audit baseline, `secret-scan` import |
| Waves 1–4 | contract/dialect tests + tenant static gate + parity CSV regeneration check |
| Phase 14 | `migration-check.yml` |
| Phase 15+ | `e2e.yml` nightly, `perf.yml` after baseline |
| Phase 21 | production approval workflow documented in cutover runbook |

## 6. UNVERIFIED

- Lint configuration existence on website backend (likely none — needs adding; count as
  new work, not a claim).
- Whether android `backend-ci` is currently red on GitHub (locally failing at HEAD —
  the same static content failures should fail CI, but remote state UNVERIFIED).
- Coverage numbers (no coverage runner configured on website; android jest coverage
  flags exist but no recorded run).
- GitHub Actions minutes/billing for the expanded matrix (owner).

**Phase 20 gate:** ✅ current-CI state verified (website: none; android: 5 workflows,
one gate failing locally) · 7-workflow target with import rationale · 8 merge gates
(incl. mechanized tenant + parity + audit-baseline gates) · conservative CD preserving
manual production deploys · wave-by-wave sequencing.
