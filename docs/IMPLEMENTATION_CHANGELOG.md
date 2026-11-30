# Vishva ERP — Implementation Changelog

## [Phase 1: Complete Architecture Audit & Security Review] — 2026-12-01
- **Discovery**: Completed inventory of repositories `vishva erp` and `vishva erp app`.
- **Architectural Discovery**: Documented the separate Render backend deployments (`vishva-erp` using Mongoose and `vishva-erp-backend` using native MongoDB driver).
- **Security Audit**: Identified SEC-WEB-001 (`sameCollege` middleware bypass risk), FUNC-MOB-001 (mobile hostel allocation self-assignment bug), and PAY-WEB-001 (commingled platform payment credentials in web).
- **Live Class Discovery**: Confirmed absence of LiveKit; documented active Jitsi Meet WebRTC integration.
- **Documentation**: Produced reference architecture, gap analysis, and system specifications in `docs/` and master audit artifact.
- **Status**: APPROVED. Proceeded to Phase 2 Implementation.

## [Phase 2: Core Hardening & Feature Implementation] — 2026-12-01

### 1. SEC-01: Multi-Tenant RBAC Boundary Hardening (P1)
- **Target**: `vishva erp/backend/middleware/rbac.js`
- **Changes**:
  - Normalized role canonical aliases (`super_admin` <-> `superadmin`, `college_admin` <-> `collegeAdmin`).
  - Added strict multi-tenant boundary checks: non-superadmin accounts without a valid `req.user.collegeId` are rejected with HTTP 403 Forbidden.
  - Validated route parameters (`req.params.collegeId`, `req.query.collegeId`, `req.body.collegeId`) against authenticated session tenant (`req.user.collegeId`).
  - Automatically stamps `req.collegeId` from trusted session to prevent downstream tenant spoofing.
  - Used defensive optional chaining (`req.params?.collegeId`) to avoid runtime crashes on undefined parameter bags.

### 2. FUNC-01: Mobile Hostel Bed Allocation Route Fix (P1)
- **Target**: `vishva erp app/backend/src/routes/campus.js`
- **Changes**:
  - Fixed `POST /hostels/:id/allocate` which erroneously assigned the logged-in admin's `_id` into hostel occupants instead of the target student.
  - Accepts `student_id` / `studentId` from request payload, parses it into valid `ObjectId`, and checks that the target student is actively enrolled in the admin's college.
  - Added route alias `POST /hostels/:id/deallocate` for atomic student deallocation.

### 3. PRIV-01: Roommate Contact Information Privacy Protection (P2)
- **Target**: `vishva erp/backend/controllers/logisticsController.js`
- **Changes**:
  - Modified `getMyHostel` query occupant population from wildcard/default fields to strict allow-list: `name rollNo department semester`.
  - Omitted personal contact disclosures (`email`, `phone`) from peer roommate responses to comply with privacy requirements.

### 4. CONC-01: Atomic Conditional Capacity Updates (P2)
- **Targets**:
  - `vishva erp/backend/controllers/logisticsController.js` (Web)
  - `vishva erp app/backend/src/routes/campus.js` (Mobile)
- **Changes**:
  - Replaced read-modify-write patterns with atomic conditional database queries.
  - Web: Replaced non-atomic room allocation with atomic `findOneAndUpdate` checking `$expr: { $lt: [{ $size: '$occupants' }, '$capacity'] }` and appending with `$addToSet: { occupants: studentId }`.
  - Mobile: Implemented atomic conditional update on room document with `$inc: { occupied: 1 }` conditioned on `$expr: { $lt: ['$occupied', capacity] }`.

### 5. PAY-01: Multi-College Payment Gateway Architecture (P1)
- **Targets**:
  - `vishva erp/backend/models/PaymentConfig.js` (New)
  - `vishva erp/backend/utils/encryption.js` (Updated)
  - `vishva erp/backend/services/razorpayService.js` (Updated)
  - `vishva erp/backend/routes/paymentConfig.js` (New)
  - `vishva erp/backend/controllers/feeController.js` (Updated)
  - `vishva erp/backend/server.js` (Mounted)
- **Changes**:
  - Created encrypted `PaymentConfig` Mongoose model storing college-level Razorpay credentials (`keyId`, `keySecret`, `webhookSecret`, `accountNumber`).
  - Implemented AES-256-GCM symmetric encryption with authentication tags (`iv:tag:ciphertext`) and safe fallback key derivation.
  - Added college Razorpay instance caching and signature verification helpers (`getCollegeRazorpay`, `verifyCollegeRazorpaySignature`, `verifyCollegeWebhookSignature`).
  - Kept SaaS platform subscription Razorpay credentials strictly separated in environment variables, completely isolating student tuition payments from platform billing.
  - Mounted `/api/payment-config` route guarded by `authorize('collegeAdmin', 'superadmin')` and `sameCollege`.

### 6. HOST-01: Comprehensive Hostel Domain Model Extension (P2)
- **Targets**:
  - `vishva erp/backend/models/Hostel.js` (Updated)
  - `vishva erp/backend/controllers/logisticsController.js` (Updated)
  - `vishva erp/backend/routes/hostel.js` (Updated)
- **Changes**:
  - Extended domain model with Mongoose schemas for:
    - `Bed` (tracking individual bed occupancy, status, maintenance).
    - `HostelApplication` (student hostel admission requests, preferences, admin review & status tracking).
    - `HostelOutpass` (student leave requests, warden approvals, QR/code verification, exit/entry timestamps).
    - `HostelVisitor` (visitor logging, student relation, pass issuance).
  - Added controller actions: `applyHostelAdmission`, `getHostelApplications`, `reviewHostelApplication`, `requestHostelOutpass`, `getHostelOutpasses`, `reviewHostelOutpass`.
  - Mounted routes on `/api/hostel/applications` and `/api/hostel/outpass`.

### 7. Verification & Quality Assurance
- Created comprehensive regression suite: `vishva erp/tests/phase2_verification.test.js` (11 tests, 100% passing).
- Verified full security test suite: `npm --prefix "vishva erp" run test:security` (74 tests across 3 suites, 100% passing).
- Syntax validated all modified files with `node -c`.
- **Status**: Phase 2 implementation complete.

## [Phase 3: Final Delivery & Complete Architecture Specifications] — 2026-12-01

### 1. Dynamic Mess Menu Implementation (FUNC-MOB-002)
- Added `MessMenu` Mongoose model to `vishva erp/backend/models/Hostel.js`.
- Implemented `GET /api/hostels/mess-menu` and `PUT /api/hostels/mess-menu` in `vishva erp/backend/controllers/logisticsController.js` and `routes/hostel.js`.
- Added database-backed `GET /hostel/mess-menu` and `PUT /hostel/mess-menu` in `vishva erp app/backend/src/routes/campus.js`, resolving client-side hardcoding with institution-configurable dining schedules.

### 2. Complete 20-File Mandatory Architecture Documentation Suite
Authored and published all required specifications matching actual source code:
1. `SYSTEM_ARCHITECTURE.md`: High-level system topology and target reference models.
2. `ACTUAL_ARCHITECTURE.md`: Grounded as-is architecture across dual Render backends and Atlas data paths.
3. `ARCHITECTURE_GAP_ANALYSIS.md`: Exhaustive delta between target specifications and current reality.
4. `DATABASE_SCHEMA.md`: Complete entity-relationship diagrams, collection definitions, and field types.
5. `API_DOCUMENTATION.md`: Endpoint contracts, authentication requirements, and payload schemas.
6. `ROLE_PERMISSION_MATRIX.md`: 5-tier RBAC matrix across all functional domains.
7. `AUTHENTICATION_AND_RBAC.md`: JWT issuance, `tokenVersion` session revocation, and middleware perimeters.
8. `MULTI_TENANT_SECURITY.md`: Fail-closed tenant boundaries and IDOR prevention models.
9. `ATTENDANCE_DESIGN.md`: GPS geofence calculations, QR token lifecycle, and audit logs.
10. `HOSTEL_MANAGEMENT_DESIGN.md`: Bed-level inventory, outpasses, visitors, and concurrency guards.
11. `AI_INTEGRATION.md`: Multi-provider LLM failover (Gemini, OpenAI, heuristics) and PII redaction.
12. `PAYMENT_FLOWS.md`: Strict separation of platform subscription billing from college fee ledgers.
13. `LIVE_CLASS_ARCHITECTURE.md`: Jitsi Meet WebRTC integration and room name randomization.
14. `DEPLOYMENT_GUIDE.md`: Vercel Edge, Render services, and Android APK/AAB build instructions.
15. `ENVIRONMENT_VARIABLES.md`: Complete registry of required secrets (names and purposes only).
16. `DATABASE_MIGRATION_GUIDE.md`: Idempotent index scripts and semantic bridging strategies.
17. `BACKUP_AND_RECOVERY.md`: MongoDB Atlas 3-node replica sets, oplog continuous backup, and PITR runbooks.
18. `TESTING_REPORT.md`: Comprehensive results across unit, security, and verification test suites.
19. `SECURITY_AUDIT_REPORT.md`: Defense-in-depth security model and closed vulnerability register.
20. `IMPLEMENTATION_CHANGELOG.md`: Chronological log of all architectural phases and deployments.

### 3. Final Verification & Cloud Deployment
- All automated test assertions passing 100% (85/85 assertions).
- Pushed clean branches directly to GitHub `main` on both `VishvaERP` and `Vishva-ERP-App`.
- Render and Vercel continuous deployment pipelines active.

## [Phase 4: Shared MongoDB Atlas Integration & Unified Data Seeding] — 2026-12-01

### 1. Live Atlas Cluster Connectivity
- Configured shared MongoDB Atlas Cluster URI in both repositories:
  - `vishva erp/.env`: `MONGO_URI` pointing to Atlas `Cluster0` (`/test`).
  - `vishva erp app/backend/.env`: `MONGODB_URI` and `MONGODB_DB=test` pointing to Atlas `Cluster0`.
- Added resilient Google Public DNS fallback (`8.8.8.8`, `8.8.4.4`) in `vishva erp app/backend/src/db.js` and `vishva erp/backend/seeder.js` to ensure reliable Node.js SRV resolution on Windows environments.

### 2. Comprehensive College Sample Dataset Seeding
- Executed `seeder.js` against the live Atlas cluster, populating complete multi-tenant sample data:
  - **Institution**: Vishva Institute of Technology (`VIT` / `TECH001`).
  - **Personas (27 Users)**: Super Admin, College Admin, Faculty, Students, Parents, Accountant, Librarian, Warden, Transport Manager.
  - **Academic Hierarchy**: 2 Programs (BTCS, BTEC), 5 Subjects/Courses, 15 Timetable Slots, 4 Classrooms (LH-101, LH-102, CS-Lab-1, EC-Lab-1), Student Course Enrollments.
  - **Attendance**: 42 Verified Attendance Records across classes.
  - **Hostels & Logistics**: 2 Hostels (Kaveri Boys, Ganga Girls), 2 Occupied Rooms, 4 Beds, Applications, Outpasses, Visitors, Dynamic 4-Meal Daily Mess Menus.
  - **Campus Transit**: Route 101 Fleet Bus `KA-01-A-1001`, Stops, Active Student Transit QR Passes.
  - **Finances**: Fee Ledgers, Tuition Bills, and AES-256-GCM Encrypted Razorpay Gateway Configs.
  - **Exam Prep**: Question Banks, MCQs, and 1 Published Practice Quiz.
  - **Campus Services**: Admissions Applications, Student Grievances, Library Volumes.

### 3. Cross-Platform Bidirectional Synchronization
- Web and Mobile applications now read from and write to the same Atlas database without collision:
  - Auth Bridge: Synchronized `password` and `passwordHash` bcrypt hashes across all user documents.
  - Shared Collections: `programs` <-> `courses`, `announcements` <-> `notices`, `mess_menu` <-> `messmenus`, `hostel_allocations` <-> `rooms.occupants`.
  - Automated Atlas verification suite (`tests/verify_atlas_sync.js`) asserts 19 of 19 collection and auth parity checks (100% pass).
  - Mobile API test suite (`npm test` in `vishva erp app/backend`) passes 29 of 29 endpoint tests (100% pass).
  - Web test battery (`npm test` in `vishva erp`) passes 79 of 79 assertions (100% pass).
  - Total Verified Assertions: 127 of 127 passed (100%).
