# Central Backend Architecture — Vishva ERP

> Status: **IMPLEMENTED & VERIFIED IN LOCAL WORKING COPIES** (canonical branch `wave0-foundations` in `vishva erp/backend`, Android standby preserved untouched in `vishva erp app/backend` on `main`).
> Zero production changes or deployments executed.

## 1. Consolidated Platform Topology

Vishva ERP now runs on a **single canonical Express + Mongoose backend** (`vishva erp/backend/server.js`) backed by **one shared MongoDB data layer**, serving **two separate clients**:
1. **Website Static PWA (`vishva erp/frontend/`)** — static HTML/CSS/vanilla JS sending `X-Client-Dialect: website`.
2. **Android React Native App (`vishva erp app/frontend/`)** — React Native `0.81.5` app sending `X-Client-Dialect: android` and pointing at one `APP_BACKEND_URL`.

```mermaid
flowchart TB
    subgraph Clients["Clients (Zero UI Redesign)"]
        Web["Website Static PWA\nX-Client-Dialect: website"]
        App["Android React Native 0.81.5\nX-Client-Dialect: android"]
    end

    subgraph Edge["Central Express Gateway (vishva erp/backend/server.js)"]
        Helmet["Helmet + CORS Allowlist (config/cors.js)"]
        Rate["Normalized IP/Phone Limiters (middleware/rateLimiter.js)"]
        Sanitize["Prototype + NoSQL Key Sanitizer"]
        RawWH["Raw-Body Webhook Listener\n/api/razorpay/webhook & /api/webhooks/razorpay"]
        Dialect["Client Dialect Middleware (middleware/dialect.js)\nwebsite | android | canonical"]
    end

    subgraph AuthRBAC["Unified Auth & Tenant Layer"]
        JWT["Dual JWT Verifier (id | sub, tokenVersion DB check)"]
        Tickets["Single-Use HMAC Download Tickets (/api/v1/auth/download-ticket)"]
        RBAC["Role Alias Normalizer (collegeAdmin <-> college_admin)\n+ Strict sameCollege / collegeFilter"]
    end

    subgraph Core["Consolidated Domain Routers (Waves 1-7)"]
        W12["Waves 1-2: Colleges, Admin Users, Security Audit,\nAcademic Hierarchy, Courses, Schedules, Dashboards"]
        W34["Waves 3-4: Attendance Sessions/Check-in/Audit,\nFace Profiles, Fees, College Payments, SuperAdmin Payments"]
        W57["Waves 5-7: Hostel/Transport/GatePass/Canteen/Admission,\nLiveClasses, Google Sheets/Meet, Chat, LocalShare,\nExamPrep, Skills, Mentorship, AI Performance Predictor"]
    end

    subgraph Data["Shared Persistence & Realtime"]
        Mongo[("MongoDB Atlas / Local Replica\n(Mongoose + Indexed Collections)")]
        Socket["Socket.IO Unified Rooms\n(user:{id}, college:{id}, role:{role}, live:{sid})"]
        Jobs["Singleton Leader-Leased Cron Jobs (job_locks)"]
    end

    Web -->|REST + Socket.IO| Helmet --> Rate --> Sanitize --> Dialect --> AuthRBAC --> Core
    App -->|REST + Socket.IO| Helmet
    RawWH -->|Timing-Safe Per-College or Platform HMAC| W34
    Core --> Mongo
    Core --> Socket
    Jobs --> Mongo
```

**Plain-language explanation:** Every request from Website or Android enters through one unified Express entrypoint (`server.js`), passes identical security headers, CORS checks, NoSQL/prototype sanitization, rate limiters, JWT `tokenVersion` checks, and strict multi-tenant scoping (`sameCollege` / `collegeFilter`), executes shared business rules over one MongoDB database, and uses `middleware/dialect.js` at the HTTP boundary so both clients see their expected role casing and list shapes without duplicating business logic.

---

## 2. Dual-Dialect Request & Response Lifecycle

```mermaid
sequenceDiagram
    participant W as Website Client
    participant A as Android Client
    participant D as dialect.js + rbac.js
    participant H as Shared Domain Handler
    participant M as MongoDB

    W->>D: GET /api/fees/me (X-Client-Dialect: website)
    D->>D: canonicalRole(user.role) -> college_admin/student
    D->>H: req.clientDialect = 'website'
    H->>M: Fee.find({ collegeId, studentId/userId })
    M-->>H: Docs
    H-->>W: { success: true, fees: [...], data: [...], total }

    A->>D: GET /api/fees/me (X-Client-Dialect: android)
    D->>H: req.clientDialect = 'android'
    H->>M: Fee.find({ collegeId, studentId/userId })
    M-->>H: Docs
    H-->>A: Array [...] + X-Total-Count header
```

**Plain-language explanation:** One handler queries the exact same Mongoose `Fee` collection (`fees`), while `androidHelpers.js` (`sendList`, `sendErr`, `serializeAndroidUser`, `roleInDialect`) adapts only the serialized envelope (`{ success, data }` vs array/`X-Total-Count`, `collegeAdmin` vs `college_admin`) at response time.

---

## 3. Canonical Module Ownership Matrix

| Wave | Module Group | Central Backend Files (`vishva erp/backend/`) | Collections Touched |
|---|---|---|---|
| **Wave 0** | Security, CORS, JWT, Download Tickets, Jobs, Seeder | `server.js`, `config/{cors,jwt}.js`, `middleware/{auth,dialect,rateLimiter,rbac}.js`, `controllers/{auth,superAdmin}Controller.js`, `jobs/index.js`, `seeder.js` | `users`, `colleges`, `job_locks`, `paymentconfigs` |
| **Waves 1-2** | Colleges, Users, Security Audit, Academic Hierarchy, Classrooms, Schedules, Announcements, Question Papers | `routes/{colleges,adminUsers,adminAudit,academicStructure,courses,dashboard,announcements,classroomsAndSchedules,generatedExamsAndQuestionBank}.js`, `models/{AcademicStructure,Classroom,Announcement,SecurityAuditLog,GeneratedExam}.js` | `colleges`, `users`, `security_audit_log`, `academic_sessions`, `programs`, `branches`, `sections`, `faculty_assignments`, `student_enrollments`, `course_enrollments`, `courses`, `classrooms`, `schedules`, `announcements`, `reminders` |
| **Wave 3** | Live Attendance Sessions, Geolocation/QR Check-in, Optimistic Correction Audit, Selfie/Blink Face Profiles | `routes/{attendanceFacade,attendance,face}.js`, `models/AttendanceFacade.js`, `services/faceService.js` | `attendance_sessions`, `attendance_roll_entries`, `attendance_records`, `attendance_audit_log` (append-only), `face_profiles`, `attendance_leave_requests` |
| **Wave 4** | Per-College Fees, Razorpay Orders/Verify, Fail-Closed Webhooks, Idempotent Claims, Refunds, SuperAdmin Payments | `routes/{paymentsAndroid,fee,paymentConfig}.js`, `services/{razorpayService,payment/claimPayment}.js`, `controllers/razorpayWebhookController.js`, `models/{Fee,PaymentUnified,PaymentConfig}.js` | `fees`, `fee_payments`, `payment_receipts`, `processed_payments`, `webhook_logs`, `paymentconfigs` |
| **Waves 5-7** | Hostel (SEC-HOSTEL-01), Transport, GatePass, Canteen/Wallet, Admissions, LiveClasses, Google Sheets/Meet, Chat, LocalShare, ExamPrep, Skills, Mentorship, AI Predictor | `routes/{campusOpsAndroid,commsAndGoogle,aiPrepCareer}.js`, `services/{googleSyncService,performancePredictorService}.js`, `models/{CampusExtension,AiAndPrep,CareerAndSkills}.js` | `hostel_allocations`, `transport_routes`, `transport_enrollments`, `gate_passes`, `canteen_*`, `wallet_*`, `admission_applications`, `localshare_sessions`, `live_sessions`, `messages`, `exam_prep_*`, `student_*`, `mentors*`, `ai_*`, `study_plans` |

---

## 4. Multi-Tenant Data & Security Boundaries

```mermaid
flowchart LR
    Req["Incoming API Request"] --> Auth["protect() -> Verify Bearer JWT OR Scoped Ticket\nReject query ?token= globally"]
    Auth --> TV["Check user.tokenVersion === jwt.tokenVersion\n& user.isActive/status"]
    TV --> SC["sameCollege / requireCollegeAccess\nResolve tenant collegeId"]
    SC --> SA{"Is super_admin?"}
    SA -->|Yes| Global["Allow cross-college query ONLY when explicitly scoped"]
    SA -->|No| Scoped["Force collegeFilter(req) on EVERY find/update/delete"]
```

**Plain-language explanation:** Every authenticated route binds `req.collegeId` from the database user record (`sameCollege`), blocks spoofed query/body `collegeId` parameters from non-super-admins, rejects missing `collegeId` fail-closed (`403`), and enforces `collegeFilter(req)` at every MongoDB read and write.
