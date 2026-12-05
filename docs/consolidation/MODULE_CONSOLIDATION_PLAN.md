# MODULE CONSOLIDATION PLAN — Central Backend

**Phase 11 deliverable** · Generated: 2026-12-04 · Status: PLAN (execution starts Phase 12+;
no module code changed yet)

Builds on: `API_FEATURE_PARITY_MATRIX.md` (48 modules), `OPENAPI.yaml` (967 ops,
**68 cross-repo path conflicts** — corrected from 55/843-ops; see ledger-seeding
note in `API_CONTRACT.md` §5), `DATABASE_COMPATIBILITY_MATRIX.md` (field maps),
`AUTH_RBAC_CONSOLIDATION.md` (guard stack).

---

## 1. Consolidation Principles

1. **One handler per semantic.** Two handlers for the same resource is the disease;
   dialect adapters (Phase 10 §3) are the cure. Conflict routes are resolved by rule,
   never by "mount both and see".
2. **Parity gate per module:** a module is *done* only when (a) every endpoint from
   both CSVs is reachable on the canonical service with correct guards, (b) contract
   tests for both dialects pass (Phase 19), (c) no feature from §6/§7 of the Phase 3
   matrix is missing.
3. **Security first, features second** (invariant I10): SEC-01…SEC-09 fixes land in
   Wave 0 before any import inherits the holes.
4. **No data rewrites inside waves.** Schema/field migrations happen only in the
   dedicated migration phase (14), with ledger + dry-run.
5. **Each wave is independently deployable and revertible** — the Android service is
   the standing rollback target until cutover (invariant I8).
6. **Conflict-ledger driven:** the 68 same-path conflicts are assigned to waves below;
   a route is not "migrated" until its ledger row has a resolution + test.

## 2. Wave Order & Rationale

```mermaid
flowchart LR
    W0[Wave 0<br/>Foundations<br/>security + envelope] --> W1[Wave 1<br/>Compatible core<br/>+ shared CRUD conflicts]
    W1 --> W2[Wave 2<br/>Hierarchy import<br/>academic structure]
    W2 --> W3[Wave 3<br/>Attendance facade<br/>biggest divergence]
    W3 --> W4[Wave 4<br/>Fees & payments<br/>highest risk]
    W4 --> W5[Wave 5<br/>Partial modules<br/>union contracts]
    W5 --> W6[Wave 6<br/>Incompatible products<br/>quizzes/chat/leave/planner]
    W6 --> W7[Wave 7<br/>Preservation sweep<br/>website-only + android-only]
    W7 --> GATE[Phase 15 staging pilot]
```

Ordering rationale: foundations remove cross-cutting risk before any feature moves;
compatible modules prove the adapter machinery cheaply; hierarchy is website-gap-free
(lowest data risk) so it exercises the import process before attendance/fees; attendance
and fees are sequenced after the machinery is proven because they carry the Phase 5
R1/R2 risks; incompatible products come late because they need *product* decisions, not
just code; preservation sweep is the last correctness check before staging.

## 3. Wave Definitions

### Wave 0 — Foundations (no feature change; gates everything)
| Work item | Evidence source |
|---|---|
| Bearer-only auth (drop cookie/query token); download tickets | SEC-05, SEC-08 |
| `sameCollege` + `collegeFilter` on ai/notifications/notificationPreferences/upload | SEC-07 |
| Strip client `userId` from `POST /notifications` | SEC-01 |
| Socket room authz + origin allowlist (spec Phase 7 §6) | SEC-02, SEC-06 |
| Fail-closed `MASTER_ENCRYPTION_KEY` (retire `deriveKey` fallback) | SEC-03 |
| Envelope middleware + `requestId` + three dialect serializers | Phase 10 §3 |
| `req.isSuperAdmin` + snake_case canonical roles everywhere | Phase 9 §3 |
| Normalized-phone OTP rate limiters; account status dual-check | Phase 9 §5 |
| **Exit gate:** all Phase 4 P0/P1 fixed + regression tests; both legacy dialects byte-compatible (golden-response tests) |

### Wave 1 — Compatible core (prove the machinery)
Modules: **Subjects (reuse), Timetable (reuse), Assignments (reuse)** + shared CRUD
conflicts from the ledger: `auth/login|me|profile|register|send-otp`, `notes` CRUD,
`events` GET, `exams` GET, `upload/image`, `library` subset, `notifications`
(read-all), `payment-config` GET/POST, `visitors` list/create, `mess-menu` GET/PUT.
- **Work:** one handler each + dialect adapters; website's richer variants (clashes,
  ICS) kept; android variants adapted.
- **Conflict rows resolved:** ~20 of 68 (the "same semantics, different envelope" class).
- **Exit gate:** both frontends pass contract tests against canonical for these paths
  *without client changes*; ledger rows closed with rule §5.1/§5.2 of Phase 10.

### Wave 2 — Academic hierarchy (import Android)
- Import: `academic_sessions`, `programs`, `branches`, `sections`,
  `course_enrollments` + promote/subject-assign endpoints as Mongoose models
  (Phase 8 §3 rules), mounted at `/api/v1/academic/*` with `/api/academic/*` alias.
- Reconcile `subjects ⇄ courses` collision (Phase 5 R4): verify provenance, quarantine
  ambiguous rows — **no merge without report**.
- Website `Course.js`/`Subject.js` post-save sync-bridge hooks remain until Wave 7.
- **Exit gate:** website PWA shows hierarchy data it never had (additive), RN hierarchy
  screens pass unchanged; `courses` provenance report attached.

### Wave 3 — Attendance façade (Incompatible → unified)
- Target schema per Phase 5 §4 (session / student record / evidence / correction /
  audit). Website flat rows **kept readable** via adapter; no session fabrication.
- Endpoint façade: website verbs (`mark`, `qr/generate|scan|status`, `live-location`,
  `correct`, `bulk-excuse`, `heatmap`, `export`) + android verbs (`sessions`,
  `checkin`, `daily`, `me`, `batch-upload`, `records/audit`, `certificate`,
  `course-report`, `leave-requests`) over the unified schema.
- Corrections: pre-copy website's single-step `correctedBy/At` into append-only audit
  docs (Phase 5 R6) — done in Wave 3 data step with backup, not in migration phase? →
  **No:** copy happens in Phase 14 migration; Wave 3 only builds read/write paths.
- **Exit gate:** both clients' attendance flows pass; uniqueness `{collegeId, sessionId,
  studentId}` created via reviewed script; zero existing rows modified.

### Wave 4 — Fees & payments (highest risk)
- Union: website structures/installments/discounts/late-fees/analytics + android
  `me/pay/verify/refund/remind/receipts-pdf/settlement`.
- Dual-field docs (`studentId`+`userId`) read path; state machine over one
  `payment_transactions` set; `claimPayment` idempotency + per-college HMAC imported
  (Phase 4 §5 strengths); platform subscriptions kept separate (invariant I9).
- Conflict rows: `GET|POST /fees`, `payment-config`, webhook routes.
- **Exit gate:** money tests (Phase 19 suite) — create→pay→verify→receipt→refund→
  settlement with idempotent replay; **no in-place field rewrites** (Phase 14's job);
  encryption-key inventory attached (SEC-03 owner action).

### Wave 5 — Partial modules (union contracts)
Order within wave (by risk ascending): Feedback/Grievances · Visitors · Inventory⇄Assets ·
Library · Transport · Hostel/Rooms · Placements · Examinations+Question-bank · Results ·
Reports/exports · Uploads · Notifications façade · AI endpoints (with SEC-07 guards) ·
Subscription platform views · Super-admin/College-admin tooling · Live-classes union
(whiteboard/materials/recording **and** Q&A/polls/Meet — existing integrations preserved
until parity proven) · GPS/face/corrections.
- Each module = one ledger batch; field maps from Phase 5 "Phase 5b" list executed here
  (first time they become concrete work).
- **Exit gate per module:** parity CSV row moves to Compatible with test evidence.

### Wave 6 — Incompatible products (need product decisions, then code)
| Product | Decision (recorded) | Approach |
|---|---|---|
| Quizzes vs Exam-prep | **keep both namespaces** (`/quizzes` website product, `/exam-prep` android product) — they are different features, not duplicates | no merge; both mounted; Phase 3 §5.9 |
| Chat `/communications` vs `/chat` | single resource, alias mount + field adapter | one handler |
| Leave HR vs attendance leave-requests | website `Leave` canonical; android leave-requests migrated as leave records | union with type discriminator |
| Study planner stateless vs persisted | android persisted CRUD adopted; website POST becomes create+read | one handler |
- **Exit gate:** product decisions signed off (owner) + both products' screens pass.

### Wave 7 — Preservation sweep
- Verify every Phase 3 §6 website-only feature works on canonical (QR, installments,
  discounts, alumni, cron jobs, ICS, ISBN flows, gate-pass blacklist, campus/energy/
  intelligence, TOTP, broadcasts, DB browser, notes social).
- Verify every Phase 3 §7 android-only feature works (hierarchy, sessions, blink-report,
  exam-prep, admin payment views, refunds, settlement, canteen, localshare, gatepass,
  skills, admissions, announcements, schedules, Meet/Sheets, WhatsApp broadcast).
- Retire `crossPlatformSync` **only if** Wave 2–6 merged schema makes it redundant and
  a reconciliation report shows zero divergence (Phase 5 R7) — otherwise keep + fix warns.
- **Exit gate:** parity matrix regenerated from live route table: 0 modules missing;
  open a defect for every deliberate difference.

## 4. Conflict Ledger Assignment (68 routes)

> Counts below are the **actual seeded counts** in `CONSOLIDATION_LEDGER.csv`
> (corrected from the original ~55 estimate — the 13-row delta is the
> generator first-prefix bug documented in `API_CONTRACT.md` §5; all 13 are
> Phase 3 "Partial" modules: hostels ×5, placement ×5, grievances ×3 → Wave 5).

| Wave | Conflict routes (method+path) | Count |
|---|---|---:|
| 1 | auth login/me/profile/register/send-otp · notes ×3 · events GET · exams GET · upload/image · notifications GET/read-all · payment-config GET/POST · visitors GET/POST · mess-menu GET/PUT · library books GET/POST/DELETE/PUT + issue/stats · assignments ×5 · timetable ×4 · assessments (adopt android handler — website lacks start/leaderboard semantics? ledger row decides) | 38 |
| 3 | attendance analytics/export/heatmap/notify-absentees · face/verify | 5 |
| 4 | fees GET/POST · (payment-config moves here if payment semantics — Wave 1 keeps read-only GET) | 2 |
| 5 | ai chat ×2 · live-classes ×5 · mentorship ×3 · hostels ×5 · placement ×5 · grievances ×3 | 23 |
| 6 | (none of the 5 — product split) | 0 |
| residual | any row whose payload diff fails Wave 1 triage | 0 (seeded) |

Ledger format (maintained as `CONSOLIDATION_LEDGER.csv` — already seeded;
columns: `path, method, wave, website_source, android_source, resolution_rule,
dialect_behavior, test_refs, status`). The 68 rows are pre-seeded from
re-derivation against both endpoint CSVs; `resolution_rule` is `PENDING_TRIAGE`
until each wave's payload diff decides it (contract rules 1–3).

## 5. Definition of Done (per module)

1. Both CSV endpoint rows present on canonical (guards correct per Phase 9 stack).
2. Dialect golden tests pass (website shape, android shape, canonical shape).
3. Tenant tests: cross-college read/write **denied** (fail-closed) for the module.
4. Phase 5 field map applied or explicitly deferred with reason; no silent field drops
   (`strict:false` inventory clean for the module's collections).
5. Parity CSV row updated with evidence pointer (test name, commit).
6. Changelog entry (feeds `IMPLEMENTATION_CHANGELOG.md`).

## 6. Risk Controls Per Wave

- **Revert:** each wave lands as a reviewable changeset; canonical route mounting is
  additive (aliases), so reverting a wave = unmount + revert handlers; the Android
  service is untouched throughout (invariant I8) → true rollback = point clients back.
- **Feature flags:** new/changed routes behind `CANONICAL_<MODULE>_V1` env flags during
  Waves 1–4 so staging can toggle per module (no frontend change needed to disable).
- **Data:** waves never rewrite documents; only Phase 14 does, with ledger + dry-run.
- **Scope creep control:** any *new* difference discovered mid-wave goes to the ledger
  with a wave assignment — waves do not absorb unplanned rewrites.

## 7. UNVERIFIED

- Payload-level diffs for the 68 conflicts (wave-1 triage will produce them; rules
  §5.1–5.3 of Phase 10 are pre-decided but per-route choices are not).
- Whether website `/api/academics/assignments` and android `/api/academic/assignments`
  are the same concept (Phase 3 §5.5) — Wave 1/2 triage must settle it.
- Runtime behavior of anything (static plan only).
- Owner sign-off on Wave 6 product decisions.

**Phase 11 gate:** ✅ 8-wave sequence with rationale · per-wave work + exit gates ·
68-conflict ledger assignment · module DoD · risk controls · preservation sweep defined.
