# DATABASE COMPATIBILITY MATRIX — Vishva ERP

**Phase 5 deliverable** · Generated: 2026-12-04 · Status: COMPLETE (source-level schema comparison; no data touched)

Sources: website Mongoose models (`vishva erp/backend/models/*.js`, 49 files / 68 models),
Android native-driver shapes (recovered from `backend/src/routes|services` insert/update calls,
94 collections — see `ANDROID_COLLECTIONS.csv`), and the existing sync bridge
(`vishva erp/backend/services/crossPlatformSync.js`).

> ⚠️ **Architectural discovery:** a **web→mobile sync bridge already exists** and both
> backends appear designed to **share one MongoDB**. The bridge mirrors 6 domains with
> field renames (§3). It does **not** cover fees, attendance, users, exams — where the
> sharpest conflicts are (§4). This materially changes the migration starting point.

---

## 1. Domain A — User Identity (field-level)

### 1.1 Side-by-side

| Field | Website `users` (mongoose `User`) | Android `users` (native) | Relationship | Transformation rule | Risk |
|---|---|---|---|---|---|
| `_id` | ObjectId | ObjectId | same | **preserve both**; explicit identity mapping table | high if merged blindly |
| `name` | String required | String | same | — | none |
| `email` | String required **unique** lowercase | String lowercase (lookup key, unique by app logic) | same | keep website unique index; Android must adopt it | low |
| `password` | String (legacy plaintext-capable; `select` shown) | — (Android reads `passwordHash \|\| password`) | website-only | **keep both fields during transition**; website `matchPassword` already migrates plaintext→bcrypt on login | high if dropped |
| `passwordHash` | String `select:false` | String (bcrypt) | same | bcrypt `$2a$/$2b$` compatible across bcryptjs/bcrypt — **no rehash needed** | none |
| `role` | enum of **11**: `superadmin, super_admin, collegeAdmin, college_admin, faculty, student, parent, accountant, librarian, warden, transport` | free string; `ROLE_ALIASES` normalizes `collegeAdmin→college_admin`, `superadmin→super_admin`; guards expect snake_case | renamed/aliased | canonical = snake_case; accept camelCase in enum + normalize at guard (Android pattern); preserve `accountant/librarian/warden/transport` values | **high** — wrong normalization = privilege bugs (Android fixed one already) |
| `status` | enum `active/suspended/inactive` default active | `'active'` string | same-ish | unify enum; Android also sets `isActive` bool | low |
| `isActive` | Boolean default true | Boolean (set on register) | same | keep both during transition | low |
| `collegeId` | ObjectId ref College, **default null** | ObjectId (register can create fallback college!) | same field, different null-handling | **fail-closed tenant rule**: null collegeId must never mean "all tenants" (Android `collegeFilter` fixed this; website default null = risk) | **high** |
| `phone` | String | String | same | — | none |
| `department` | String | String | same | — | none |
| `rollNo` | String (website student id) | — (Android uses `studentCode`) | renamed | map `rollNo ⇄ studentCode` (verify semantics: website `enrollmentNo` also exists) | medium |
| `studentCode` | — | String (`VIT-####` generated) | android-only | keep; website has no equivalent | low |
| `enrollmentNo` | String | — | website-only | keep | low |
| `semester` | Number | — (Android has `year`) | different concepts | do NOT map semester⇄year blindly | medium |
| `year` | — | Number | android-only | keep | low |
| `cgpa` | — | Number(null) | android-only | keep | low |
| `parentId` | ObjectId ref User | ObjectId (set on parent creation) | same | parent↔student relationship — must be validated server-side both directions | medium |
| `children` | [ObjectId ref User] | — (derived query `parentId`) | website denormalized vs android derived | keep website array as cache; source of truth = `parentId` | medium |
| `section` | String | — | website-only | keep | low |
| `designation`, `subjects[]` | faculty fields | — | website-only | keep | low |
| `deviceTokens[]` | embedded array (web/android/ios) | — (FCM declared but unused — Phase 2) | website-only | keep | low |
| `trustedDevices[]` | embedded (fingerprint, expiry) | — | website-only | keep | low |
| `isEmailVerified`, `twoFactorEnabled/Secret`, `googleId` | present | `googleId` set on Google signup (verify) | partial | keep website fields | low |
| `resetPasswordToken/Expire` | SHA-256 hashed (per Phase 1) | — (OTP flow instead) | website-only | keep | low |
| `tokenVersion` | Number default 0 | Number (revocation) | **same** | keep — already compatible | none |
| `mustChangePassword` | — | Boolean | android-only | keep | low |
| `college` (denormalized name) | — | String | android-only | keep as cache; `collegeId` is authoritative | low |
| `createdAt/updatedAt` | Date (mongoose timestamps) | **ISO strings** | type conflict | standardize on Date; convert strings on migration | medium |
| `lastLogin` | Date | ISO string (set at login) | type conflict | same | low |

### 1.2 Identity merge rule (non-negotiable)
Accounts are **never** merged on email alone. Merge requires: same email + same `collegeId`
+ explicit identity-mapping approval (owner sign-off per batch), or an admin-run mapping
tool writing to the migration ledger. Unmatched records → quarantine report.

### 1.3 Indexes
- Website: `email` unique ✅, `googleId` sparse ✅.
- Android: unique-by-app-logic on email (no declared index recovered — **create unique index on migration**).
- Target: `users: { email: 1 }` unique (global) or `{ collegeId: 1, email: 1 }` if tenant-scoped emails are ever needed (decide in Phase 6; default = global unique, matching website).

---

## 2. Domain B — Academic Hierarchy

**Website has NO models** for sessions/programs/branches/semesters/sections/enrollments
(49 model files verified). **Android owns the hierarchy.** Therefore the canonical schema
**adopts Android's collections**, and website loses nothing.

Canonical proposal (matches master plan):
`College → AcademicSession → Program → Branch → Semester → Section → Subject → FacultyAssignment → StudentEnrollment`

| Level | Android collection | Key fields (recovered) | Website equivalent | Action |
|---|---|---|---|---|
| College | `colleges` | name, code, createdAt (website also has full College model) | `colleges` (mongoose) | reconcile field sets — Phase 5b |
| Academic session | `academic_sessions` (academic-structure.js CRUD) | collegeId, name/code, active flag | **none** | adopt android |
| Program | `programs` (+ mirrored from website `programs` via sync bridge) | collegeId, name, code, department, duration, totalSemesters, isActive | website writes via `crossPlatformSync.syncProgramToMobile` (source: `Course.js` hook) | adopt android shape; keep website hook until central backend replaces it |
| Branch | `branches` | collegeId, programId, name, code | none | adopt android |
| Semester | embedded in sessions/programs (`totalSemesters`) | — | none | adopt; dedicated collection optional |
| Section | `sections` | collegeId, programId, name | none | adopt android |
| Subject | website `subjects` → mirrored to android `courses` (bridge renames!) | collegeId, code, name, semester(String!), credits, facultyId, type, isActive, programId | mongoose `Subject` (source of truth today) | **conflict**: website `subjects` vs android `courses` — bridge maps subject→`courses`. Canonical: one collection; keep alias during transition |
| Course (android concept) | `courses` | receives BOTH android course writes and website subject mirrors — **collision risk** (website subject code vs android course code in same collection) | — | **must be proven**: whether website `subjects` and android `courses` are the same entities in production (UNVERIFIED) |
| Faculty assignment | `academic/assignments` endpoints | see §5 parity | website `academics/assignments` (coursework semantics?) | semantic disambiguation required (Phase 3 §5.5) |
| Enrollment | `course_enrollments` | studentId, courseId (+ promote endpoint) | none | adopt android |

**Data-loss risk:** LOW for hierarchy (website lacks these entities) but **MEDIUM for subjects/courses** because both sides write into `courses` with different meanings today.

---

## 3. Domain C — The Existing Sync Bridge (evidence)

`backend/services/crossPlatformSync.js` (website) — one-way **web→mobile mirror** with upserts:

| Handler | Website source (hook) | Target collection | Field renames |
|---|---|---|---|
| `syncHostelAllocationToMobile` | `logisticsController` | `hostel_allocations` | `roomNumber→room`, `bedNumber→bed`, adds `status/startDate` |
| `syncHostelDeallocationToMobile` | `logisticsController` | `hostel_allocations` | sets `status: inactive`, `endDate` |
| `syncProgramToMobile` | `Course.js` post-save | `programs` | preserves `_id` |
| `syncSubjectToMobile` | `Subject.js` post-save | **`courses`** | `courseId→programId`, `semester→String`, adds `type/isActive` |
| `syncTimetableToMobile` | `Timetable.js` post-save | `timetable_slots` | `subjectId→courseId`, `courseId→programId`, drops website-only fields |
| `syncNoticeToMobile` | `Notice.js` post-save | **`announcements`** | `content→body`, `targetRoles→audience`, `createdBy→createdById` |
| `syncLiveSessionToMobile` | (exported; hook caller UNVERIFIED) | `live_sessions` | `subjectId→courseId`, adds `roomName/scheduledAt` |

**Characteristics:** upsert keyed on natural keys (collegeId+code / collegeId+studentId /
_id) — idempotent-ish ✅; **errors swallowed with `console.warn`** ⚠️ (silent divergence);
one-way only (mobile writes to these collections are NOT mirrored back to website models) ⚠️;
covered by a test asserting exports exist (`tests/college_lifecycle_e2e.test.js:252`) but
**correctness UNVERIFIED** (Phase 1 open item).

**Migration implication:** these 6 mirrors are the *de facto* compatibility layer. The
central backend must either (a) adopt the merged shapes and delete the bridge, or (b) keep
the bridge until both frontends migrate — with reconciliation, not silent warns.

---

## 4. Domain D — Attendance (field-level)

| Aspect | Website `attendance` | Android (4 collections) | Target canonical |
|---|---|---|---|
| Structure | **flat per-day row** | **session → roll entry → record → audit** | session-based (matches master plan) |
| Collections | `attendance` | `attendance_sessions`, `attendance_roll_entries`, `attendance_records`, `attendance_audit_log` | `attendance_sessions`, `attendance_student_records`, `attendance_evidence`, `attendance_corrections`, `attendance_audit` |
| Key fields | collegeId*, studentId*, subjectId*, date*, status(enum 4), remarks, source, verificationMethod, excuse*, timetableId, classroomId, firstSeen/lastSeen/leftAt, confidence, correctedBy/correctedAt/previousStatus | session: courseId, facultyId, date, status; roll: sessionId+studentId, checkInTime, method, status, location, verified; record: studentId+courseId+sessionId, status, date, method; audit: correction rows | union of both |
| Uniqueness | **unique `{collegeId, studentId, subjectId, date}`** ✅ | roll entry unique by `{sessionId, studentId}` (findOne-then-upsert pattern; index **not declared — verify/create**) | unique `{collegeId, sessionId, studentId}` for records |
| Verification evidence | embedded fields (confidence, seen-times, method) | `location`, `verified`, `method` on roll entry; `face_profiles` separate | separate `attendance_evidence` subcollection/doc |
| Correction history | embedded `correctedBy/At/previousStatus` (single-step!) | `attendance_audit_log` (append) | append-only corrections — **website's single-step overwrite loses history → migrate by copying existing correctedBy/At into audit docs** |
| GPS/QR/face | source enum `smart-location/face-id/qr-code/live-class` | method field + face_profiles + blink-report | keep evidence per method |
| Money of risk | **HIGH**: two coexisting models; website unique index vs android session model would collide if merged into one collection naively | | migration must map website rows → (subjectId→courseId, date→session date+synthetic session where none exists, **or** keep flat rows readable via adapter until sessions exist) |

**Rule:** no existing attendance rows deleted; website rows preserved as-is initially and
exposed through the session API only where a real session exists — otherwise keep the flat
read path (documented adapter), never fabricate sessions silently.

---

## 5. Domain E — Fees & Payments (field-level) — **HIGHEST-RISK CONFLICT**

**Both sides write a collection named `fees` with different field names:**

| Field | Website `fees` (Fee.js) | Android `fees` (fees.js) | Risk |
|---|---|---|---|
| owner ref | **`studentId`** ObjectId | **`userId`** ObjectId | **critical** — same doc, two owner fields |
| type | **`feeType`** enum(10) | **`type`** free string | critical rename |
| amount | Number (₹, decimal semantics — verify) | Number | verify minor-vs-major units (Phase 5b) |
| dueDate | Date | (from body, type UNVERIFIED) | type drift |
| status | enum 6 incl. `cancelled` | `'pending'`… (verify enum) | enum drift |
| installments | embedded `installments[]` (14 subfields incl. razorpay ids, lateFee) | **none** | website-only feature inside shared collection |
| discounts | embedded (type/value/amount/reason/scholarship) | none | website-only |
| late fees | embedded (perDay/cap/enabled/total) | none | website-only |
| payment history | embedded `paymentHistory[]` | separate `fee_payments` + `payment_receipts` | **structural split** |
| receipt | `receiptNo` unique sparse (string on fee) | `receiptId` ref → `payment_receipts` docs | structural split |
| refs | `feeStructureId` | — | website-only |
| timestamps | Date | ISO string `createdAt` | type drift |

**Other payment collections:**
- Website: `Payment` model, `PaymentConfig` (platform keys), `Subscription` (platform), `PlatformSetting`.
- Android: `payments` (college-payments), `fee_payments`, `payment_receipts`, `payment_configs` (per-college, AES-256-GCM), webhook events (verify collection name), `subscriptions` (platform).
- **Platform subscription vs college fee data** already separated on both sides ✅ — preserve.

**Target canonical (master plan alignment):** `fee_structures`, `student_fee_accounts`,
`fee_invoices` (= website `fees` concept), `fee_installments`, `fee_discounts`,
`payment_transactions`, `receipts`, `payment_configs`, `webhook_events`.
**Money:** new calculations in integer minor units (paise) with explicit conversion of
existing `amount` values — **only after verifying current representations are rupees
(UNVERIFIED)**; never convert in place without ledger + rollback.

**Data-loss risk: HIGH.** Rules: no overwrite of `paymentHistory`/`fee_payments`/
`payment_receipts`; keep both `studentId` and `userId` fields during transition (dual-read);
receipt numbers preserved exactly.

---

## 6. Domain F — Other Modules (collection-level)

| Module | Website collections (models) | Android collections | Compatibility | Action |
|---|---|---|---|---|
| Colleges | `College` (full) | `colleges` (name/code minimal + website mirror) | Partial | merge field sets; website authoritative for profile, android keeps cache fields |
| Exams | `Exam`, `ExamTemplate` | `exams`, `generated_exams`, `exam-prep_*` | Partial | union; verify field names Phase 5b |
| Question bank | `QuestionBank` | `question_bank` | Partial | rename collision — single canonical `question_banks` |
| Quizzes | `Quiz`, `QuizAttempt`, `QuestionBookmark` | exam-prep quiz/attempt collections | **Incompatible** (two products) | keep both namespaces until product decision |
| Results | `Result` | `results` (me/transcript reads) | Partial | field mapping Phase 5b |
| Assignments | `Assignment` | `assignments`, `submissions` (+ academic/assignments) | Compatible-ish | verify field parity |
| Hostel | `Hostel, Room, Bed, HostelApplication, HostelOutpass, HostelVisitor, MessMenu` (7 models) | `hostels`, `hostel_allocations`, `mess_menu`, outpass? | Partial + bridge | bridge covers allocations only; rooms/beds/outpass mapping needed |
| Library | `Library` (Book+Issue models) | `library` books/issues (`all-issues`, `my-issues`) | Partial | field mapping |
| Transport | `Transport` (Route) | `transport_routes`, enrollments | Partial | bridge none — mapping needed |
| Live classes | `LiveClassSession` | `live_sessions` (bridged ✅) | Bridged | keep bridge semantics |
| Notices | `Notice` | `announcements` (bridged ✅) | Bridged | keep |
| Timetable | `Timetable` | `timetable_slots` (bridged ✅) + `schedules` | Bridged + android-only `schedules` | mapping needed for schedules |
| Notifications | `Notice`-adjacent + `ParentNotificationPreference` | `notifications` (android inserts directly) | Partial | website notifications router vs android `notifications` collection — verify shared vs distinct |
| Chat | `Communication` | chat collections (users/messages) | Incompatible mounts | field mapping required |
| AI | (stateless) | `ai_sessions`, `ai_messages`, `study_plans` | android-only persistence | adopt android |
| Uploads | `Upload` (url, uploadedBy, +collegeId?) | upload guard metadata | Partial | tenant folder scoping unify |
| Alumni | `Alumni` +3 models | none | website-only | keep |
| Placements | `Placement`, `PlacementDrive` (+2 more) | `placement_*` (drives/applications) | Partial | union; companies/jobs website-only |
| Inventory | `Inventory` | `assets` (+maintenance) | **Different collections** | map `inventory⇄assets` field-by-field (Phase 5b) or keep both with alias |
| Visitors | `Visitor` | `visitors` (+ separate `gatepass` module collections) | Partial | distinguish visitor gate-passes vs student gate-passes |
| Feedback/Grievance | `Feedback`, `Grievance` | `grievances` | Partial | website feedback separate; map |
| Leave | `Leave` | attendance `leave_requests` (inside attendance collections) | **Incompatible** | adopt website `Leave`; migrate android leave-requests |
| Audit | `AuditLog` | `audit_logs` (admin-audit) | Partial | append-only merge |
| Skills/Career/Mentorship | `Mentorship`, `SkillAssessment` (website) | `skills_*`, `mentorship_*` (richer) | Partial | android richer — verify website usage before mapping |
| Canteen/Localshare/Gatepass/Admission/Announcements/Schedules | none | `canteen_*`, `localshare_*`, `gatepasses`, `admission_applications`, `announcements`, `schedules` | android-only | adopt as-is |
| Campus IoT/Energy | `CampusResource`, `CampusSensor`, `EnergyLog` | `campus` resources/sensors (android campus.js) | Partial | mapping needed |
| Subscriptions (platform) | `Subscription`, `PlatformSetting` | `subscriptions` | Partial | **keep strictly separate from college fees** |
| OTP | `OTP` model | in-memory otpStore (no collection) | website-only persistence | adopt website; android moves off memory (SEC-13) |

Full per-collection file references: `ANDROID_COLLECTIONS.csv` (94 rows), `WEBSITE_MODELS.csv` (49 rows/68 models).

---

## 7. Data-Loss Risk Register (high/medium only)

| # | Risk | Why | Mitigation |
|---|---|---|---|
| R1 | **`fees` dual-shape collision** | same collection, `studentId/feeType` vs `userId/type` | dual-read adapter; never bulk-rewrite; per-doc mapping ledger |
| R2 | Attendance model merge | flat unique-index rows vs session model | keep flat rows; adapter reads; no session fabrication |
| R3 | Role-string normalization | 11-value enum vs snake_case canonical | alias guard everywhere; keep raw stored value |
| R4 | `courses` semantic collision | website subjects mirrored into android `courses` alongside android courses | verify production contents before any merge; quarantine ambiguous |
| R5 | ISO-string vs Date timestamps | mixed types across same collections | convert with backup + ledger; never in-place without dry-run |
| R6 | Single-step website corrections | embedded `correctedBy/At` overwrite | pre-copy into append-only audit docs |
| R7 | Sync bridge silent divergence | `console.warn` swallowed errors | reconciliation job before bridge removal |
| R8 | Null `collegeId` semantics | website default null; fail-open danger | fail-closed tenant resolver; quarantine null-college rows |
| R9 | Money representation | decimal vs possible minor units | verify; explicit conversion plan; no in-place rewrite |
| R10 | Receipt numbers | unique sparse (web) vs receipt docs (android) | preserve exact strings; no regeneration |

---

## 8. Canonical Target Schema (summary)

- **Hierarchy:** adopt Android's collections (website lacks them), preserving ObjectIds.
- **Attendance:** session / student record / evidence / correction history / audit history as separate collections (master-plan aligned ≈ Android's 4-collection shape + website evidence fields).
- **Fees:** split into structure / account / invoice / installment / discount / transaction / receipt / config / webhook event; dual fields (`studentId`+`userId`) kept during transition; platform subscriptions separate.
- **Identity:** one `users` with canonical snake_case roles + aliases, global unique email, `tokenVersion`, explicit identity-mapping ledger for any cross-side duplicates.
- **Indexes to create/verify on migration:** `users.email` unique, `attendance_records {collegeId,sessionId,studentId}` unique, `fees` owner+status, tenant prefixes on every collection (`collegeId` first compound key) — all verified against actual existing indexes before creation (never blind `createIndex` on prod).

## 9. Quarantine Categories (migration must NOT guess)

1. `collegeId: null` rows (website default) — owner must assign tenant.
2. Duplicate emails across sides without approved identity mapping.
3. `courses` rows of ambiguous provenance (subject-mirror vs native course).
4. Fee rows with only `userId` or only `studentId` — dual-write verification needed.
5. Attendance rows where `subjectId` no longer resolves.
6. ISO-string timestamps failing Date parse.
7. Roles outside the canonical set (`accountant/librarian/warden/transport`) — keep, flag for RBAC decision.

## 10. UNVERIFIED

- Whether both production deployments currently point at the **same Atlas cluster/DB** (strongly suggested by bridge + shared-collection design + git history "atlas verification"; requires owner confirmation — env values not read).
- Money units (rupees vs paise) on both sides.
- Existing production indexes actually built (mongoose `autoIndex` setting vs Android explicit `createIndex` calls not found).
- Field-level parity for domains marked "Phase 5b" (exams, results, library, transport, placements, inventory, campus, feedback).
- Correctness of `crossPlatformSync` at runtime (static read only; its test asserts exports, not behavior).

**Phase 5 gate:** ✅ identity/academics/attendance/fees compared field-by-field · other domains compared collection-level with explicit Phase 5b list · risk register + quarantine rules defined · sync bridge documented as existing compatibility layer.
