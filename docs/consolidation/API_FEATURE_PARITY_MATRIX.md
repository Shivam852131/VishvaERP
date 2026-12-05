# API & FEATURE PARITY MATRIX — Vishva ERP

**Phase 3 deliverable** · Generated: 2026-12-04 · Updated: 2026-12-05 · Status: COMPLETE (Implemented on `wave0-foundations`)
> **Post-Consolidation Execution:** Every module conflict identified below (role dialects, dual JWT `id`/`sub`, `fees/*`, `attendance/*` + `face/*`, campus/logistics, chat/LocalShare/Google/WhatsApp, ExamPrep/Skills/Mentorship/Placement) has now been consolidated into `vishva erp/backend/` using `middleware/dialect.js` and verified in [CROSS_PLATFORM_TEST_REPORT.md](CROSS_PLATFORM_TEST_REPORT.md).

Companion machine-readable file: **`API_FEATURE_PARITY.csv`** (48 rows — one per module).
Full endpoint inventories: `WEBSITE_ENDPOINTS.csv` (525 registrations) · `ANDROID_ENDPOINTS.csv` (382 endpoints).

---

## 1. Methodology & Evidence Sources

1. Endpoint lists taken from Phase 1/Phase 2 audits (grepped Express registrations with middleware attribution), then **sample-verified directly in source** (auth, payments, attendance, quizzes, notifications on both sides).
2. Screen mappings taken from Phase 1 §5 (91 website screens) and Phase 2 §4 (111 Android route screens + 112 API-calling files), spot-verified in `frontend/` sources.
3. Guards/middleware read from the `RouteGuards`/`middleware` columns of both CSVs, verified against `backend/routes/*`, `backend/src/app.js:195–233`.
4. Where docs and code disagreed, **code wins** (e.g., Android README "704 tests" not reproducible statically).
5. Nothing was executed against live databases; runtime behavior is UNVERIFIED unless stated.

---

## 2. Response-Envelope Comparison (contract-level, affects every endpoint)

| Aspect | Website backend | Android backend | Central target |
|---|---|---|---|
| Success shape | `{ success: true, <entity…>, message? }` — flat, entity at top level | raw document (`res.json(fee)`) or `{ ok: true, …fields }` | `{ success: true, data, meta: { requestId } }` |
| Error shape | `{ success: false, message }` (HTTP status varies) | `{ error: message }` / `{ ok: false }` | `{ success: false, error: { code, message, requestId } }` |
| Pagination | ad-hoc (`page`, `limit`, total embedded variously) | `sendPaginated(res, items, total)` helper (campus/admin) | standard `meta.pagination` |
| Request ID | **none found** in website middleware | not found | required (`meta.requestId`) |

**Implication:** neither frontend can point at the other backend unchanged. Compatibility adapters must translate both legacy envelopes to the canonical one, and must be documented per-route (Phase 10).

---

## 3. Role Vocabulary (affects every authorization check)

| Concept | Website (stored in JWT/enum) | Android (canonical) | Notes |
|---|---|---|---|
| Platform owner | `superadmin` | `super_admin` | Android `ROLE_ALIASES` maps `superadmin → super_admin` (`backend/src/auth.js:113-121`) |
| College admin | `collegeAdmin` | `college_admin` | alias mapped on Android; website `User.js:11` enum accepts **both** forms |
| Others | `faculty`, `student`, `parent` | same | compatible |
| Website extras | `accountant`, `librarian`, `warden`, `transport` (enum only) | not present | central RBAC must decide handling (at minimum keep accepting them for existing tokens) |

Android previously had a privilege-escalation defect via alias mismatch (documented in `auth.js:102-111`, fixed by `canonicalRole`). Central backend must adopt **one canonical name + alias normalization at every guard**, with the Android fix carried over.

---

## 4. The 48-Module Matrix

Legend — **Status:** Compatible · Partial · Incompatible · Website-only · Android-only.
**Action:** Reuse · Adapt · Refactor · Implement.
Full field-level detail per module is in `API_FEATURE_PARITY.csv`; endpoints per module in the two endpoint CSVs.

| # | Module | Website screen(s) | Website endpoints | Android screen(s) | Android endpoints | Owner | Collection(s) | AuthN | AuthZ roles | Tenant scope | Status | Action |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Authentication | login/register/verify + shared.js | `/api/auth/*` (18) incl. refresh-token, phone-OTP, reset | AuthContext, phone-login, Google deep link | `/api/auth/*` (8) | Both | users, otps | Bearer JWT | public + role-gated | JWT claim | **Partial** | Adapt |
| 2 | Super Admin | 12 super-admin screens | `/api/super-admin/*` (37) | 6 super_admin screens + admin/* | `/api/admin/*` + `/api/colleges` (~30) | Both | users, colleges, subscriptions, audit_logs | Bearer JWT | superadmin | platform | **Partial** | Adapt |
| 3 | College Admin | 30 college-admin screens | `/api/college-admin/*` (11) | 18 college_admin screens | dashboard/admin, admin/users, analytics | Both | users, colleges | Bearer JWT | collegeAdmin | college | **Partial** | Adapt |
| 4 | Students | students/faculty screens | academics/students, add-student | academic-enrollment, UserManagement | admin/users?role=student (+bulk-import) | Both | users, student_profiles | Bearer JWT | admin roles | college | **Partial** | Adapt |
| 5 | Faculty | faculty screens | college-admin/faculty, add-faculty | academic-enrollment, academics | admin/users?role=faculty | Both | users | Bearer JWT | admin roles | college | **Partial** | Adapt |
| 6 | Parents | 8 parent screens | attendance/fees/results (parent role) | 5 parent screens | dashboard/parent, attendance/me | Both | users | Bearer JWT | parent + child link | college+child | **Partial** | Adapt |
| 7 | Courses | courses screens | `/api/academics/courses` | academics.tsx | `/api/courses` + `/api/admin/courses` | Both | courses | Bearer JWT | role-gated | college | **Partial** | Adapt |
| 8 | Branches | — | — | academic-enrollment, academic-management | `/api/academic/branches` CRUD | Android-only | academic_branches | Bearer JWT | admins | college | **Android-only** | Implement |
| 9 | Semesters | — | — | (embedded in sessions/programs) | no dedicated endpoint | Android-only | academic structure | Bearer JWT | admins | college | **Android-only** | Implement |
| 10 | Subjects | courses/faculty screens | `/api/academics/subjects` | academic-* screens | `/api/academic/subjects` CRUD | Both | subjects | Bearer JWT | role-gated | college | **Compatible** | Reuse |
| 11 | Academic sessions | — | — | academic-enrollment | `/api/academic/sessions` CRUD | Android-only | academic_sessions | Bearer JWT | admins | college | **Android-only** | Implement |
| 12 | Faculty assignments | faculty/academics | `/api/academics/assignments*` | faculty/assignments | `/api/academic/assignments*` + enrollments | Both | assignments, enrollments | Bearer JWT | role-gated | college | **Partial** | Adapt |
| 13 | Timetable | timetable screens (3 roles) | `/api/timetable` (7: today, clashes, ICS) | student timetable | `/api/timetable` (4) | Both | timetables | Bearer JWT | role-gated | college | **Compatible** | Reuse |
| 14 | Attendance | attendance screens (4 roles) | `/api/attendance` (23: **mark**, QR, live-location, classrooms) | attendance*, start-session, session | `/api/attendance` (28: **sessions**, checkin, daily, batch) | Both | attendance, smart_attendance, attendance_sessions | Bearer JWT | role-gated | college | **Incompatible** | Refactor |
| 15 | GPS attendance | student attendance | live-location + location-consent | attendance checkin | `/api/attendance/checkin` (GPS payload) | Both | attendance | Bearer JWT | student/faculty | college | **Partial** | Adapt |
| 16 | QR attendance | student/faculty attendance | qr/generate, qr/scan, qr/status | — | — | Website-only | attendance | Bearer JWT | faculty/student | college | **Website-only** | Reuse |
| 17 | Face verification | student face-id | face/register, verify, checkin, status | face-enroll, profile | face/enroll, verify, blink-report, profile | Both | face_data | Bearer JWT | student | college | **Partial** | Adapt |
| 18 | Attendance corrections | faculty/admin attendance | PATCH attendance/:id/correct, bulk-excuse | faculty-attendance-course, live-advanced | records/correct, admin override, records/audit | Both | attendance + audit | Bearer JWT | faculty/admin | college | **Partial** | Adapt |
| 19 | Fees | student fees, admin fee screens | `/api/fees` (24: structures, installments, discount, late-fees, orders) | fees.tsx, payments.tsx | `/api/fees` (18: me, pay, verify, refund, receipts, settlement) | Both | fees, fee_structures, payments, receipts | Bearer JWT | role-gated | college | **Partial** | Refactor |
| 20 | Installments | student/admin fees | fees/installments (+ per-installment order) | — | — | Website-only | installments | Bearer JWT | role-gated | college | **Website-only** | Reuse |
| 21 | Discounts | admin fees | fees/:id/discount, waive | — | — | Website-only | discounts | Bearer JWT | collegeAdmin | college | **Website-only** | Reuse |
| 22 | Payment receipts | student fees, reports | fees/:id/receipt, reports/fee-receipt (+email) | fees.tsx | fees/receipts (+ pdf) | Both | receipts | Bearer JWT | role-gated | college | **Partial** | Adapt |
| 23 | Razorpay | fees pay flow, subscriptions | create-order, verify-payment, razorpay/webhook | fees pay, payment-gateway | fees/pay+verify, college-payments, webhooks/razorpay | Both | payments, payment_configs, webhook_events | JWT+HMAC | role-gated | college+platform | **Partial** | Refactor |
| 24 | Subscription mgmt | subscription, plans screens | `/api/subscriptions` (8) + super-admin subs | subscription.tsx, payment-gateway | `/api/subscription` (3) + admin/payments | Both | subscriptions | Bearer JWT | role-gated | **platform vs college** | **Partial** | Adapt |
| 25 | Examinations | exam-generator, results | `/api/exams` (7) | exams.tsx, report-card | `/api/exams` (generate, hall-ticket…) | Both | exams, exam_templates | Bearer JWT | role-gated | college | **Partial** | Adapt |
| 26 | Question bank | faculty question-bank | exam-generator/questions (12) | exam-generator, question-manager | `/api/question-bank` (6) | Both | question_banks | Bearer JWT | role-gated | college | **Partial** | Adapt |
| 27 | Quizzes | quiz-take, quiz-history, quiz-builder | `/api/quizzes` (30: taxonomy, import, bookmarks, grade) | exam-prep-* (7 screens) | `/api/exam-prep` (31: practice, AI-gen, image) | Both | quiz/quiz_attempts vs exam-prep sets | Bearer JWT | role-gated | college | **Incompatible** | Refactor |
| 28 | Results | student results, parent | exams/results, results-sheet, report result-sheet | results.tsx, report-card | `/api/results/me`, reports/transcript | Both | results | Bearer JWT | role-gated | college | **Partial** | Adapt |
| 29 | Assignments | student/faculty assignments | `/api/assignments` (8) + academics/ (6) | student/faculty assignments | `/api/assignments` (5) + academic/ (4) | Both | assignments, submissions | Bearer JWT | role-gated | college | **Compatible** | Reuse |
| 30 | Hostel | admin/student hostel, logistics | `/api/hostel` (22) + `/api/logistics` (6) | hostel.tsx + hostel screens | `/api/hostels` (7) + allocations (4) | Both | hostels, rooms, allocations | Bearer JWT | role-gated | college | **Partial** | Adapt |
| 31 | Rooms & beds | admin hostel rooms | hostel/rooms CRUD + allocate/deallocate/transfer | hostel.tsx | hostels/:id/allocate/deallocate | Both | rooms, beds | Bearer JWT | role-gated | college | **Partial** | Adapt |
| 32 | Library | library screens (3 roles) | `/api/library` (23: isbn, reserve, renew, fine, overdue) | library.tsx | `/api/library` (10: issue/return/stats) | Both | library_books, library_issues | Bearer JWT | role-gated | college | **Partial** | Adapt |
| 33 | Transport | admin/student transport | `/api/transport` (12: live-gps, fleet, pass) | transport, bus-tracking | `/api/transport` (10: routes CRUD, broadcast) | Both | transport_routes, enrollments | Bearer JWT | role-gated | college | **Partial** | Adapt |
| 34 | Live classes | live-class screens (3 roles) | `/api/live-classes` (14: whiteboard, materials, recording, poll) | live-class(s), Chat/Poll/QA panels | `/api/live-classes` (21: start, Q&A, polls, meeting, Meet) | Both | live_class_sessions, messages | Bearer JWT | role-gated | college | **Partial** | Refactor |
| 35 | Chat & messaging | messages.html (all roles) | `/api/communications` (4) | chat.tsx | `/api/chat` (3) | Both | communications vs chat | Bearer JWT | users | college | **Incompatible** | Adapt |
| 36 | Notifications | notification flows, preferences | `/api/notifications` (10) + preferences (4) | notifications, push, email, whatsapp | `/api/notifications` (3) + twilio/whatsapp | Both | notifications, preferences, devices | Bearer JWT | role-gated | college | **Partial** | Refactor |
| 37 | AI Mentor | ai-tools.html, per-role AI screens | `/api/ai` (14: tutor, assistants, interview-coach…) | ai.tsx, ChatTab, interview-practice | `/api/ai` (14: doubt-solver, advisor, sessions…) | Both | ai_sessions (A) | Bearer JWT | role-gated | college | **Partial** | Refactor |
| 38 | AI Study Planner | student planner flow | POST ai/study-planner (stateless) | study-planner, PlannerTab | `/api/ai/study-plans` CRUD (persisted) | Both | study_plans (A) | Bearer JWT | student | college | **Incompatible** | Refactor |
| 39 | Reports | admin/super-admin/student reports | `/api/reports` (4) + 8 export endpoints | admin reports, report-card | reports/transcript + analytics trio | Both | read-side | Bearer JWT | role-gated | college | **Partial** | Adapt |
| 40 | Uploads & documents | all screens (shared.js) | upload/avatar,file,image,multiple,delete (5) | src/upload.ts | upload/image, delete (2) | Both | uploads | Bearer JWT | users | college folder | **Partial** | Adapt |
| 41 | Alumni | admin alumni screen | `/api/alumni` (10: donations, events, stats) | — | — | Website-only | alumni, donations | Bearer JWT | role-gated | college | **Website-only** | Reuse |
| 42 | Placements | admin placement, student placements | `/api/placements` (28: companies, jobs, ATS, bulk) + drives (4) | placement.tsx, placements.tsx | `/api/placement` (11: drives, apply, withdraw) | Both | placements, drives, applications | Bearer JWT | role-gated | college | **Partial** | Refactor |
| 43 | Inventory | admin inventory | `/api/inventory` (8: assign, maintenance, stats) | assets.tsx | `/api/assets` + maintenance (campus.js) | Both | inventory vs assets | Bearer JWT | role-gated | college | **Partial** | Adapt |
| 44 | Visitor management | admin visitors | `/api/visitors` (15: gate-pass, checkin/out, blacklist) | visitor.tsx | `/api/visitors` (2: list, create) | Both | visitors, gate_passes | Bearer JWT | role-gated | college | **Partial** | Adapt |
| 45 | Feedback & grievances | feedback, complaints screens | `/api/feedback` (4) + `/api/complaints` (9) | complaints.tsx, grievances.tsx | `/api/grievances` (5) | Both | feedback, grievances | Bearer JWT | role-gated | college | **Partial** | Adapt |
| 46 | Leave management | faculty leave, HR, student leave | `/api/leave` (21: substitute, workload, export) | leave-management.tsx | attendance/leave-request (3) | Both | leave vs attendance leave-requests | Bearer JWT | role-gated | college | **Incompatible** | Refactor |
| 47 | Scheduled jobs | — (server-side) | node-cron: 3 job files (late-fees, quizzes, notifications) | — | none (only setInterval cleanups) | Website-only | n/a | n/a | n/a | n/a | **Website-only** | Reuse |
| 48 | Audit logging | super-admin audit-logs | super-admin/audit-logs (+enhanced) | admin-audit | `/api/admin/audit-log` | Both | audit_logs | Bearer JWT | superadmin | platform+college | **Partial** | Adapt |

### Status tally

| Status | Count | Modules |
|---|---:|---|
| Compatible | 2 | Subjects, Timetable, Assignments (3 counting Assignments) → **3** |
| Partial | 30 | Auth, SuperAdmin, CollegeAdmin, Students, Faculty, Parents, Courses, Faculty-assignments, GPS, Face, Corrections, Fees, Receipts, Razorpay, Subscription, Exams, Question-bank, Results, Hostel, Rooms, Library, Transport, Live-classes, Notifications, AI-Mentor, Reports, Uploads, Inventory, Visitors, Feedback, Audit (30) |
| Incompatible | 4 | Attendance (model), Quizzes (two systems), Chat (mount+fields), Leave (two systems), Study-planner (5 counting study-planner) → **5** |
| Website-only | 5 | QR attendance, Installments, Discounts, Alumni, Scheduled jobs |
| Android-only | 3 | Branches, Semesters, Academic sessions |

---

## 5. Narrative — 12 Critical Modules

### 5.1 Authentication
Website: bcrypt cost-12, access 7d + refresh 30d (`JWT_REFRESH_SECRET`), `tokenVersion` revocation, SHA-256-hashed password-reset tokens, email + phone OTP + Google + TOTP setup, in-memory login lockout. Tokens also accepted from `req.query.token` on GET (`middleware/auth.js:12-14` — Phase 4 finding).
Android: single HS256 JWT (`JWT_EXPIRES_IN` 2h code default, 7d in Render config — drift), `tokenVersion` revocation, in-memory OTP (`otpStore`, single-process), Google ID-token **and** WebView code-flow via `vishvaerp://auth` deep link, keychain storage. **No refresh flow** — 401 forces logout.
**Central plan:** keep Website's refresh flow + reset tokens, Android's `tokenVersion` + `canonicalRole`, single canonical secret env naming; adapters keep both login shapes working.

### 5.2 Super Admin / College Admin
Website super-admin is a superset (database browser, user purge/export, broadcasts, plans, system-health, audit enhanced). Android splits platform admin across `admin/users`, `admin/audit-log`, `admin/payments/colleges` (per-college Razorpay config toggle/verify — **website has no equivalent endpoint**; website `payment-config` is college-scoped only). Both must be preserved.

### 5.3 Students / Faculty / Parents
Both systems model everyone as `users` with roles. Website adds convenience endpoints (`add-student`, `add-faculty`) and academics-scoped listings; Android adds bulk-import and `admin/users?role=` filtering. Parent↔student linkage exists on both but must be validated server-side in central backend (Phase 9). Never merge identities on email alone (Phase 5 rule).

### 5.4 Courses / Subjects / Academic hierarchy
Website has **no Branch/Program/Section/Semester/AcademicSession models at all** (49 model files verified). Android owns the complete hierarchy under `/api/academic/*`. Canonical hierarchy therefore **adopts Android's structure**; website loses nothing (it never had these entities).

### 5.5 Timetable / Faculty assignments
Timetable is Compatible (same resource, website richer: clashes/ICS/today). Faculty assignments need semantic verification: website `/api/academics/assignments` = student coursework-with-submissions; Android `/api/academic/assignments` may be teaching assignments — **possible name collision, flagged for Phase 5**.

### 5.6 Attendance (BIGGEST divergence)
- Website: **mark-based** — `POST /api/attendance/mark`, QR generate/scan/status, live-location + consent, classrooms, shortage/heatmap/export, per-record `correct` + bulk-excuse.
- Android: **session-based** — create session → `checkin` (GPS) → `close`, `daily`, `me`, `history`, `batch-upload`, `records/correct`, `admin/attendance/override/:sid`, `records/audit`, certificate, course-report, leave-requests.
- QR exists **only** on website; session audit **only** on Android; face verify on both (Android adds blink anti-spoof).
**Central plan:** target schema separates *attendance session / student record / verification evidence / correction history / audit history*; uniqueness = session+student+college. **Neither model's rows may be deleted** during migration.

### 5.7 Fees / Installments / Discounts / Receipts
Website owns fee **structures, installments, discounts/waivers, late-fees, bulk assignment, analytics/export**. Android owns **student-facing** `me/my/all`, `pay`, `verify`, `refund`, `remind`, `receipts/:id/pdf`, `reports/settlement`. Union required; money representation (rupees vs minor units) must be confirmed in Phase 5 before any conversion.

### 5.8 Razorpay / Subscriptions
Android payment architecture is stronger and should be canonical: per-college `payment_configs` encrypted AES-256-GCM with `MASTER_ENCRYPTION_KEY`, fail-closed per-college webhook HMAC with constant-time compare, `claimPayment` idempotency, webhook mounted before auth/limiters. Website uses platform keys + raw-body HMAC (single key) and owns the **platform subscription** flow (`/api/subscriptions` + super-admin plans). Central backend: Android's per-college collection for student fees, website's flow for **platform subscriptions kept strictly separate**.

### 5.9 Exams / Question bank / Quizzes / Results
Exams and question banks are Partial (path + field differences). **Quizzes are two distinct products**: website `quizzes` (taxonomy, import/preview/confirm, bookmarks, grading, analytics) vs Android `exam-prep` (practice mode, AI generation, image extraction, scheduling). Both must survive consolidation behind separate namespaces until a union decision is proven.

### 5.10 Hostel / Rooms / Library / Transport
All Partial: website consistently richer (outpass/transfer/maintenance, ISBN/reserve/renew/fines, live-GPS fleet) while Android adds stats/admin-assign/broadcast/my-route. Union contracts; field mapping deferred to Phase 5.

### 5.11 Live classes / Chat / Notifications
Live classes: website whiteboard/materials/recording vs Android Q&A/polls/Jitsi/Google-Meet — union required; **existing video integration preserved until parity proven** (Phase 12 rule). Chat: `/communications` vs `/chat` mount + field differences → alias adapter. Notifications: website device-registration/preferences/tests vs Android read-state + Twilio WhatsApp broadcast; Website `POST /notifications` body-supplied `userId` is a P0 candidate (Phase 4).

### 5.12 AI Mentor / Study Planner
Overlapping renamed endpoints (`tutor`↔`doubt-solver`, `teacher-assistant`↔`academic-advisor`, `assignment-check`↔`check-assignment`). Website AI router lacks `sameCollege` (Phase 4 candidate). Provider stacks differ (website Gemini/OpenAI; Android Ollama>Groq>Gemini>OpenAI). Study planner: stateless (website) vs persisted CRUD (Android) → adopt persisted model.

---

## 6. Website-only Features (must not be removed)

QR attendance · fee installments · fee discounts/waivers/late-fees · alumni module (donations/events) · scheduled jobs (node-cron: late-fees, quiz, notification jobs) · ICS/clash timetable exports · library ISBN/reserve/renew/fines/overdue-scan · visitor gate-pass blacklist workflow · campus IoT (`/api/campus`) + energy/sustainability (`/api/energy`, `/api/intelligence`) · complaints escalate/feedback · TOTP 2FA · phone-OTP login variants · broadcasts + database browser (super-admin) · `/api/v1/notes` social features (rate/vote/comments — Android `notes` is simpler CRUD).

## 7. Android-only Features (must be imported)

Academic hierarchy CRUD (sessions, programs, branches, sections, enrollments + promote) · attendance sessions/audit/certificate/course-report · blink anti-spoof face check · exam-prep product (practice, AI generation, image extract) · `admin/payments/colleges` platform-side per-college config admin · refunds · settlement reports · canteen wallet & orders · localshare sessions · gate-pass (student) module · skills/certifications/projects · mentorship goals/connections (website mentorship is session-centric — partial overlap) · admissions apply/status · announcements · schedules · Google Meet/Sheets integration · WhatsApp broadcast · `sendPaginated` pagination helper · zod validation on auth routes.

---

## 8. Incompatible Contracts (breakage if a frontend switches without an adapter)

1. **Response envelopes** (§2) — every endpoint.
2. **Attendance models** (mark vs session) — screens on both sides call different verbs.
3. **Quizzes** (`quizzes` vs `exam-prep`) — different resources entirely.
4. **Chat mount** (`/communications` vs `/chat`).
5. **Leave** (HR module vs attendance leave-request).
6. **Study planner** (stateless vs persisted).
7. **Role names** (camelCase vs snake_case) — every `requireRole`/guard.
8. **Env var names** (`MONGO_URI`/`MONGODB_URI`, `JWT_EXPIRE`/`JWT_EXPIRES_IN`, `FRONTEND_URL`/`CORS_ORIGINS`).
9. **Mount prefixes** — website dual-mounts `/api/*` + `/api/v1/*`; Android mounts `/api/*` only; path spellings differ (`/api/academics` vs `/api/academic`, `/api/hostel` vs `/api/hostels`, `/api/placements` vs `/api/placement`).
10. **Pagination shapes** (ad-hoc vs `sendPaginated`).

## 9. Adapter Requirements (Phase 10 inputs)

| Adapter | Purpose |
|---|---|
| Envelope translator | legacy `{success,…}` / raw / `{ok,…}` ⇄ canonical `{success,data,meta}` with `requestId` |
| Legacy mount aliases | `/api/academics→/api/v1/academics` (already on website) + cross-repo aliases (`/academic`, `/hostels`, `/placement`, `/chat`, `/communications`, `/exam-prep`, `/quizzes`) |
| Role alias guard | `superadmin→super_admin`, `collegeAdmin→college_admin` (Android `ROLE_ALIASES` pattern) applied at every guard |
| Attendance façade | mark-based (web) and session-based (android) endpoints over the unified attendance schema |
| Payment façade | website fee order/verify ⇄ android pay/verify over one payment state machine |
| Notification façade | device registration (web) + read-state/WhatsApp (android) over one notification resource |
| Envelope-aware frontend helpers | website `shared.js` + Android `src/api.ts` keep their parsing until each is migrated deliberately |

Every adapter must be listed in `IMPLEMENTATION_CHANGELOG.md` and covered by contract tests (Phase 19).

---

## 10. UNVERIFIED (static analysis only)

- Runtime behavior of any endpoint (no execution this phase).
- Parent↔student linkage field names on each side.
- Field-level parity inside same-named collections (fees, library, hostel, timetable) → Phase 5.
- Whether website `/api/academics/assignments` and Android `/api/academic/assignments` are the same concept (flagged §5.5).
- Android `it.each` test expansion (704 claim) and all test execution → Phase 19.
- Live production traffic shapes / actual payloads → staging pilot (Phase 15).
- Whether `GEOFENCE_TASK`/background consumers exist for GPS attendance (Phase 2 open item).

**Phase 3 gate:** ✅ 48 modules compared · CSV + MD written · contracts, owners, and adapter list established.
