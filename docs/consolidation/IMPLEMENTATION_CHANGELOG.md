# Implementation Changelog — Vishva ERP Central Backend Consolidation

> Canonical Branch (`vishva erp`): `wave0-foundations` (unpushed local working copy)
> Android Frontend Branch (`vishva erp app`): `feat/central-api-integration` (`backend/` untouched on `main` @ `1895315`)

## [Consolidation Release — Waves 0-7, Migrations & Frontend Integration] — 2026-12-05

### Wave 0 — Security & Architecture Foundations (`vishva erp/backend/`)
- **CORS, Dialect & JWT (`config/cors.js`, `middleware/dialect.js`, `middleware/rbac.js`)**: Unified `website` / `android` / `canonical` dialects at HTTP boundary; normalized snake_case (`college_admin`, `super_admin`) and camelCase (`collegeAdmin`, `superadmin`) roles; dual JWT `id`/`sub` claim resolution; `downloadTicket` short-lived scoped tokens (`POST /api/v1/auth/download-ticket`).
- **Rate Limiting & Jobs (`middleware/rateLimiter.js`, `jobs/index.js`, `seeder.js`)**: Normalized phone-key OTP rate limits (`normalizePhoneKey`, `loginLimiter` alias); Mongo `job_locks` leader lease for cron safety; `seeder.js` defaults safely to `--dry-run` and refuses prod/non-local URIs without explicit opt-in.
- **Dependency Hardening (`npm audit fix`)**: Eliminated all 4 critical vulnerabilities in `vishva erp` (dropped runtime issues from 33 -> 3 transitive low/moderate packages).
- **Verified (`tests/wave0_security.test.js` + `npm test`)**: `112/112` assertions passed.

### Waves 1 & 2 — Academic Hierarchy, Core Admin, Conflict Routes
- **Added Models**: `AcademicStructure.js` (`AcademicSession`, `Program`, `Branch`, `Section`, `FacultyAssignment`, `StudentEnrollment`, `CourseEnrollment`), `Classroom.js`, `Announcement.js`, `SecurityAuditLog.js` (append-only hooks), `GeneratedExam.js`.
- **Added Routers**: `colleges.js`, `adminUsers.js`, `adminAudit.js`, `academicStructure.js`, `courses.js` (`department` safe default), `dashboard.js`, `announcements.js`, `classroomsAndSchedules.js`, `generatedExamsAndQuestionBank.js`.
- **Adapted Conflict Routes**: `notesController.js`, `eventController.js`, `examController.js`, `libraryController.js`, `assignmentController.js`, `assessmentController.js`, `timetableController.js`, `paymentConfig.js`, `visitorController.js`.
- **Verified (`tests/waves1_2_integration.test.js`)**: `5/5` integration tests passing against `vishva_erp_waves12_test`.

### Wave 3 — Attendance & Face Biometrics
- **Added/Updated**: `models/AttendanceFacade.js` (`AttendanceSession`, `AttendanceRollEntry`, `AttendanceRecord`, append-only `AttendanceAuditLog`, `FaceProfile`, `AttendanceLeaveRequest`), `services/faceService.js`, `routes/attendanceFacade.js` (including `GET /heatmap`, `POST /notify-absentees`, `POST /admin/notifications/absentees`), `routes/face.js` (dual Website descriptor + Android `selfie_base64` / `/blink-report` / `/profile`).
- **Verified**: Session lifecycle, OTP check-in, close auto-absent, heatmap, optimistic 409 + window lock 403 + reason >= 5 correction audit, and selfie face verification tested in `tests/waves3_4_integration.test.js`.

### Wave 4 — Multi-Tenant Payments, Razorpay & Webhooks
- **Added/Updated**: `models/PaymentUnified.js` (`FeePayment`, `PaymentReceipt`, `ProcessedPayment`, `WebhookLog`, `WalletTransaction`, `WalletTopupOrder`), `models/Fee.js` (`userId`, `type`, `amountUnit`, `razorpayOrderId`, `receiptId`), `services/payment/claimPayment.js`, `services/razorpayService.js` (fail-closed `allowPlatformFallback = false` default + fail-closed `verifyCollegeWebhookSignature`), `controllers/razorpayWebhookController.js` (verified `WebhookLog`, `claimPayment` deduplication, Web + Android reconciliation), `routes/paymentsAndroid.js` (`/api/fees/*` static routes before `/:id`, `/api/college-payments/*`, `super_admin`-only `/api/admin/payments/*`, `/api/subscription/*`).
- **Verified (`tests/waves3_4_integration.test.js`)**: `7/7` integration tests passing.

### Waves 5, 6 & 7 — Campus Ops, Realtime/Google/LocalShare & AI/Career
- **Added Models**: `CampusExtension.js`, `AiAndPrep.js`, `CareerAndSkills.js`, `User.js` (`walletBalance`).
- **Added Services & Routers**: `services/googleSyncService.js`, `services/performancePredictorService.js`, `routes/campusOpsAndroid.js` (SEC-HOSTEL-01 student bed allocation disabled `403`, transport, SEC-004 gatepass, SEC-003/SEC-006 wallet topup & server-priced canteen order, SEC-005 tenant-scoped admissions), `routes/commsAndGoogle.js` (`LocalShare` CSPRNG `LS-` codes, Google Sheets/Meet+Jitsi, unified `Message` chat, Twilio WhatsApp RBAC, `liveClasses` mobile), `routes/aiPrepCareer.js` (AI study plans & predictor, ExamPrep server-side scoring alongside `/api/quizzes`, Skills career matches, Mentorship `escapeRegex`, Placement drives).
- **Verified (`tests/waves5_7_integration.test.js`)**: `6/6` integration suites passing.

### Safe Migrations, Frontend Integration & CI Workflows
- **Migrations (`backend/scripts/migrations/`)**: Implemented `00_inventory.js` through `07_rollback.js` + `_migrationLib.js` (`--dry-run` default, bounded batches, `migration_ledger`, `migration_checkpoints`, `MIGRATION_QUARANTINE.csv`, URI/prod safety guard). Verified `5/5` in `tests/migrations.test.js`.
- **Website Frontend (`vishva erp/frontend/`)**: Added `api.openProtectedDownload` (`POST /api/v1/auth/download-ticket`), eliminated all `?token=` & bare `window.open('/api/...')` calls across 15 files, sent `X-Client-Dialect: website`, exposed `window.BACKEND_ORIGIN` override, removed admin roles from `verify.html`. Verified `26/26` in `tests/frontend_security.test.js`.
- **Android Frontend (`vishva erp app/frontend/` on `feat/central-api-integration`)**: Added `X-Client-Dialect: android` in `src/api.ts` & `src/ai-stream.ts`, added `.env.example`. Verified `npx tsc --noEmit` & `npx jest --ci --silent` (`36/36` suites, `704/704` tests passing).
- **CI Workflows (`vishva erp/.github/workflows/`)**: Added `backend-ci.yml`, `security.yml`, `e2e.yml`, `migration-check.yml`, `secret-scan.yml`.
- **Visitor RBAC Restoration & Realtime E2E Fix**:
  - Restored `authorize('collegeAdmin', 'superadmin', 'faculty')` on `GET /api/visitors` and `POST /api/visitors` (`backend/routes/visitor.js`) and restricted `?hostUserId` filtering to staff (`backend/controllers/visitorController.js`) while preserving `/pre-register`, passing `security_e2e.test.js` (`35/35`).
  - Enforced strict `--dry-run` default on bare `node backend/seeder.js` invocations (`backend/seeder.js`, requiring explicit `--apply` on localhost URIs) and expanded `tests/wave0_security.test.js` to verify default dry-run execution.
  - Bound `tests/load/run_benchmarks_and_e2e.js` to `app.server` (preserving `createSocketServer`), wrapped `ensureRealtime()` in `frontend/live/{live-admin-pages,live-pages}.js` for degraded-mode resilience, added `PW_CHANNEL`/`PW_VIDEO` options in `playwright.config.js`, allowed `?redirect=` in `erp-smoke.spec.js:108`, and auto-redacted `setup_data` JWTs in `k6_summary.json`.
  - Fixed `vishva_erp_load.js` admin route (`/api/dashboard/admin`).

### Final Verification Sweep (Post-Edit, Isolated Localhost DBs)
- **Website Core (`npm test`)**: `security_verification` (`11/11`), `security_hardening` (`38/38`), `frontend_security` (`26/26`), `phase2_verification` (`11/11`), `college_lifecycle_e2e` (`12/12`) — all exit `0`.
- **Waves 0-7, Full Parity & Migrations**: `wave0_security` (`15/15`), `waves1_2_integration` (`5/5`), `waves3_4_integration` (`7/7`), `waves5_7_integration` (`6/6`), `full_app_website_parity.test.js` (`7/7` incl. real-time `socket.io-client` verification), `migrations.test.js` (`5/5`), `stagingPilot.js` (`ok: true`, 3 colleges) — all exit `0`.
- **Benchmarks & E2E (`tests/load/run_benchmarks_and_e2e.js`)**: `security_e2e.test.js` (`35/35`), `k6` (`3,062 reqs`, `146.72 req/s`, `3,060/3,060` checks, `0.00%` failed, `p95=193.83ms`), Playwright `erp-smoke.spec.js` (`5/5` passed in `2.1m` Chrome headless) — `{ securityE2E: 0, k6: 0, playwrightE2E: 0 }`.
- **Full Live Parity & Seeder Fixes**: Implemented remaining Live Class interactive routes, Assessment attempt lifecycle, ExamPrep upload/AI/OCR/Quiz builder/Analytics/Practice, Skills portfolio/recommendations, Mentorship unified Web+Android actions, Career 5-pillar readiness dashboard (`/api/career/dashboard`), `/api/gate-passes`, debug-only emulator network config (`android/app/src/debug/res/xml/network_security_config.xml`), non-prod CORS `10.0.2.2`, `login.html` async auto-fill race fix, and `seeder.js` 1-year `Subscription` / `planExpiry` creation for seeded demo colleges (`1,860` mounted routes; `172/172` Android endpoints matched).
- **Android Frontend (`vishva erp app/frontend`)**: `npx tsc --noEmit` (`exit 0`), `npx jest --ci --silent` (`36/36` suites, `704/704` tests passed), `git diff main -- backend` empty (`0` bytes changed).
