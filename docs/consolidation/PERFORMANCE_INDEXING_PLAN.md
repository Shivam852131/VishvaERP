# PERFORMANCE & INDEXING PLAN — Central Backend

**Phase 17 deliverable** · Generated: 2026-12-04 · Status: **IMPLEMENTED IN `01_indexes.js` & MEASURED** (see [PERFORMANCE_AND_SCALING_REPORT.md](PERFORMANCE_AND_SCALING_REPORT.md) for 25-VU `k6` results and index inventory).

Grounding: `backend/config/db.js` (pool 20, autoIndex off in prod),
`backend/models/*` declared indexes, Android `src/db.js` `INDEX_DEFS` (~250 entries,
boot-created), `.populate()` chains across website controllers, `superAdminController`
`.limit(10000)` export, dual-pool topology (Phase 8 §2).

---

## 1. Performance objectives (measured on staging — Phase 15)

| Metric | Target | Rationale |
|---|---|---|
| API p95 latency (read lists ≤100 rows) | < 300 ms | interactive ERP feel |
| API p95 (auth, single-doc read/write) | < 150 ms | every screen depends on these |
| Attendance roll submit (per student) | < 250 ms | classroom burst traffic (30 students × submit) |
| Fee payment confirm (incl. Razorpay round-trip, server part) | < 500 ms | money-path UX |
| Socket event delivery (in-tenant) | < 100 ms p95 | realtime |
| Error rate (5xx) under pilot load | < 0.1% | stability |
| Mongo connection utilization | < 70% of pool | headroom before Phase 18 scaling |

Targets are **goals for the pilot measurement pass**, not claims of current behavior —
current latency is UNVERIFIED (no load test run in any prior phase).

## 2. Measurement methodology (before optimization)

1. **Index inventory** (Phase 8 §5 step 1): `listIndexes()` dump of the staging restore →
   diff against target set (website declared ∪ android `INDEX_DEFS`) → gap/extra/conflict
   report. This is the factual base; nothing is created before this report exists.
2. **Query profiling:** enable `mongodb.slowms` (e.g., 100 ms) on staging; capture a
   24-hour slow-query log during P0 dogfood; classify hits by collection.
3. **explain() the top 20:** `executionStats` for each — record `totalDocsExamined` vs
   `nReturned`, `totalKeysExamined`, stage (`COLLSCAN` = index gap, `IXSCAN` +
   high `docsExamined` = selectivity problem).
4. **Load test (staging):** k6/autocannon scripts for the 5 workloads below; run per
   wave-promotion and before cutover. Numbers attached to `PERF_BASELINE.md`.
5. **Regression gate:** p95 of any endpoint may not regress >20% vs baseline when a wave
   ships (CI perf smoke on staging, Phase 20).

**Load workloads:** (a) mixed authenticated dashboard traffic, (b) attendance burst,
(c) fee list + payment confirm loop (test mode), (d) socket fan-out (100 connections,
college-room broadcast), (e) export/CSV generation (worst case).

## 3. Index strategy (execution rules)

**Target index set = union, reconciled** (details Phase 8 §5):

| Rule | Detail |
|---|---|
| Never blind-create on prod | created via reviewed migration script (Phase 14 S2) after duplicate-data report — unique indexes **fail on duplicates**, so detection precedes creation |
| Tenant-first compounds | every tenant query index leads with `collegeId` (matches `sameCollege`/`collegeFilter` usage) |
| Known gaps to verify/create | `attendance_roll_entries {sessionId, studentId}` unique (android upserts assume it, undeclared); `users` email unique on android-created rows; notification `{userId, readAt}` (list + unread-count); fees `{collegeId, status}`, `{studentId, status}` |
| Known conflicts to resolve | website `Attendance` unique 4-key vs android session model (keep both — different collections post-consolidation); `receiptNo` sparse uniqueness (both sides) |
| No drops in this phase | android `INDEX_DEFS` entries and website schema indexes are **kept** until a post-consolidation unused-index report (from §2 profiling) proves redundancy; drops are a Phase 18+ owner-approved action |
| `autoIndex` stays **off** in production | index DDL has one owner: the migration script (Phase 8 §5 rule 5) |

## 4. Query-shape optimization rules (applied as modules are touched)

1. **`lean()` on list/read-heavy endpoints** (attendance lists, fee lists, dashboards,
   reports) — documents only, no Mongoose document overhead. Apply during Wave work, not
   as a mass rewrite.
2. **`populate()` budgets:** the website chains 2–3 `populate()`s on list endpoints
   (e.g., `assignmentController.js:217-219`). Rules: ≤2 levels; selected fields only
   (already the pattern ✅); for list endpoints prefer one `$lookup`-free approach —
   populate on `limit`ed pages only; flag any endpoint that populates **unbounded**
   results for conversion to paged reads.
3. **Pagination mandatory on collections that can exceed 200 docs** (attendance, fees,
   notifications, audit, exam attempts). Canonical pagination from Phase 10 §2 —
   unpaginated endpoints found in profiling get a `limit` cap (default 100, max 500)
   with a documented response for legacy clients (they already receive arrays today only
   where datasets are small — verify per endpoint, don't silently truncate: cap +
   `meta.truncated: true` on canonical).
4. **Count strategy:** `countDocuments(filter)` on hot lists replaced by estimated
   counts where exactness isn't required (dashboard badges) — after profiling proves
   `countDocuments` is a hotspot (mongoose advisory: `countDocuments` executes the
   filter — the SEC-04 advisory class).
5. **Write batching:** attendance batch-upload (android) and bulk fee assignment
   (website) use `bulkWrite` where currently looping `insertOne`/`updateOne` — verify
   per endpoint during its wave; loop-with-await over N students is the known N+1 write
   pattern to check.
6. **Export endpoints** (`superAdminController.js:799` reads up to 10 000 docs):
   stream with cursors (`cursor()`) instead of `.toArray()` memory loads; keep the
   10 000 cap until streaming is proven.
7. **Projection discipline:** never `find()` full docs on list endpoints — explicit
   `.select()` of needed fields (some endpoints already do ✅; profiling will name the
   rest).

## 5. Connection & process resources

| Item | Current | Plan |
|---|---|---|
| Mongoose pool | 20 (env-tunable) | keep 20 at pilot; raise only with §2 utilization evidence; **never** copy android's 100 while both services run (Phase 8 §2) |
| Android standby pool | 100 | unchanged (invariant I8) — counted in Atlas connection budget during T1 (Phase 18 owner check) |
| Body limits | website 2 MB / android 10 MB | canonical: keep per-route limits; bulk import routes get explicit 10 MB, default 2 MB |
| Compression | both ✅ (level 6, threshold 1 KB) | keep |
| Static/uploads | website serves `/uploads` from disk (Render 1 GB disk) | unchanged; heavy assets remain Cloudinary on android paths |
| PM2 `instances:'max'` | website (D-14 job duplication risk) | single instance for canonical until Phase 18; cron singleton guard required first |

## 6. Caching (deliberately minimal)

- **No new cache layer in this phase.** MongoDB is the single source of truth; adding
  Redis for cache (before Phase 18's lockout/socket-adapter needs it) would create a
  second consistency surface during consolidation.
- Allowed micro-caches (in-process, TTL ≤60 s, tenant-keyed, invalidated on write):
  static-ish reads — platform settings, plans, college branding, config routes. Adopt
  only if profiling shows them hot.
- HTTP caching: keep website's static asset caching; API responses stay `no-store`
  (auth-sensitive).
- Client-side: website service-worker must **not** cache API responses (Phase 16 §6
  verification item).

## 7. Realtime & cron performance (handoff detail for Phase 18)

- Socket: single instance at pilot; `socket.io` Redis adapter only when >1 instance is
  proven necessary (cross-instance rooms: `college:` broadcasts break without it).
- Cron: website's 3 job files (late-fees, quizzes, notifications) — singleton guard
  (leader lock or `instances:1`) before any scale-out; job runtime budget <60 s to
  avoid overlap (existing overlap behavior UNVERIFIED — measure in P0).
- Long exports/emails run off the request path (queue or `setImmediate` + job) — the
  website already has a jobs dir; adopt for anything >2 s observed in profiling.

## 8. Honest reporting rule

All numbers in `PERF_BASELINE.md` must come from executed runs (script, date, dataset
size, results). Targets in §1 without measurements stay labeled **UNVERIFIED** — no
performance claim enters any document (changelog, README, CI) without a recorded run.

## 9. UNVERIFIED

- Current production/staging latency and slow-query profile (no runs yet).
- Actual existing indexes on the shared database (report pending §2.1).
- Whether `populate` chains or unbounded `find`s dominate (candidates listed, unproven).
- Atlas tier IOPS/throughput limits (owner).
- Export memory behavior at the 10 000-doc cap.
- Cron job durations/overlap at runtime.

**Phase 17 gate:** ✅ objectives · measurement methodology (index dump, slow queries,
explain, load tests) · index reconciliation rules with known gaps/conflicts · query-shape
rules (lean/populate/pagination/bulkWrite/streaming) · pooling & caching policy ·
realtime/cron handoffs · no unmeasured claims.
