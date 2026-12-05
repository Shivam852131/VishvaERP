# CONSOLIDATION ARCHITECTURE — Vishva ERP Central Backend

**Phase 7 deliverable** · Generated: 2026-12-04 · Status: DESIGN (no code moved)

Depends on: `CANONICAL_BACKEND_DECISION.md` (Phase 6 — website backend is the canonical base).
This document defines the **target architecture only**. Implementation phases are 8–17.

---

## 1. Target Topology (one sentence)

> **One** central Express backend (evolved from `vishva erp/backend`) serves **two**
> frontends (Website PWA + Android RN app) over a versioned `/api/v1` contract, against
> **one** shared MongoDB, with the Android backend retired at cutover and the website's
> Vercel deployment reduced to static hosting only.

```mermaid
flowchart TB
    subgraph Clients2[Clients - unchanged code during transition]
        W[Website PWA<br/>Vercel static]
        A[Android RN app<br/>Play/App Store]
    end
    subgraph Central[Central Backend - single Render service]
        LB[Express server.js<br/>helmet + CORS allowlist + rate limits + sanitize]
        ENV[Envelope adapter<br/>legacy web / legacy android / v1 canonical]
        RBAC[Auth + RBAC<br/>JWT access/refresh + tokenVersion + role aliases]
        MOD[Module routers<br/>website base + imported android modules]
        SIO[Socket.IO<br/>authorized rooms per user/college/role]
        JOBS[node-cron jobs<br/>singleton-guarded]
        WH[Webhooks<br/>raw body + HMAC timing-safe]
    end
    DB[(MongoDB Atlas<br/>ONE shared database)]
    W -- "legacy /api/* + /api/v1/*" --> LB
    A -- "android spellings /api/*" --> LB
    LB --> ENV --> MOD --> DB
    MOD --> SIO
    MOD --> JOBS
    RZ[Razorpay / Twilio / Google / AI] <--> WH
    WH --> MOD
    W -. static only .-> V[Vercel]
```

## 2. Invariants (every later phase must obey)

| # | Invariant | Source |
|---|---|---|
| I1 | Exactly **one** backend repository (the website repo evolved in place). No third repo. | Master prompt |
| I2 | Exactly **one** database; no new database, no second cluster. | Master prompt |
| I3 | Both existing frontends keep working during the entire transition — **no frontend redesign**, only API-client changes when a phase requires them. | Master prompt |
| I4 | No data deleted, overwritten in place, or "merged" without an identity-mapping ledger and rollback path. | Phases 5/14 |
| I5 | Every route is tenant-scoped fail-closed (`sameCollege` / `collegeFilter` semantics) before it is exposed on the canonical service. | Phase 4, SEC-07 |
| I6 | One canonical envelope `{success, data, error, meta.requestId}` with per-legacy-route response adapters — adapters translate, they do not fork business logic. | Phase 3 §9, Phase 10 |
| I7 | Canonical role vocabulary = snake_case (`super_admin`, `college_admin`, …) with both spellings accepted everywhere (both repos already ship `ROLE_ALIASES`). | Phase 6 §6.3 |
| I8 | The Android backend stays byte-identical until the cutover gate; its env vars and Render config untouched. | Phase 6 §5 |
| I9 | All platform-subscription logic remains separate from per-college fee/payment logic. | Phase 5 §5 |
| I10 | Security fixes from Phase 4 (SEC-01…SEC-09) land **before** new Android features are imported, so features don't inherit known holes. | Phase 4 §6 |

## 3. Canonical Backend — Layered Layout

The canonical service keeps the website repo's existing shape (it already works) and adds
explicit layers where Android strengths are imported:

```
vishva erp/backend/
├── server.js                 # composition root (existing) + new mounts only
├── config/                   # env parsing, fail-closed boot guards (imported from Android)
│   ├── jwt.js                # access+refresh, separate secrets (existing, keep)
│   └── cors.js (new)         # CORS_ORIGINS allowlist + production refusal (imported SEC-006)
├── middleware/
│   ├── auth.js               # JWT verify — query-token acceptance REMOVED (SEC-05 fix)
│   ├── rbac.js               # authorize + sameCollege (existing, extended)
│   ├── envelope.js (new)     # response formatter + legacy adapters (Phase 10)
│   ├── requestId.js (new)    # correlationId → meta.requestId (Phase 10)
│   ├── sanitize.js           # existing global sanitizer (keep — Phase 4 strength)
│   └── rateLimit/ (new)      # Android's 9-limiter families, incl. normalized-phone OTP keys
├── models/                   # 68 existing Mongoose models (keep) + new android-domain models
├── routes/                   # one file per module (existing convention)
├── modules/                  # grouped domain routers (existing convention)
├── controllers/              # existing
├── services/                 # existing + imported android services
│   ├── crossPlatformSync.js  # EXISTING bridge — retired only after Phase 14 reconciliation
│   ├── payments/ (new)       # claimPayment idempotency + per-college HMAC (imported)
│   └── encryption.js         # fail-closed MASTER_ENCRYPTION_KEY (replaces deriveKey fallback)
├── adapters/ (new)           # android response/param adapters (Phase 10)
├── jobs/                     # existing cron jobs + singleton guard (Phase 18 PM2 fix)
└── socket/ (new dir)         # socket room authorization (SEC-02/06 fixes)
```

**Rule:** imported Android code is *adapted into* this layout (same conventions:
`asyncHandler`, Mongoose models, `sameCollege`), never pasted as a parallel subsystem.
Where Android's native-driver logic is imported, it is re-expressed against Mongoose
models defined in Phase 5's canonical schema — this is the "one database access
strategy" invariant of Phase 8.

## 4. Route Namespace Map

The website already mounts every router twice (`/api/*` legacy + `/api/v1/*` mirror —
verified `routes/v1.js`). The canonical service keeps this and adds Android spellings:

| Namespace | Source of truth | Notes |
|---|---|---|
| `/api/v1/*` | **canonical** | target contract; `X-API-Deprecated` header already marks legacy `/api` (server.js:207-211) |
| `/api/*` (website spellings) | alias → same handlers | no behavior change for the Website PWA |
| `/academic`, `/hostels`, `/placement`, `/chat`, `/exam-prep`, `/admin/*`, `/skills`, `/canteen`, `/localshare`, `/gatepass`, `/admission`, `/announcements`, `/schedules` | **imported Android modules** | mounted as thin alias routers so RN app's existing `api.ts` paths keep working |
| `/api/webhooks/*` | canonical | raw-body + HMAC, mounted **before** rate limiters and auth (pattern already correct on both sides) |
| `/health`, `/api/health` | canonical | both spellings (Render checks `/api/health`, Android checks `/health`) |

**Adapter placement:** one Express middleware layer per client dialect:

1. `legacyWebsiteAdapter` — emits `{success, message, ...}` for website routes.
2. `legacyAndroidAdapter` — emits raw doc / `{ok:true}` for android alias routes.
3. `v1Canonical` — emits `{success, data, error, meta.requestId}`.

All three call the **same controller**; only serialization differs (invariant I6).

## 5. Imported Android Subsystems (architecture view)

| Subsystem | Imported as | Notes |
|---|---|---|
| Academic hierarchy | `models/AcademicSession, Program, Branch, Section, Course, Enrollment` + routes | website lacks these entirely (Phase 5 §2) |
| Attendance sessions | `models/AttendanceSession, AttendanceRollEntry, AttendanceRecord, AttendanceCorrection` | coexists with website flat `Attendance`; unified façade in Phase 12 |
| Exam-prep, skills, canteen, localshare, gatepass, admission, announcements, schedules | routes + controllers + Mongoose models | Android-only features (Phase 3 §6) |
| Analytics/role dashboards | controllers | 11 endpoints |
| Payments hardening | `claimPayment` idempotency, per-college webhook HMAC, AES-256-GCM config encryption | merged into website's `razorpayService` (timing-safe verify already present) |
| Rate limiting families | `middleware/rateLimit` | incl. normalized-phone OTP keys (Android app.js:148-176 — a fix website should adopt) |
| Boot guards | `config/cors.js`, trust-proxy clamp, production assertions | Phase 4 strengths |
| CI workflows | `backend-ci.yml`, `codeql.yml`, `secret-scan.yml` | adapted to canonical repo (Phase 20) |
| Pagination/validation | `sendPaginated`, zod for changed routes | adoption on new/changed routes only — no mass rewrite |

## 6. Realtime Architecture

Single Socket.IO instance on the canonical service:

- **Auth:** handshake token (existing on both sides).
- **Origin:** website's allowlist pattern; Android's `origin:'*'` **not** imported (SEC-06).
- **Rooms:** website's per-user/college/role authorization pattern is canonical;
  Android's `live:subscribe` / localshare joins are re-implemented **fail-closed** with
  participant checks (SEC-02) before any Android realtime feature is exposed.
- **Fan-out contract:** android event names (`fees:update`, `localshare:*`, …) are kept
  as-is so the RN client needs no event renames; website event names kept as-is.
- **Scale:** single instance until Phase 18 proves the need for an adapter
  (`socket.io-redis`); the PM2 `instances:'max'` job-duplication issue (D-14) is fixed
  by singleton-guarding cron jobs regardless.

## 7. Deployment Architecture

| Piece | Before | After (at cutover) |
|---|---|---|
| Website API | Vercel serverless `/api` **+** Render PM2 | **only** the central Render service |
| Website static | Vercel | Vercel (unchanged; `api/index.js` wrapper retired — owner approval required) |
| Android API | Render (`vishva erp app/backend`) | **retired**; RN app points at central service |
| MongoDB | Atlas (shared or split — Phase 6 §8.1 owner question) | one database, one access layer |
| Cron/PM2 | website ecosystem.config `instances:'max'` (duplication risk) | single instance or leader-guarded jobs |
| CI | android 5 workflows; website none wired | unified workflows on canonical repo |

No deploy happens in Phases 7–14; deployment changes are gated at Phase 15 (staging)
and Phase 21 (cutover).

## 8. Transition Sequence (who talks to what, over time)

```mermaid
flowchart LR
    subgraph T0[Today]
        W0[Website PWA] --> B0[Website backend]
        A0[Android app] --> B1[Android backend]
        B0 -.shared DB bridge.- B1
    end
    subgraph T1[After Phases 8-14: one codebase, two dialects]
        W1[Website PWA] --> C1[Central backend<br/>website dialect]
        A1[Android app] --> C1
        B1x[Android backend<br/>still live, unchanged] -. standby .- C1
    end
    subgraph T2[After Phase 21 cutover]
        W2[Website PWA] --> C2[Central backend]
        A2[Android app] --> C2
    end
```

- **T0→T1:** central backend = website repo with Android modules imported; the Android
  *service* keeps running untouched as a standby (rollback target).
- **T1→T2:** RN app's base URL switches (config change, not a rewrite); Android service
  is retired only after the rollback window closes (Phase 21).

## 9. Explicit Non-Goals

- No UI redesign of either frontend.
- No third backend repository; no rewrite in another language/framework.
- No database migration to a different engine; no collection drops.
- No removal of legacy `/api` spellings before the deprecation window ends.
- No feature removal anywhere without Phase 3 parity proof.
- No production deploy/push in Phases 7–14.

## 10. Open Items Fed Into Later Phases

| Item | Phase |
|---|---|
| One DB access strategy (Mongoose-only in canonical) | 8 |
| Canonical JWT claim contract + token migration note | 9 |
| Envelope + `meta.requestId` + OpenAPI spec | 10 |
| Module-by-module consolidation order & parity gates | 11 |
| Attendance/fees façade over dual models | 12 |
| Payment unification & encryption-key inventory | 13 |
| Migration scripts with ledger + dry-run | 14 |
| Staging environment & pilot | 15 |
| Frontend API integration (both clients) | 16 |
| Performance/indexes | 17 |
| Scaling (cron singleton, socket scale-out, lockout store) | 18 |
| Test execution & honest reporting | 19 |
| CI/CD unification | 20 |
| Cutover + rollback runbooks | 21 |

**Phase 7 gate:** ✅ target topology + invariants (I1–I10) · layered layout · route
namespace/adapter map · imported-subsystem list · realtime & deployment design ·
transition sequence T0→T2 · non-goals · phase feed-forward defined.
