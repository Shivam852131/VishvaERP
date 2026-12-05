# Vishva ERP — Android Platform Complete Audit (Phase 2)

> **Post-Consolidation Note (2026-12-05):** Baseline Phase 2 audit captured `vishva erp app` on `main` (`1895315`). Since then, `vishva erp app/frontend/` on local branch `feat/central-api-integration` added `X-Client-Dialect: android` in `src/api.ts` and `src/ai-stream.ts` + `.env.example` (passing `tsc --noEmit` and Jest `36/36` suites, `704/704` tests), while `vishva erp app/backend/` remains untouched on `main` as standby rollback. See [IMPLEMENTATION_CHANGELOG.md](IMPLEMENTATION_CHANGELOG.md).

> **Scope:** repository `vishva erp app/` (backend + React Native Android client + native config + CI).
> **Method:** static, read-only source analysis. No test was executed; no file in the repository was modified.
> Endpoint and collection inventories were produced by parser scripts (read-only) over `backend/src`, and the
> screen→API map by a static call-site extractor over `frontend/src` + `frontend/app`. Where `docs/` or `README.md`
> claims contradict source code, **code wins** and the contradiction is recorded in §16.
> Companion files: [`ANDROID_ENDPOINTS.csv`](ANDROID_ENDPOINTS.csv) (382 rows) and [`ANDROID_COLLECTIONS.csv`](ANDROID_COLLECTIONS.csv) (94 rows).

---

## 1. Repository architecture

```mermaid
flowchart TB
    subgraph Client["frontend/ — React Native 0.81.5 (bare CLI, Hermes, new architecture)"]
        UI["app/ — 111 route screens (5 role groups + top-level)"]
        SRC["src/ — 214 files: components, 17 screen groups, hooks, providers"]
        API["src/api.ts — fetch client, BASE_URL from @env APP_BACKEND_URL"]
        KEY["react-native-keychain — auth_token (memory fallback + legacy AsyncStorage)"]
        SOCK_F["src/realtime/socket.ts — Socket.IO client (10 reconnect attempts)"]
        UI --> API
        SRC --> API
        API --> KEY
        API --> SOCK_F
    end

    subgraph Native["Native layer"]
        GRAD["android/ — applicationId com.vishvaerp, minSdk 26, targetSdk 36, v4.0.2 (versionCode 6)"]
        IOS["ios/ — Podfile + Xcode project (no CI)"]
        PATCH["postinstall patches: nitro-gradle, document-picker, amplitude-locale"]
    end

    subgraph Server["backend/ — Express 4 + MongoDB driver (no Mongoose) + Socket.IO"]
        APP["src/app.js — middleware chain: webhooks → rate limiters → auth → 33 routers → 404 → error"]
        RT["src/auth.js — JWT, tokenVersion revocation, requireRole, collegeFilter"]
        SOCK_S["src/socket.js — rooms user:/college:/live:/localshare:, WebRTC signaling"]
        PAY["encryption.js / payment-config.js / webhooks.js / razorpay.js / paymentIdempotency.js"]
        FACE["faceVerify.js + ml/ worker pool (face-api.js)"]
        SHEET["services/googleSheets.js — sheet sync worker (2 dynamic collections)"]
    end

    DB[("MongoDB — 94 collections, INDEX_DEFS in src/db.js:95–299")]

    subgraph External["Third parties"]
        RZ["Razorpay — orders, webhooks (HMAC)"]
        TW["Twilio — SMS / WhatsApp OTP + notifications"]
        CLOUD["Cloudinary — image upload (guarded)"]
        AI["Groq / Gemini / OpenAI — AI routes"]
        GOOG["Google APIs — OAuth, Meet links, Sheets"]
        JITSI["Jitsi Meet SDK (in-app live classes)"]
    end

    UI & SRC -->|"HTTPS /api/* (Bearer JWT)"| APP
    SOCK_F <-->|"WebSocket (handshake.auth.token)"| SOCK_S
    APP --> DB
    SOCK_S --> DB
    APP --> RZ & TW & CLOUD & AI & GOOG
    GRAD -.->|"build"| Client
    PATCH -.-> GRAD
```

**Stack facts (verified in source):** `backend/package.json` — express ^4.21.2, mongodb ^6.21.0, socket.io ^4.8.1, zod ^4.6.7, jsonwebtoken ^9.0.2, bcrypt ^6, helmet ^8, express-rate-limit ^7.4.1, pino ^9, twilio ^6, cloudinary ^2.10; Node engines `>=18`. `frontend/package.json` — react-native 0.81.5, react 19.1.0, jest ^29.7.0. The `models/` directory in `backend/src` holds **face-api.js model binaries**, not data schemas.

---

## 2. Endpoint inventory — 382 endpoints

**Total: 382** — 380 across 33 route files in `backend/src/routes/` + 2 root endpoints in `backend/src/app.js` (`GET /` L114, `GET /health`). By method: **GET 163 · POST 155 · DELETE 31 · PUT 24 · PATCH 9**. Full machine-readable list with line numbers, middleware and auth class per row: `docs/ANDROID_ENDPOINTS.csv`.

### 2.1 Per-file counts (mount prefix from `backend/src/app.js:195–233`)

| Route file | # | Mount prefix | Notes |
|---|---:|---|---|
| academics.js | 36 | `/api` | array-path definitions handled by parser |
| campus.js | 35 | `/api` | |
| attendance.js | 31 | `/api` | createAttendanceRouter(io) |
| exam-prep.js | 31 | `/api/exam-prep` | |
| academic-structure.js | 26 | `/api` | file-level `router.use` cache invalidation (L65) |
| live-classes.js | 21 | `/api/live-classes` | |
| ai.js | 18 | `/api/ai` | behind `aiLimiter` (60/min) |
| fees.js | 18 | `/api` | |
| mentorship.js | 15 | `/api/mentorship` | |
| skills.js | 14 | `/api/skills` + `/api/career` | one file, two mounts (career paths at L≥277) |
| localshare.js | 14 | `/api` | session-create limiter 10/hour |
| attendance-analytics.js | 12 | `/api` | |
| placement.js | 11 | `/api/placement` | |
| library.js | 10 | `/api/library` | |
| assessments.js | 10 | `/api/assessments` | |
| dashboard.js | 8 | `/api` | |
| admin-users.js | 7 | `/api/admin/users` | file-level `requireRole('college_admin','super_admin')` (L67) |
| auth.js | 7 | `/api` | |
| google.js | 6 | `/api` | |
| canteen.js | 6 | `/api/canteen` | per-endpoint `requireCollegeAccess` |
| payment-config.js | 5 | `/api` | |
| notifications.js | 5 | `/api` | |
| admin-payments.js | 5 | `/api/admin/payments` | platform/super-admin scope |
| gatepass.js | 5 | `/api/gatepass` | |
| colleges.js | 4 | `/api` | |
| college-payments.js | 4 | `/api` | |
| admission.js | 4 | `/api/admission` | |
| twilio.js | 4 | `/api` | `/api/twilio/whatsapp` also has 30/min limiter |
| chat.js | 3 | `/api/chat` | |
| upload.js | 2 | `/api` | |
| webhooks.js | 1 | `/api` | mounted **before** rate limiter and auth (HMAC) |
| admin-audit.js | 1 | `/api/admin/audit-log` | |
| reports.js | 1 | `/api` | |
| **app.js (root)** | **2** | `/` | `GET /`, `GET /health` |
| **Total** | **382** | | |

### 2.2 Middleware order (`backend/src/app.js`)

helmet/compression → CORS allowlist (`CORS_ORIGINS`, refuses to start empty in production, SEC-014) → JSON body → Socket.IO attach → **webhook router** (L191, before limiter/auth) → **rate limiters** (L129–184) → `authMiddleware` (L197) → 33 routers (L199–233) → 404 catch-all → error handler.

**Rate limiters** (`app.js:129–184`): login 10/15 min · register 20/15 min · Google sign-in 30/15 min · global API 300/min · WhatsApp 30/min · AI 60/min · OTP send 5/15 min per normalised phone **plus** 20/15 min per IP · OTP verify 30/15 min per phone · localshare session create 10/hour.

Only **2 file-level `router.use`** entries exist across all 33 route files (academic-structure.js:65, admin-users.js:67); everything else is per-endpoint middleware.

---

## 3. Data collections — 94

**94 unique MongoDB collections**: 92 literal `db.collection('name')` references extracted from `backend/src` + 2 dynamic constants in `services/googleSheets.js` (`google_workspace_configs`, `google_sheet_sync_queue`). Per-collection file references: `docs/ANDROID_COLLECTIONS.csv`.

- Index coverage is declared centrally in `INDEX_DEFS` (`backend/src/db.js:95–299`).
- **Appear unindexed** (candidates; requires verification against a live DB): `mess_menus`, `rooms`, `processed_payments`. Attendance-related collections **are** indexed.
- Most-referenced collections: `colleges` (13 files), attendance/roll/enrollment families across `attendance.js` (79 `collegeFilter` call sites) and `attendance-analytics.js` (35).

---

## 4. Screens → API map

**Screen inventory:** **111 route screen files** under `frontend/app/` — 69 top-level + role groups `(college_admin)` 18, `(faculty)` 7, `(parent)` 5, `(student)` 6, `(super_admin)` 6 — plus **214 files** under `frontend/src/` (17 component groups: academic-enrollment, academic-management, admin, ai, attendance-admin, attendance-advanced, attendance-student, face-enroll, hostel, id-card, leave-management, library, live-class, mentorship, parent-attendance, skill-profile, transport). Total scanned: 325 TS/TSX files; **112 files contain direct API call sites**. Navigation: `StudentNavigator` (5 tabs), `FacultyNavigator`, `ParentNavigator`, `CollegeAdminNavigator`, `SuperAdminNavigator`, selected by role in `App.tsx`/`router.ts` (`ROLE_DASHBOARDS`).

Paths below are backend-relative (the client prefixes `BASE_URL + /api` via `src/api.ts`; entries shown are the literal first arguments of `api(`/`apiWithToken(`/`useFetch(`/`useMutate(`/`fetch(`). `${…}` = runtime template segment.

| Screen file | API paths called |
|---|---|
| app/(college_admin)/academic-enrollment.tsx | /academic/branches, /academic/programs, /academic/sections, /academic/sessions, /academic/settings, /academic/subjects, /admin/users?role=faculty, /admin/users?role=student |
| app/(college_admin)/academic-management.tsx | /academic/branches, /academic/programs, /academic/sections, /academic/sessions |
| app/(college_admin)/academics.tsx | /admin/users?role=faculty, /courses, /courses/${…}, /timetable, /timetable/${…} |
| app/(college_admin)/assessments-admin.tsx | /assessments, /assessments/${id}, /assessments/history, /assessments/leaderboard, /skills/catalog |
| app/(college_admin)/attendance.tsx | /admin/notifications/absentees, /admin/users?role=faculty, /attendance/daily, /attendance/live, /attendance/reports?days=30, /classrooms, /courses, /schedules |
| app/(college_admin)/career-hub.tsx | /admin/users?role=student, /career/dashboard, /placement/drives, /placement/stats, /skills/profile |
| app/(college_admin)/dashboard.tsx | /analytics/admin, /announcements, /attendance/daily, /dashboard/admin, /notifications, /schedules, /subscription/current |
| app/(college_admin)/google-settings.tsx | /google/status |
| app/(college_admin)/mentorship-admin.tsx | /mentorship/connections (+ /${id}, /${id}/accept), /mentorship/goals, /mentorship/mentors, /mentorship/overview, /mentorship/sessions |
| app/(college_admin)/payment-settings.tsx | /payment-config |
| app/(college_admin)/payments.tsx | /admin/users, /dashboard/admin, /fees/all, /fees/payments/all, /fees/receipts, /payment-config |
| app/(college_admin)/placements.tsx | /placement/applications (+ /${id}/status), /placement/drives (+ /${id}), /placement/stats |
| app/(college_admin)/reports.tsx | /admin/users, /analytics/admin, /attendance/reports?days=30, /courses, /dashboard/admin, /fees/all, /fees/reports/settlement, /schedules |
| app/(college_admin)/skill-admin.tsx | /admin/users?role=student, /skills/career-matches, /skills/catalog, /skills/certifications, /skills/endorse, /skills/profile (+ ?studentId=), /skills/projects |
| app/(college_admin)/subscription.tsx | /subscription/current |
| app/(faculty)/assignments.tsx | /assignments, /courses |
| app/(faculty)/classes.tsx | /attendance/sessions (+ /${sid}/close, /mine), /courses |
| app/(faculty)/dashboard.tsx | /analytics/faculty, /dashboard/faculty |
| app/(faculty)/exam-generator.tsx | /generated-exams, /question-bank, /question-bank/stats, /question-bank/subjects |
| app/(faculty)/question-paper.tsx | /question-bank/generate, /question-bank/subjects |
| app/(parent)/ai.tsx | /ai/chat, /dashboard/parent, /notifications |
| app/(parent)/attendance.tsx | /attendance/leave-request, /attendance/leave-requests, /attendance/me, /dashboard/parent |
| app/(parent)/dashboard.tsx | /dashboard/parent |
| app/(student)/ai.tsx | /ai/sessions, /ai/stats |
| app/(student)/assignments.tsx | /assignments, /assignments/${id}/submit |
| app/(student)/dashboard.tsx | /analytics/student, /dashboard/student, /notifications, /reminders |
| app/(student)/profile.tsx | /face/profile |
| app/(student)/timetable.tsx | /timetable |
| app/(super_admin)/colleges.tsx | /colleges (+ /${id}) |
| app/(super_admin)/dashboard.tsx | /colleges, /dashboard/admin |
| app/(super_admin)/payment-gateway.tsx | /admin/payments/colleges/${id} |
| app/(super_admin)/reports.tsx | /analytics/admin, /colleges, /dashboard/admin |
| app/admission.tsx | /admission/apply |
| app/analytics.tsx | /analytics/admin, /analytics/dashboard/student, /analytics/faculty |
| app/assessment-attempt.tsx | /assessments/attempts/${id} (+ /answer, /submit) |
| app/assets.tsx | /assets, /maintenance |
| app/assignment-checker.tsx | /ai/check-assignment, /ai/submissions |
| app/attendance-advanced.tsx | /attendance/analytics, /attendance/checkin, /attendance/leave-request, /attendance/me, /attendance/sessions/active |
| app/attendance-live-advanced.tsx | /admin/attendance/live/${sid}, /admin/attendance/override/${sid}, /admin/notifications/absentees |
| app/attendance.tsx | /attendance/analytics, /attendance/checkin, /attendance/leave-request, /attendance/me, /attendance/sessions/active |
| app/bus-tracking.tsx | /transport/routes |
| app/canteen.tsx | /canteen/menu, /canteen/order, /canteen/orders, /canteen/wallet, /canteen/wallet/topup, /canteen/wallet/topup/verify |
| app/career-advisor.tsx | /skills/career-matches, /skills/career-recommendations, /skills/profile |
| app/career-dashboard.tsx | /career/dashboard |
| app/chat.tsx | /chat/messages (+ /${userId}), /chat/users |
| app/complaints.tsx | /grievances |
| app/edit-profile.tsx | /auth/profile |
| app/email.tsx | /notifications |
| app/events.tsx | /events |
| app/exam-prep-attempt.tsx | /exam-prep/attempts/${id} (+ /answer, /submit), /exam-prep/quizzes/${id}/start |
| app/exam-prep-bookmarks.tsx | /exam-prep/bookmarks (+ /${questionId}) |
| app/exam-prep-dashboard.tsx | /exam-prep/dashboard, /exam-prep/my-attempts, /exam-prep/quizzes/${id}/start |
| app/exam-prep-practice.tsx | /exam-prep/bookmarks, /exam-prep/practice/start, /exam-prep/practice/${sid} (+ /answer, /submit) |
| app/exam-prep-question-bank.tsx | /exam-prep/bookmarks (+ /${id}), /exam-prep/questions/${id}, /exam-prep/questions/stats, /exam-prep/questions?${query} |
| app/exam-prep-question-manager.tsx | /exam-prep/extract-image, /exam-prep/generate-ai, /exam-prep/questions, /exam-prep/questions/bulk, /exam-prep/questions/upload |
| app/exam-prep-quiz-builder.tsx | /exam-prep/questions?limit=200, /exam-prep/quizzes (+ /${id}, /${id}/analytics) |
| app/exams.tsx | /exam-prep/quizzes, /exams, /exams/my-hallticket |
| app/face-enroll.tsx | /face/blink-report, /face/enroll, /face/profile, /face/verify |
| app/faculty-attendance-course.tsx | /attendance/faculty/course/${courseId}, /attendance/records/correct |
| app/faculty-attendance.tsx | /attendance/faculty/overview?days=30 |
| app/fees.tsx | /fees/me, /fees/pay, /fees/receipts (+ /${id}/pdf), /fees/verify |
| app/gatepass.tsx | /gatepass/my-passes, /gatepass/request |
| app/grievances.tsx | /grievances |
| app/hostel.tsx | /hostels (+ CRUD/allocate), /hostel/allocations (+ admin-assign), /grievances (+ /${id}/status), /gate-passes, /parent/dashboard |
| app/interview-practice.tsx | /ai/interview-questions?type=${type} |
| app/leave-management.tsx | /attendance/leave-request (+ /${id}/action), /attendance/leave-requests, /courses |
| app/library.tsx | /library/books (+ CRUD), /library/issue, /library/admin-issue, /library/all-issues, /library/my-issues, /library/return/${id}, /library/stats, /parent/dashboard |
| app/live-class.tsx | /live-classes/${id} (+ /end, /hand, /join, /leave, /messages, /start), /google/meet/link |
| app/live-classes.tsx | /live-classes, /live-classes/${id} |
| app/localshare-active.jsx | /localshare/sessions/${id}/monitor |
| app/localshare-history.jsx | /localshare/history?scope=mine |
| app/mentorship.tsx | /mentorship/overview, /mentorship/mentors (+ ?sort=, /${id}/request), /mentorship/goals (+ /${id}), /mentorship/sessions (+ /${id}, /${id}/feedback), /google/meet/link |
| app/notes.tsx | /notes |
| app/notifications.tsx | /notifications, /notifications/read-all, /notifications/read/${id} |
| app/phone-login.tsx | /auth/send-otp, /auth/verify-otp |
| app/placement.tsx | /placement/applications (+ /${id}/status, /${id}/withdraw), /placement/drives/${id}/apply, /placement/stats |
| app/push-notifications.tsx | /notifications |
| app/report-card.tsx | /ai/insights, /reports/transcript, /results/me |
| app/results.tsx | /results/me |
| app/scan.tsx | /attendance/checkin (via `useMutate` alias) |
| app/selfie.tsx | /attendance/checkin (via `useMutate` alias) |
| app/session.tsx | /attendance/sessions/${id} (+ /close) |
| app/skill-assessment.tsx | /assessments (+ /${id}/start), /assessments/history, /assessments/leaderboard |
| app/skill-profile.tsx | /skills/profile, /skills/profile/${key}, /skills/${kind}/${id} |
| app/start-session.tsx | /attendance/sessions, /courses |
| app/study-planner.tsx | /ai/study-plans |
| app/transport.tsx | /transport/routes (+ CRUD, /${id}/students, /${id}/broadcast), /transport/enroll, /transport/deenroll/${id}, /transport/my-route, /transport/stats, /parent/dashboard |
| app/visitor.tsx | /visitors |
| app/whatsapp.tsx | /notifications, /twilio/whatsapp/send |
| src/ai-stream.ts | /ai/chat/stream (streamed) |
| src/jitsi/meeting.ts | /live-classes/${id}/meeting |
| src/localshare/hooks/useLocalShare.js | /localshare/sessions (+ CRUD, /join/${code}, /${id}/status, /downloads, /feedback, /end) |
| src/providers/AuthContext.tsx | /auth/login, /auth/register, /auth/me |
| src/screens/admin/BulkImportModal.tsx | /admin/users/bulk-import |
| src/screens/admin/UserFormModal.tsx | /admin/users (+ /${id}), /colleges |
| src/screens/admin/UserManagement.tsx | /admin/users/${id} (+ /toggle-status), /colleges |
| src/screens/ai/AttendancePredictor.tsx | /attendance/me |
| src/screens/ai/ChatTab.tsx | /ai/doubt-solver, /ai/sessions (+ /${id}/messages) |
| src/screens/ai/GradeAnalyzer.tsx | /results/me |
| src/screens/ai/PlannerTab.tsx | /ai/study-plan, /ai/study-plans (+ CRUD, /${id}/toggle) |
| src/screens/ai/RemindersTab.tsx | /reminders |
| src/screens/live-class/ChatPanel.tsx | /live-classes/${id}/messages |
| src/screens/live-class/PollsPanel.tsx | /live-classes/${id}/polls (+ /${id}/vote, /close) |
| src/screens/live-class/QAPanel.tsx | /live-classes/${id}/questions (+ /${id}/upvote, /answer) |
| src/screens/mentorship/BookSessionModal.tsx | /mentorship/sessions |
| src/screens/mentorship/CancelSessionModal.tsx | /mentorship/sessions/${id} |
| src/screens/mentorship/GoalModal.tsx | /mentorship/goals |
| src/screens/mentorship/MentorModal.tsx | /mentorship/mentors/${id}/request |
| src/screens/skill-profile/AddSkillModal.tsx | /skills/catalog, /skills/profile/${key} |
| src/screens/skill-profile/CertificationModal.tsx | /skills/certifications |
| src/screens/skill-profile/ProjectModal.tsx | /skills/projects |
| src/upload.ts | /upload/image, /upload/delete |

**Screens with no direct call site** (213 files): login/onboarding/landing (auth handled by `AuthContext`), pure UI components, helpers/constants, and screens that delegate to hooks (`useFetch` default path) or the socket layer. `docs/SCREEN_INVENTORY.md` claims 111 screens — **matches code**.

---

## 5. Auth & session

- **Server** (`backend/src/auth.js`): `JWT_SECRET` required at boot (throws if absent); `JWT_EXPIRES_IN` defaults to **`2h`** in code (Render sets `7d` — see §16); HS256 via `jsonwebtoken`. `PUBLIC_PATHS` allowlist for unauthenticated routes. **`tokenVersion` revocation (SEC-017)** — logout/all-sessions-invalidated by bumping the user's version. Helpers: `canonicalRole` (alias normalisation), `requireRole`, `requireCollegeAccess`, `collegeFilter` (**fail-closed** — no college ⇒ empty scope), `collegeIdOrThrow`.
- **Login/register** (`routes/auth.js`): zod-validated schemas (one of only 3 route files using zod — §15). Google sign-in via ID-token verification **and** WebView OAuth flow completing through the `vishvaerp://auth` deep link. `GET /auth/me`, `POST /auth/profile`.
- **OTP** (`routes/twilio.js`): `send-otp`/`verify-otp`, **in-memory `otpStore`** (single-process only), `ALLOW_DEV_OTP` escape hatch, rate-limited per normalised phone + per IP (`app.js:155–184`).
- **Client** (`frontend/src/api.ts`): token stored in **react-native-keychain** (`secureSet('auth_token')`) with in-memory fallback and legacy AsyncStorage migration. **No refresh-token flow**: on 401 the `setUnauthorizedHandler` fires → `AuthContext.logout()` clears auth, disconnects socket, redirects to login. `AuthContext` exposes `login/register/loginWithToken/logout/refresh` (`src/providers/AuthContext.tsx`).
- **Roles:** `student`, `faculty`, `parent`, `college_admin`, `super_admin` (normalised by `canonicalRole`); role → navigator → `ROLE_DASHBOARDS` in `src/navigation/router.ts`.

## 6. Authorization & RBAC

- Central `requireRole(...)` on sensitive endpoints; file-level gate on `admin-users.js:67` (`college_admin`, `super_admin`).
- Per-role route coverage is exercised by backend tests `rbac.test.js`, `role-matrix.test.js`, `platform-scope.test.js` (not executed here).
- Upload/delete endpoints require authenticated role **and** `collegeIdOrThrow` (`routes/upload.js`).
- Admin payment endpoints are platform-scoped (`admin-payments.js` — super-admin/college-admin, zero `collegeFilter` because scope is the platform, not a tenant — requires verification in Phase 4).

## 7. Multi-tenancy

Tenancy is enforced by `collegeFilter(req)` (fail-closed) spread into queries. `collegeFilter(` call sites per route file (top): `attendance.js` 79, `academics.js` 61, `campus.js` 51, `attendance-analytics.js` 35, `live-classes.js` 32, `mentorship.js` 30, `exam-prep.js` 27, `library.js` 22, `placement.js` 20, `academic-structure.js` 18, `ai.js` 18, `fees.js` 17.

Files with **zero** `collegeFilter` calls — each uses an alternate scoping mechanism, but cross-tenant behaviour **requires verification** (Phase 4):

| File | Apparent scoping |
|---|---|
| canteen.js | per-endpoint `requireCollegeAccess` + `collegeId` derived from token |
| upload.js | `collegeIdOrThrow` + college-derived Cloudinary folder (SEC-018) |
| auth.js / colleges.js | token-derived; colleges are super_admin-managed |
| admin-payments.js / college-payments.js / payment-config.js | platform vs college payment scope (platform-scope tests exist) |
| webhooks.js | **fail-closed per-college HMAC secret** (college bound in webhook secret) |
| collegeFilter in `db.js` | returns `{}` for super_admin, scoped filter otherwise |

No clearly-missing tenant guard was found; specific endpoint-level cross-tenant reads remain **requires verification**.

## 8. Realtime (Socket.IO)

- **Server** (`backend/src/socket.js`): `new Server(io, { cors: { origin: '*' } })` — **wildcard origin while HTTP CORS is a strict `CORS_ORIGINS` allowlist** (§15/OBS-1). Handshake reads `socket.handshake.auth.token` → `userFromToken`; rooms `user:<id>`, `college:<id>`, `live:<sessionId>`, `localshare:<sessionId>`; WebRTC offer/answer/ICE signaling for live classes. **An invalid/absent token does not disconnect the socket** (no `disconnect` on failed auth) — rooms are still only joined with a valid identity; requires verification of what a token-less socket can receive (§17).
- **Client** (`frontend/src/realtime/socket.ts`): token passed at connect, `reconnectionAttempts: 10`; `AuthContext` disconnects on logout and reconnects on login (`disconnectRealtime`/`reconnectRealtime`).
- HTTP long-poll fallback not configured; all live class messaging, chat, attendance-live updates and localshare coordination ride on Socket.IO.

## 9. Background work & push notifications

- **FCM is not wired.** `@react-native-firebase/messaging` is declared in `frontend/package.json` but has **zero imports** anywhere in `frontend/src` or `backend`; `google-services.json` does not exist in the repo; `android/app/build.gradle:209–213` applies the google-services plugin **only if that file exists** (so the build passes without it). The manifest still declares `POST_NOTIFICATIONS` and `com.google.android.c2dm.permission.RECEIVE` (library-merged). In-app "push-notifications" screen (`app/push-notifications.tsx`) only reads/writes `/notifications` server records.
- **Actual notification channels:** Socket.IO realtime + **Twilio SMS/WhatsApp** (`routes/twilio.js`, `/api/twilio/whatsapp` limiter 30/min).
- **Background:** `androidx.work:work-runtime-ktx:2.10.0` (app/build.gradle:206); manifest declares `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `FOREGROUND_SERVICE` (+ microphone/media/camera variants) for Jitsi. `frontend/src/tasks.ts` exports `GEOFENCE_TASK = 'campus-geofence-task'` — **its consumer was not traced (§17)**. Geolocation wraps `@react-native-community/geolocation` (`src/native/location.ts`).
- Backend `startSheetSyncWorker()` (Google Sheets sync, `app.js:234`) is the only server-side background worker found; queue = `google_sheet_sync_queue`.

## 10. Payments

- **Encryption** (`backend/src/encryption.js`): AES-256-GCM, key derived via PBKDF2 from `MASTER_ENCRYPTION_KEY`.
- **Per-college config** (`routes/payment-config.js`): `keySecret`/`webhookSecret` stored encrypted per college, changes audit-logged; super-admin/platform keys separate (`PLATFORM_RAZORPAY_*` in `render.yaml`).
- **Webhooks** (`routes/webhooks.js`): HMAC-SHA256 **constant-time** verification, **college-scoped secret fail-closed**, `claimPayment` idempotency claim, handlers for fee payment / wallet top-up / subscription / refund; mounted **before** auth and rate limiter (`app.js:191`) — correct for machine traffic.
- **Signature verify** (`services/razorpay.js`): `timingSafeEqual` on Razorpay webhook signature. `paymentIdempotency.js` provides request-level idempotency (collection `processed_payments`).
- **Client** (`frontend/src/razorpay.ts`): web → loads Razorpay `checkout.js`; native Android → external `payment_url` (Razorpay web page in browser/Chrome tab); demo path exists but `USE_DEMO_API = false` (`src/config/env.ts`). Public key id from `@env APP_RAZORPAY_KEY_ID` (safe to expose); secrets never leave the backend.
- Flows covered by tests: `payment-accounts`, `payment-admin`, `payment-refund`, `payment-reports`, `payment-security` (not executed).

## 11. Native configuration (Android / iOS)

**`frontend/android/app/build.gradle`:** `applicationId`/`namespace` `com.vishvaerp` · `versionCode 6` · `versionName "4.0.2"` · flavor dimension `environment` with `production` + `staging` flavors · build types `debug`/`release` · min/target SDK from root ext (**merged manifest: minSdk 26, targetSdk 36**) · signing: committed `debug.keystore` (alias `androiddebugkey`) + release config from `keystore.properties` (L85–87).

**`AndroidManifest.xml` (source, 24 permissions):** INTERNET, ACCESS_NETWORK_STATE, ACCESS_WIFI_STATE, ACCESS_FINE/COARSE_LOCATION, CAMERA, RECORD_AUDIO, READ/WRITE_EXTERNAL_STORAGE, READ_MEDIA_IMAGES, VIBRATE, RECEIVE_BOOT_COMPLETED, WAKE_LOCK, FOREGROUND_SERVICE, POST_NOTIFICATIONS, MODIFY_AUDIO_SETTINGS, BLUETOOTH, BLUETOOTH_ADMIN, BLUETOOTH_CONNECT, MANAGE_OWN_CALLS, FOREGROUND_SERVICE_MICROPHONE/MEDIA_PLAYBACK/CAMERA, `com.google.android.c2dm.permission.RECEIVE`. Deep link scheme `vishvaerp://auth` used by OAuth completion.

**Build tooling:** root `android/build.gradle` — google-services classpath 4.4.2 (applied conditionally), Jitsi maven repo, CMake dir redirect to `C:/dev/cxx` (Windows path-limit workaround), RN rootproject plugin. `postinstall` runs `scripts/patch-nitro-gradle.js`, `patch-document-picker.js`, `patch-amplitude-locale.js` (node_modules patching — fragile across upgrades). `frontend/eas.json` exists (Expo EAS CLI ≥15 config) although the app is a **bare RN CLI** project — role unclear (§15/D8). `frontend/scripts/build*.bat` drive local Windows builds (`build.bat apk|aab` per README).

**iOS:** `frontend/ios/` contains `.xcode.env`, `Podfile`, `VishvaERP/`, `VishvaERP.xcodeproj` — project exists but **no iOS CI workflow** and no iOS signing config audited.

## 12. Tests (inventoried, NOT executed)

### Backend — `backend/tests/` (33 Jest suites + 3 helpers + 2 infra files)

**Static count: exactly 300 `it(`/`test(` blocks across 33 `*.test.js` files — matches README's "33 suites / 300 tests" (verified statically; not executed).**

Suites: academic-structure (11), ai-chat (10), attendance-correction (8), attendance-history (8), attendance (10), auth (22), cache-invalidation (5), chat-users (3), cors-failfast (8), courses (3), endpoint-triage (3), face (8), faculty-attendance (15), live-class-meeting (6), localshare (13), log-redaction (5), migration-runbook (3), pagination (4), payment-accounts (7), payment-admin (13), payment-refund (8), payment-reports (7), payment-security (16), platform-scope (2), rbac (10), role-matrix (7), security-audit (11), security-hardening (16), security-hardening-2 (12), security-hardening-3 (13), timing-safe (14), token-revocation (4), upload-guard (15).
Helpers: `helpers/db.js` (Mongo/prisma shim), `helpers/factories.js`, `helpers/testApp.js`; infra: `globalSetup.js`, `loadTestEnv.js`.

**Environment requirements:** `globalSetup.js` calls `connectDB()` and **deletes documents** from 5 `localshare_*` collections — **tests need a live MongoDB** (CI supplies `mongo:7` service) and read `backend/.env.test`, falling back to the committed `.env.test.example` (all-dummy values). AI tests optionally need `GROQ/GEMINI/OPENAI` keys. Standalone non-Jest scripts: `test-api.js` (`npm test`), `test-exam-prep.js` (run in CI), `test-google.js`, `test-services.js`.

### Frontend — `frontend/tests/` (36 suites)

accessibility, all-screens, animated-vi-logo, arch-findings, async-view, attendance-correction, attendance-history, attendance-roles, cache-invalidation, career-screens, client-security (27), confirm-destructive (16), empty-state, faculty-attendance, icons, id-card-data, id-card-download, jitsi-native-gate, jitsi-sdk-resolution, lint-budget, live-class-layout, live-class-meeting, login-animated-logo, management-roles (18), null-payload, page-header, responsive-android, responsive, secure-token, super-admin-persona, theme-tokens, theme, ui-primitives, useFetch, useFileTransfer (12), visitor.

**Static count: 248 `it(`/`test(` declarations + 9 `it.each`/`test.each` blocks.** README claims **"36 suites / 704 tests"** — suite count matches; the 704 total is **UNVERIFIED** (dynamic `it.each` expansion, e.g. per-screen tables, could account for the difference; tests were not run). `jest.config.js`: `react-native` preset, `@env` mocked, Jitsi SDK mapped to a stub (real SDK untestable under Jest), 30s timeout; no native device or network needed for most suites (pure JS), some mount screens.

## 13. Build, CI & deployment

| Artifact | Trigger | Key steps |
|---|---|---|
| `.github/workflows/android-ci.yml` | push→main, `frontend/**` | Node 20 + JDK 17, `./gradlew :app:assembleDebug` (both flavors), upload APK artifact (30 d), `permissions: contents: read`, concurrency cancel-in-progress |
| `.github/workflows/android-release.yml` | tag push + manual | **requires** `ANDROID_KEYSTORE_BASE64/PASSWORD/ALIAS/PASSWORD` (fails hard if missing), builds `assembleProductionRelease` + `bundleProductionRelease`, **apksigner verify rejects debug-signed output**, uploads APK+AAB, creates GitHub Release (`permissions: contents: write`) |
| `.github/workflows/backend-ci.yml` | push/PR `backend/**` | `mongo:7` service, Node 20, `npm ci`, `npm run test:unit`, `node test-exam-prep.js`; `persist-credentials: false` |
| `.github/workflows/codeql.yml` | — | CodeQL analysis |
| `.github/workflows/secret-scan.yml` | push/PR | **gitleaks** over full history (`fetch-depth: 0`) |

**Deploy:** `backend/render.yaml` — Render **free** plan, `node src/server.js`, health check `/health`, `autoDeploy: false`, `JWT_SECRET: generateValue: true`, `JWT_EXPIRES_IN: 7d`, `CORS_ORIGINS` required in production (SEC-014), `TRUST_PROXY_HOPS`, Twilio/Razorpay/`MASTER_ENCRYPTION_KEY` env vars `sync: false`. **`MONGODB_DB` is set to `test` in the production service definition** (§15/D5). Frontend has no server deploy; distribution via GitHub Release APK/AAB (Play Store implied by bundle step).

## 14. Security observations (categories only — Phase 4 detail)

1. **CORS inconsistency:** Socket.IO accepts `origin: '*'` while HTTP enforces a strict `CORS_ORIGINS` allowlist (`socket.js` vs `app.js`).
2. **Secret material on disk:** `backend/.env` exists in the working tree and pattern-scanning matched an API-key-shaped value and a Google service-account private-key block (values not reproduced here). The workspace has **no git metadata**, so commit-history exposure is unverifiable; a gitleaks workflow exists for the real repository. `frontend/.env` exists too (variable names only: `APP_BACKEND_URL`, `APP_RAZORPAY_KEY_ID`).
3. **Input validation coverage:** only 3 of 33 route files import zod (`auth.js`, `google.js`, `twilio.js`); the remaining 30 rely on manual checks — per-endpoint completeness requires verification.
4. **Token lifetime:** no refresh-token rotation; server default `2h` but deploy config sets `7d`; revocation via `tokenVersion`.
5. **OTP store is in-memory** (`otpStore`) — correct for single instance, fails open/closed unpredictably across replicas (requires verification).
6. **Face verification has a non-ML fallback** (pixel-analysis liveness + cosine similarity) when the worker pool fails (`faceVerify.js`) — weaker liveness guarantee in fallback mode.
7. **Upload hardening is good (SEC-018):** magic-byte sniffing, size cap, college-derived folder, delete-guard prefix check (`uploadGuard.js`, `routes/upload.js`).
8. **Rate limiting is strong** on auth/OTP/AI/WhatsApp/localshare; webhook route correctly exempted as HMAC-verified machine traffic.
9. **Payment secrets** encrypted at rest (AES-256-GCM), webhook secrets fail-closed per college, signatures constant-time — solid design.
10. **Debug keystore committed** (normal for debug); release path hardened in CI (rejects debug-signed artifacts).
11. **Dead dependency:** Firebase Messaging declared but unused (no FCM implementation) — expands supply-chain surface without benefit.
12. **Node-module patching at postinstall** (3 patch scripts) — build integrity depends on untracked patches.

## 15. Defects & weaknesses (code-level)

| ID | Severity | Finding |
|---|---|---|
| D1 | Medium | `@react-native-firebase/messaging` is a declared dependency with **zero usage** and no `google-services.json` — dead dependency / misleading capability. |
| D2 | Medium | Socket.IO handshake does **not disconnect** sockets presenting an invalid/absent token (`socket.js`); room joins are identity-gated but the socket lifecycle is not. |
| D3 | Low | README frontend claim "704 tests" not reproducible by static count (248 declarations + 9 `it.each`) — UNVERIFIED. |
| D4 | Low | `render.yaml` sets `MONGODB_DB: test` for the production service. |
| D5 | Low | JWT expiry drift: code default `2h` (`auth.js`) vs `7d` (`render.yaml` + README table). |
| D6 | Low | 10 one-line alias re-export screens (`docs/SCREEN_INVENTORY.md`) inflate screen counts; thin wrappers remain for `(super_admin)/profile|users`. |
| D7 | Info | Student-facing screens `app/hostel.tsx`, `app/library.tsx`, `app/transport.tsx` call `/parent/dashboard` — cross-role call from a student screen (intent unclear; requires verification). |
| D8 | Info | `eas.json` (Expo EAS) present in a bare RN CLI project with empty submit credentials — unused/misleading config. |
| D9 | Info | `WRITE_EXTERNAL_STORAGE`/legacy storage permissions still declared alongside `READ_MEDIA_IMAGES` (Android 13+ media model). |

## 16. Docs vs code contradictions

| Claim (docs/README) | Code says | Verdict |
|---|---|---|
| README: backend `33 suites / 300 tests` | 33 `*.test.js` files, exactly 300 `it(`/`test(` blocks | **Matches (static)** — not executed |
| README: frontend `36 suites / 704 tests` | 36 test files, 248 static declarations + 9 `it.each` | Suites ✓, **704 UNVERIFIED** |
| `docs/SCREEN_INVENTORY.md`: "111 screen files" | 111 files under `frontend/app/` | **Matches** |
| README env table: token signing `7d` | `JWT_EXPIRES_IN` default `'2h'` in `auth.js` | Code default differs; Render config aligns with docs (D5) |
| Firebase messaging dependency implies push | No FCM code, no `google-services.json`, plugin applied only if file exists | **Dependency contradicts capability** (D1) |
| README: "Phases 1–10 complete … roadmap closed" | Several `SEC-*`/`UI-*` markers present in code; spot-checked items (SEC-014 CORS, SEC-017 tokenVersion, SEC-018 upload guard, SEC-007 OTP limiter) exist | Spot-checks **consistent**; full claim not exhaustively verified |

## 17. Items that could not be verified

1. **Tests were not executed** (both suites) — all test-count and coverage claims are static; backend tests additionally require a live MongoDB (CI service) and were not run locally.
2. **Exact frontend test total** (704) — depends on `it.each` runtime expansion.
3. **`.env` commit history** — the workspace contains no `.git`; whether `backend/.env`/`frontend/.env` were ever committed is unverifiable here (gitleaks workflow exists upstream).
4. **`GEOFENCE_TASK` consumer** — exported by `src/tasks.ts`; the scheduling/registration site was not traced.
5. **Token-less Socket.IO behaviour** — what a socket connecting without a valid token can observe (D2) needs runtime probing.
6. **Per-endpoint input validation** in the 30 non-zod route files — completeness requires endpoint-by-endpoint review (Phase 4).
7. **Cross-tenant reads on the zero-`collegeFilter` routes** (§7 table) — alternate scoping exists but was not proven endpoint-by-endpoint.
8. **OTP multi-instance correctness** (in-memory `otpStore`, in-memory rate-limit buckets if scaled horizontally).
9. **iOS build/signing** — project files exist; no CI, no build attempted.
10. **Live third-party behaviour** — Razorpay webhook delivery, Twilio, Cloudinary, Google OAuth/Meet/Sheets, Jitsi SDK, face-ML accuracy — static review only.
11. **README's "Phases 1–10 complete"** — spot-checked security markers exist; the full claim was not exhaustively audited.

---

*Generated by Phase 2 static audit. Companion data: `ANDROID_ENDPOINTS.csv` (382 endpoints), `ANDROID_COLLECTIONS.csv` (94 collections).*
