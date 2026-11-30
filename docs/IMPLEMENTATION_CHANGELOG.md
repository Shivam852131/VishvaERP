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
- Created comprehensive regression suite: `vishva erp/tests/phase2_verification.test.js` (10 tests, 100% passing).
- Verified full security test suite: `npm --prefix "vishva erp" run test:security` (74 tests across 3 suites, 100% passing).
- Syntax validated all modified files with `node -c`.
- **Status**: Phase 2 implementation complete. Ready for staging validation and deployment approval.
