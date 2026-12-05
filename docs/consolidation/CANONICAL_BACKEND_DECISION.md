# CANONICAL BACKEND DECISION — Vishva ERP

**Phase 6 deliverable** · Generated: 2026-12-04 · Status: DECISION RECORDED (no code moved yet)

---

## 1. Decision

> **The Website backend (`vishva erp/backend` — Express + Mongoose) is selected as the
> canonical base for the central backend.** The Android backend
> (`vishva erp app/backend/src` — Express + native driver) is **retained unchanged** as a
> compatibility service until feature import, staging pilot, and cutover gates pass.
> No third backend repository will be created. No code is deleted in this phase.

Both candidates scored **near-evenly (98 vs 96)** — this was not a blowout. The decision
rests on asymmetric *risk*: which direction of consolidation loses less functionality and
rebuilds less proven behavior for a **live** product.

---

## 2. Scorecard (1–10, evidence-based; equal weights)

| # | Criterion | Website | Android | Evidence |
|---|---|---:|---:|---|
| 1 | **Feature completeness** | **9** | 7 | 525 endpoint registrations / 68 models / 91 screens vs 382 / 94 / 111. Website fully owns: QR attendance, fee installments/discounts/late-fees, alumni, HR-leave, visitors gate-pass, campus IoT, energy, intelligence, events, complaints+feedback, TOTP, subscription plans, super-admin DB browser (Phase 3 §6). Android owns: academic hierarchy, attendance sessions, exam-prep, canteen, localshare, gatepass, skills, admission, schedules. |
| 2 | Security quality | 6 | **8** | Phase 4: Website 3×P0 + 4×P1; Android 1×P0 + 1×P1. Android has fail-closed CORS boot guard, clamped trust-proxy, pino redaction, zod on auth. Website: encryption key fallback (SEC-03), notification userId (SEC-01), query tokens (SEC-05), weak CSP. |
| 3 | Tenant isolation | 7 | **9** | Website `sameCollege` middleware is **fail-closed** (rbac.js:51-56 → 403 on null collegeId ✅) but **4 routers don't use it** (~34 registrations; SEC-07). Android applies `collegeFilter` fail-closed across the router chain (Phase 2). Website gap = mechanical + testable; Android gap = socket rooms (SEC-02). |
| 4 | **Authentication maturity** | **9** | 6 | Website: access+refresh (separate secrets enforced), password reset (hashed tokens), email+phone OTP, **TOTP 2FA**, trusted devices, login lockout, strong password policy. Android: **no password-reset flow at all**, no refresh (401→logout), in-memory OTP. |
| 5 | **Database model coverage** | **8** | 6 | 68 Mongoose models with validation, enums, refs, declared indexes (e.g., Attendance unique index, Fee 5 indexes) vs 94 ad-hoc native shapes (ISO-string timestamps, few declared indexes, `fees` field-name divergence). For a *shared Atlas standardization*, validated schemas are the stronger asset. |
| 6 | Payment correctness | 7 | **9** | Both have per-college `payment_configs` (website PaymentConfig.js ✅ with encryption). Android: AES-256-GCM under `MASTER_ENCRYPTION_KEY` (fail-closed), per-college webhook HMAC fail-closed + constant-time, `claimPayment` idempotency, webhook before auth. Website: encryption **key-derivation fallback P0** (SEC-03), platform-key webhook, sandbox fallback logic. |
| 7 | API quality | 6 | **7** | Website: dual legacy/`v1` mounts, 3 frontend API implementations, express-validator, no pagination helper. Android: zod (auth), `sendPaginated`, single clean chain (app.js:195-233), express-async-errors — but raw-document envelopes. |
| 8 | **Automated tests** | 5 | **9** | Android: 33 backend Jest suites (300 tests) + 36 frontend suites + supertest + 5 GitHub Actions workflows (android-ci, backend-ci, codeql, **secret-scan**). Website: security script tests + 1 Playwright spec, **5 test files unwired**, `security_e2e` excluded from `npm test`. |
| 9 | Realtime reliability | **8** | 5 | Website: Socket.IO token auth + **room-join authorized per user/college/role** (Phase 1 strength). Android: auth ✅ but `origin:'*'`, `live:subscribe` unscoped, localshare **fail-open** join (SEC-02 P0). |
| 10 | Documentation | **8** | 7 | Website: 30 docs incl. architecture/RBAC/payment-flow/security reports (some contradict code — D-08). Android: audit trail, screen/endpoint inventories, runbooks — accurate but narrower. |
| 11 | Deployment simplicity | 5 | **8** | Website: **two conflicting `vercel.json`** (D-06), Vercel serverless (30 s/1 GB, **no WebSocket**) + Render + PM2 (job duplication D-14) + Docker + nginx. Android: single long-running Render service + clean CI. |
| 12 | **Migration risk** | **7** | 6 | Website-canonical: import ≈190 Android-only endpoints into existing Express/Mongoose base, keep 68 models as-is. Android-canonical: import ≈270 Website-only endpoints **plus** rebuild password-reset/refresh/TOTP flows **plus** re-express 68 models as validated schemas. |
| 13 | Frontend compatibility | 7 | 7 | Symmetric: each backend is native to its own frontend (91 vs 111 screens); one side needs an adapter either way (Phase 3 §9). |
| 14 | Maintainability | 6 | **8** | Website: 3 parallel frontend API clients, legacy/v1 duplication, controller sprawl. Android: factory routers, structured middleware chain, logging with redaction, postinstall patches (documented). |
| **Total** | | **98** | **96** | |

---

## 3. Why the Website backend is the safer canonical base

1. **Feature preservation is the top acceptance criterion** ("all existing modules accounted for; no missing business functionality"). The Website backend is the **superset**: consolidating *toward* it requires importing ~190 endpoints; consolidating *away* from it requires importing ~270 endpoints across 20+ modules — a ~40% larger regression surface on a live product.
2. **The database standardization asset is Mongoose**: 68 models with validation, enums, refs and declared indexes are the most complete schema documentation either repo has. Android's shapes are ad-hoc (ISO strings instead of Dates, undeclared uniqueness — e.g., no index behind `attendance_roll_entries` upserts). Keeping the native-driver layer would mean *rebuilding* validation for every Website domain.
3. **Authentication is a strict superset.** Android has **no password-reset endpoint** and no refresh flow; Website has reset, refresh (separate secrets enforced in prod), TOTP, phone OTP, lockout, trusted devices. Choosing Android would force rebuilding proven auth flows — the riskiest possible area to rewrite.
4. **Tenant isolation on the Website side is a coverage problem, not a design problem.** `sameCollege` is already fail-closed with role aliases (rbac.js:38-71); the fix is adding it to 4 routers (ai, notifications, notificationPreferences, upload) + tests — small, verifiable, and covered by SEC-01/07 fixes. Android's tenant design is excellent but its *socket* layer is fail-open (SEC-02) and would need rework anyway.
5. **The cross-platform sync bridge already lives in the Website repo** (`services/crossPlatformSync.js` + hooks in Course/Subject/Timetable/Notice/logistics) — this repo already owns knowledge of *both* data shapes and is where recent integration commits landed (`feat(sync)`, `feat(auth) cross-platform`, `feat(atlas) seeding`).
6. **Realtime authorization is already correct on the Website side** (per user/college/role room checks) — the central Socket.IO inherits it; Android's socket layer must be fixed regardless of who is canonical.
7. **Deployment topology fits:** the canonical central backend must be a long-running service (Socket.IO + node-cron + webhooks). Website already runs that way on Render (`render.yaml`: `node backend/server.js`, `/api/health`). The Vercel serverless wrapper becomes frontend-only at cutover (Phase 16/21; owner approval required — no Vercel changes made now).

## 4. What is imported FROM the Android backend (explicit list)

**Security & platform (code patterns):**
- `collegeFilter` fail-closed application pattern everywhere (extend Website coverage beyond `sameCollege` usage).
- `claimPayment` idempotency + per-college fail-closed webhook HMAC with `timingSafeEqual` (merge with Website's `razorpayService` timing-safe verify).
- `MASTER_ENCRYPTION_KEY` fail-closed encryption (replaces Website `deriveKey` fallback — SEC-03 fix).
- Production boot guards: `CORS_ORIGINS` refusal, `TRUST_PROXY_HOPS` clamping, `assertProductionCorsConfigured`.
- `sendPaginated` pagination helper; zod request validation (adopt for new/changed routes); pino structured logging with redaction (optional adoption).
- Socket fixes: `origin` allowlist, fail-closed room joins, participant verification (SEC-02/06).
- CI: `backend-ci.yml`, `codeql.yml`, `secret-scan.yml` workflows adapted to the canonical repo.

**Features (endpoint/module import, ~190 endpoints):**
Academic hierarchy CRUD (`academic-structure` sessions/programs/branches/sections/enrollments + promote) · attendance **session** model (sessions/roll-entries/records/audit-log, batch-upload, certificate, course-report, leave-requests) · exam-prep product (31) · skills/certifications (14) · canteen wallet (6) · localshare (14) · student gatepass (5) · admission (4) · announcements (2) · schedules (4) · analytics trio + role dashboards (11) · college-payments + admin payment-config platform views (9) · Google Meet/Sheets integration (6) · WhatsApp broadcast (twilio 4) · face blink-report anti-spoof · results/me + transcript · mentorship goals/connections · android `notifications` read-state contract.

## 5. What remains temporarily in the Android backend

- The Android backend keeps running **unchanged** (no edits) until: feature import completes, cross-platform tests pass (Phase 19), staging pilot passes (Phase 15), and owner approves cutover (Phase 21).
- Its production service, env vars, and Render config are **untouched** (Phase 3.2 rule).
- Retirement conditions are defined in `PRODUCTION_CUTOVER_RUNBOOK.md`.

## 6. Compatibility adapters required (summary — detail in Phase 3 §9 / Phase 10)

1. Canonical envelope `{success,data,meta.requestId}` ⇄ legacy website `{success,…}` and legacy Android raw/`{ok,…}` responses (per-route, documented, tested).
2. Legacy mount aliases (`/api/v1/*` already exists on Website; add Android spellings `/academic`, `/hostels`, `/placement`, `/chat`, `/exam-prep`, `/admin/*` as adapters).
3. Role canonicalization: both repos already ship `ROLE_ALIASES` (opposite canonical directions — Website canonical `collegeAdmin`, Android canonical `college_admin`); central backend picks **one** canonical (snake_case, Android style, since guards were the exploit-prone path) while accepting both in JWTs.
4. Attendance façade: mark-based + session-based endpoints over the unified schema.
5. Payment façade: `create-order/verify` (web) and `pay/verify` (android) over one state machine; platform subscription flows stay separate.
6. Dual-field documents during transition (`studentId`+`userId`, `password`+`passwordHash` already dual on Website).

## 7. Why the Android backend was NOT selected as canonical

Not a verdict on quality — its security, test and ops posture is genuinely better (scorecard §2, §3, §6, §8, §11). It was not selected because:
- ≈270 Website-only endpoints across 20+ modules (alumni, HR-leave, visitors, campus/energy/intelligence, events, complaints/feedback, quizzes, exam-generator, fee structures/installments/discounts, notification preferences, subscription plans, reports/exports, super-admin tooling…) would have to be **ported or rebuilt** — the largest functional-regression risk for a live product, and every port is an unverified behavior change until tested.
- Auth flows (password reset, refresh tokens, TOTP, phone-OTP variants, trusted devices) would have to be **rewritten** — highest-risk area to rebuild.
- 68 Mongoose models would have to be re-expressed as validated native-driver schemas or the repo would silently end up maintaining **two** data layers anyway (violating Phase 8's "one database access strategy").
- Its own P0 (socket fail-open, SEC-02) must be fixed regardless — the security advantage is partially transferable via pattern import (§4) rather than requiring the whole repo.

**If the owner prefers Android-canonical** (e.g., for its test/CI posture), the blocking
precondition is an approved plan to port the ≈270 endpoints + auth flows + schema
validation with full parity tests — documented here as the alternative path; it is **not
started** and requires explicit authorization.

## 8. Blocking decisions / owner inputs required

1. **Confirm both production services currently share (or do not share) the same Atlas cluster** — env values were not read; Phase 5/15 depend on this.
2. **Approve canonical choice** before any repository code is modified (this document is the recommendation; no consolidation commits have been made).
3. Decide canonical role naming (recommendation: snake_case with both aliases accepted).
4. Decide Vercel API retirement timeline (recommendation: keep static frontend on Vercel, move `/api` to the single central Render service at cutover).

## 9. UNVERIFIED

- Runtime behavior of either backend (static analysis only).
- Which `vercel.json` is live (D-06).
- Production DB identity/shared-cluster question (§8.1).
- Load characteristics (Phase 18 pending).

**Phase 6 gate:** ✅ scorecard complete (98–96) · canonical base selected with documented rationale · import/adapter/retention lists defined · alternative path documented · owner blockers listed.
