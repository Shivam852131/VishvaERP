# DATABASE ACCESS STRATEGY — Central Backend

**Phase 8 deliverable** · Generated: 2026-12-04 · Status: STRATEGY (no code changed)

Decides **how** the canonical backend (Phase 6/7) reads and writes the single shared
MongoDB, so both frontends keep working while two very different access styles
(Mongoose ODM vs native driver) are converged into one.

---

## 1. Decision: Mongoose ODM is the single data-access layer

> All canonical-backend data access goes through **Mongoose models**. Raw
> `db.collection()` access is permitted only in three sanctioned places (§4).
> The Android native-driver layer is **not** imported; Android routes are re-expressed
> against Mongoose models when their features are migrated (Phase 11).

**Why (evidence-based):**
- The website repo already carries **68 validated models** with enums, refs, defaults
  and declared unique indexes (Phase 5; `WEBSITE_MODELS.csv`) — this is the only
  complete schema documentation either repo has.
- Android's 94 collection shapes are ad-hoc: ISO-string timestamps instead of `Date`,
  few declared indexes (only the `INDEX_DEFS` boot list in `db.js:~240-299`),
  and divergent field names in shared collections (`fees`: `userId/type` vs
  `studentId/feeType` — Phase 5 §5).
- Two live access layers over one database is exactly the failure mode the master
  prompt's "one central backend" rule exists to prevent.
- Mongoose `schema.validate()` gives the canonical service free input validation on
  migrated routes, reducing the Android validation-coverage gap (SEC-15).

**Cost accepted:** Android route handlers must be ported (not copy-pasted). Mitigated by
Phase 5's field mapping tables and Phase 11's per-module parity gates.

## 2. Connection & Pooling (single source of truth)

Adopt the website's `backend/config/db.js` as canonical (it is already the stronger
implementation), with these adjustments:

| Setting | Website today | Android today | Canonical |
|---|---|---|---|
| Client | Mongoose | `MongoClient` | **Mongoose only** |
| maxPoolSize | 20 (env `MONGO_MAX_POOL_SIZE`) | 100 | keep 20 default; **raise via env only after Phase 18 load test** (do not copy 100 blindly — two pools at 100 = 200 connections against Atlas limits) |
| minPoolSize | 2 prod | — | keep |
| autoIndex | **off in production** (`config/db.js:45`) | explicit `createIndexes()` boot list | keep autoIndex off in prod; **indexes managed by reviewed migration scripts** (§5), not by model boot |
| Retries/backoff, ping, masked-URI logging | ✅ present | basic | keep website's |
| DNS override for `+srv` | ✅ (`dns.setServers` 8.8.8.8) | none | keep, but make it opt-in via env — global DNS mutation is a side effect worth flagging |
| Timeouts | serverSelection 10 s / socket 45 s / heartbeat 10 s | defaults | keep |

**Rule:** exactly **one** `mongoose.connect()` per process (existing `connectDB`
idempotence guard kept). The canonical service must never open a second connection
string — both frontends' traffic flows through this one pool.

## 3. Schema Standardization Rules (applied when Android modules are imported)

1. **Types:** store `Date` objects, never ISO strings. Migration converts existing
   ISO strings with backup + ledger (Phase 5 R5).
2. **Tenant key:** every college-scoped model carries `collegeId: ObjectId, required,
   index: true` — mirroring Android's `collegeFilter` fail-closed rule into the schema
   itself. Rows with `collegeId: null` are quarantined, not defaulted (Phase 5 R8).
3. **Roles:** `role` enum = canonical snake_case set + legacy aliases retained in the
   enum so old documents never fail validation (invariant I7).
4. **Owner fields:** during transition, fee documents carry **both** `studentId` and
   `userId` (dual-read, Phase 5 R1); the canonical field is `studentId`.
5. **Timestamps:** Mongoose `timestamps: true` (`createdAt/updatedAt` as Date).
6. **Idempotency:** payment writes use Android's `claimPayment` pattern re-expressed as
   a unique index + upsert (unique `razorpayPaymentId` / webhook event id).
7. **Never `strict: false`.** Every imported collection gets an explicit schema; unknown
   fields in existing documents are surfaced by a pre-migration report, not silently
   dropped (Mongoose `strict` would hide them — the migration dry-run must use
   `strict:false` **read-only** to inventory them first).

## 4. Sanctioned raw-driver access (exactly these)

| Location | Purpose | Guard |
|---|---|---|
| `services/crossPlatformSync.js` (existing) | web→mobile mirror until retired (Phase 14) | upserts only; reconciliation job replaces `console.warn` swallow |
| `controllers/superAdminController.js` DB browser (existing) | superadmin read/aggregate/delete tooling | platform-role only; collection allow-list; delete requires explicit confirm — reviewed during Phase 11 |
| `seeder.js` / migration scripts (existing + Phase 14) | seed & migrate | production guard required (SEC-11 fix), `--dry-run`, ledger |

Anything else needing raw access must add a model instead. This list is closed — new
entries require an architecture note in this document.

## 5. Index Strategy

**Two index sources exist today and must be reconciled, not duplicated:**
- Website: per-model `schema.index(...)` / `unique: true` (verified across models —
  e.g., Attendance unique 4-key, Fee `receiptNo` sparse, Result `{examId, studentId}`,
  Course `{collegeId, code}`).
- Android: boot-time `INDEX_DEFS` batch in `db.js:301-321` (`background: true`,
  `Promise.allSettled`, counts created/failed).

**Plan:**
1. **Inventory phase (before any index change):** dump `db.getCollectionNames()` +
   `listIndexes()` from the shared database into a report (read-only). UNVERIFIED today
   which indexes actually exist in production.
2. Union of both lists = candidate set. Conflicts (different key or uniqueness on the
   same collection) resolved per Phase 5 mapping — e.g., `attendance_roll_entries`
   uniqueness on `{sessionId, studentId}` must be **created** (Android upserts assume it
   but no declaration was found).
3. Index DDL runs through a reviewed migration script with `createIndex` idempotency —
   never via Mongoose autoIndex in production, never blind on prod (Phase 5 §8 rule).
4. Tenant-prefix rule: every compound index used for tenant queries leads with
   `collegeId`.
5. Post-merge, Android's boot `createIndexes()` is dropped from the canonical service
   (migration script owns indexes) — one owner for index DDL.

## 6. Transactions & Write Consistency

- **Evidence:** no `startSession`/`withTransaction` usage found in either backend
  (grep verified; only a false-positive `session:` match in `liveClassController.js:167`).
- Multi-document writes today are best-effort (fee + payment + receipt; attendance
  session + roll + record).
- **Strategy:** adopt Mongoose transactions **only where Phase 12/13 identify
  money-critical or integrity-critical bundles** (fee invoice + installment + payment;
  attendance session → record). Requires a replica set (Atlas ✅ — confirm owner-side,
  Phase 6 §8.1). Elsewhere keep single-document atomicity (`$set`/upsert) — do not add
  transactions wholesale; they cost latency and mask missing idempotency.
- Compensating-action fallback documented per bundle if transactions are unavailable.

## 7. Read Patterns & Serialization

- `.select('-password')`-style sensitive-field exclusion stays mandatory on user reads.
- Population (`ref`) used for refs the API returns; **lean()** on hot list endpoints
  (attendance, fees, dashboards) — adopted during Phase 17 perf work, not preemptively.
- Response serialization happens at the envelope layer (Phase 10), not inside models —
  so one controller can serve the canonical and both legacy dialects (invariant I6).
- Android's `sendPaginated` semantics (page/limit/total) become the canonical
  pagination contract; website's ad-hoc controllers migrate as they are touched.

## 8. What Happens to Each Existing Access Path

| Path | Fate |
|---|---|
| Website Mongoose models (68) | **kept as-is**; extended with android-domain models |
| Website raw access (3 sanctioned) | kept, guarded (§4) |
| Android native-driver route code | **ported module-by-module** to Mongoose (Phase 11 order) |
| Android `db.js` pool + `createIndexes` | not imported; replaced by §2/§5 |
| `crossPlatformSync.js` bridge | kept until Phase 14 reconciliation proves merged schema makes it obsolete, then retired with a deprecation note |
| Android backend (whole service) | unchanged standby until cutover (invariant I8) |

## 9. Risks

| Risk | Mitigation |
|---|---|
| Porting 94 collection shapes to Mongoose silently drops unknown fields | pre-migration `strict:false` read-only inventory (§3.7); quarantine report |
| Double pool pressure during T1 (central + standby Android both connected) | pools are per-service; Atlas connection budget checked in Phase 18; standby scale-to-zero considered at cutover planning |
| Unique-index creation fails on existing duplicate data | duplicate detection report **before** `createIndex`; quarantine, no auto-dedup (Phase 14) |
| autoIndex off + forgotten migration = missing index | index inventory script is a Phase 14 deliverable and a Phase 17 perf gate |
| Validation regressions on ported routes | Phase 19 parity tests per module |

## 10. UNVERIFIED

- Actual production indexes and duplicate data (requires read-only DB access — not
  performed in this phase; no DB connection made).
- Whether both production services share one Atlas cluster (Phase 6 §8.1).
- Presence of a replica set (transaction readiness).
- Real query plans / slow-query profile (Phase 17).

**Phase 8 gate:** ✅ single access layer decided (Mongoose) with sanctioned raw-access
list · connection/pooling spec · schema standardization rules · index reconciliation
plan · transaction policy · per-path disposition defined.
