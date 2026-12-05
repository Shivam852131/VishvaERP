# STAGING ENVIRONMENT & PILOT PLAN — Central Backend

**Phase 15 deliverable** · Generated: 2026-12-04 · Status: **SUPERSEDED BY EXECUTION** (see [STAGING_PILOT_REPORT.md](STAGING_PILOT_REPORT.md) for local multi-college pilot + k6 + Playwright verification results; hosted Render/Vercel deploys await owner approval)

Grounding: `vishva erp/render.yaml` (starter, `/api/health`, uploads disk),
`vishva erp/vercel.json` vs `frontend/vercel.json` (D-06 conflict),
`vishva erp app/backend/render.yaml` (free, `autoDeploy:false`, `MONGODB_DB: test`),
android `.github/workflows/*` (5 workflows), website (no workflows).

---

## 1. Staging topology (target)

```mermaid
flowchart TB
    subgraph Preview[Vercel previews - static only]
        PW[Website preview deploy<br/>branch URL]
    end
    subgraph Staging[Render - staging instance]
        CB[(Central backend staging<br/>node backend/server.js<br/>/api/health)]
    end
    subgraph Data[Atlas - SAME cluster, separate DB]
        SDB[(staging DB<br/>name: vishva_staging)]
    end
    subgraph Clients
        PW2[Staging PWA - same build, API base swapped via config]
        RN[Android app - staging build flavor / base-url override]
    end
    PW2 --> CB
    RN --> CB
    CB --> SDB
    ST[Razorpay test mode + Twilio test credentials] --> CB
```

**Principles:**
1. Staging mirrors production **shape**, not production **data**: same code path
   (`node backend/server.js`), same middleware chain, same env var *names* — different
   values (names-only inventory below; no values read or written by this plan).
2. **Separate database** (`vishva_staging` on the same Atlas cluster if G1 confirms
   shared cluster, else a dedicated staging cluster) — staging must never be able to
   touch prod data; a physical DB-name separation is the guard, not convention.
3. Payments in **test mode** (`payment_configs.mode = test`); Twilio test credentials;
   AI providers optional (feature-flag off if quota-constrained).
4. Staging auto-deploy **off** for manual gate control during waves; promote to prod
   only via the cutover runbook (Phase 21).

## 2. Environment matrix (names only — values are dashboard-managed)

| Group | Variables (canonical service, staging instance) | Notes |
|---|---|---|
| Core | `NODE_ENV` (staging: `staging` — **not** `production`, so dev fallbacks remain testable but boot guards still exercised via a prod-mirror check job), `PORT`, `LOG_LEVEL` | website `config/jwt.js` treats non-production as dev — staging must ALSO run a one-time "prod-guard drill" (set `NODE_ENV=production` against staging DB, expect boot assertions to pass with prod-like values) |
| Database | `MONGO_URI` (staging DB), `MONGO_APP_NAME`, `MONGO_MAX_POOL_SIZE`, `MONGO_AUTO_INDEX` | name `MONGO_URI` (website convention); android's `MONGODB_URI/MONGODB_DB` names are **not** carried forward (Phase 3 §8.8 env drift resolved in favor of website names + documented mapping) |
| Auth | `JWT_SECRET`, `JWT_REFRESH_SECRET` (distinct!), `JWT_EXPIRE`, `LEGACY_ANDROID_JWT_SECRET` (only if G1 shows different prod secrets — Phase 9 §4) | staging secrets are independent of prod |
| CORS | `FRONTEND_URL`, `CORS_ORIGINS` (staging preview origins) | android's fail-closed `CORS_ORIGINS` assertion imported (Wave 0) |
| Payments | `PLATFORM_RAZORPAY_KEY_ID/SECRET/WEBHOOK_SECRET`, `MASTER_ENCRYPTION_KEY` (staging key — **different from prod**) | test-mode configs only |
| Messaging | `TWILIO_*` (test), `GEMINI_API_KEY`/`OPENAI_API_KEY` (optional) | |
| Google | `GOOGLE_CLIENT_ID/SECRET/REDIRECT_URI` (staging redirect URIs registered separately) | |
| Flags | `CANONICAL_<MODULE>_V1` per Wave 1–4 module (Phase 11 §6) | per-module toggles |
| Legacy | `ENABLE_LEGACY_DIALECTS=true` (adapter layer on/off for golden tests) | |

**Prod-mirror check job:** a scheduled CI job boots the canonical service with
`NODE_ENV=production` + placeholder-required vars against a throwaway DB to prove boot
guards (secret strength, CORS refusal) keep passing — catches guard regressions without
a prod deploy.

## 3. Staging data strategy

1. **Restore, don't seed:** `mongodump` prod (owner-run) → restore into staging DB →
   run Phase 14 **S0 inventory read-only** against it → apply waves' migrations there
   first (this is where S2–S8 actually execute before prod).
2. **Sanitization (staging only, additive):** flag PII-heavy fields (emails/phones) with
   a deterministic transform *in the restore script* — staging is for behavior, not
   real people's data. Ledger-style: transform recorded so prod values aren't needed.
   (Owner decides scope; default = mask contact fields, keep referential integrity.)
3. Seeding beyond restore: website `seeder.js` runs **only** with staging URI +
   `--college` scoping (SEC-11 guard must be in place by then — Wave 0).
4. Every wave's migration dry-runs against staging **before** prod (Phase 14 gate G5).

## 4. Pilot sequence

```mermaid
flowchart LR
    A[Internal dogfood<br/>2-3 accounts, all waves' flags ON] --> B[Staff pilot<br/>one college, canonical behind flag]
    B --> C[Volunteer cohort<br/>~10 users incl. RN app]
    C --> D[Full staging rehearsal<br/>cutover dry-run + rollback drill]
    D --> GATE[Phase 21 cutover gate]
```

| Stage | Scope | Entry criteria | Exit criteria (all must pass) |
|---|---|---|---|
| **P0 internal** | engineers + owner accounts on staging | Wave N code merged; golden dialect tests green | smoke checklist (§5) green; no P0/P1 defects open |
| **P1 staff pilot** | one real college's admin+faculty on staging, **production untouched** | P0 exit; migrations S0–S7 applied on staging | 5 consecutive school-days without Sev-1/2; attendance + fees daily flows exercised |
| **P2 volunteer cohort** | ~10 users across roles **including the RN app** pointed at staging | P1 exit; RN staging build issued | both clients pass parity suite; realtime (socket rooms, notifications) verified live; payments in test mode end-to-end |
| **P3 full rehearsal** | complete cutover dry-run on staging + **rollback drill** | P2 exit; Phase 14 §9 success criteria met on staging | cutover runbook executed in rehearsal within RTO; rollback drill restores pre-state; owner sign-off |

**Pilot hard rules:** production services (both) remain untouched and fully operational
through P0–P3; pilot defects are fixed forward in waves, never by ad-hoc prod patches;
each stage has a written exit sign-off appended to this document (as `PILOT_LOG.md`).

## 5. Staging smoke checklist (per wave promotion)

- [ ] `/api/health` + `/health` both respond (dual-spellings, Phase 7 §4)
- [ ] Login via **website dialect** and **android dialect**; `meta.requestId` present on
      canonical, absent-but-headered on legacy (Phase 10 §3)
- [ ] Role guard matrix spot-check: student/admin/super_admin × 3 tenant-scoped routes
- [ ] Cross-tenant probe: account A cannot read/write college B data (REST + socket room)
- [ ] Socket: authorized room join works; unauthorized join (`user:`/`college:`/`live:` of
      others) rejected and logged (SEC-02/06 regression)
- [ ] Notification create→socket delivery→read-state (both dialects)
- [ ] Fee flow in test mode: order→pay→verify→receipt, idempotent replay (Phase 13 §8)
- [ ] Webhook: signed test payload accepted, forged rejected before claim
- [ ] Migration ledger + reconciliation reports attached for the wave's collections
- [ ] `npm audit --omit=dev` no worse than Phase 4 baseline (SEC-04 trend)
- [ ] Both CSV endpoint inventories re-crawled against staging → coverage table updated
- [ ] Divergence report (Phase 14 §7) = 0 for bridged domains

## 6. Rollback triggers (any stage)

Immediate rollback to standby (Android service + website legacy routes) if:
1. Data-integrity anomaly (reconciliation mismatch, money sum drift).
2. Auth/tenant bypass discovered (cross-college read, privilege escalation).
3. Both-client outage > 15 min or single-client outage > 1 h unfixable forward.
4. Payment double-charge or missed-credit confirmed.
Procedure: `PRODUCTION_CUTOVER_RUNBOOK.md` (Phase 21) §Rollback — executed from the
stage's log; staging rollbacks are git-revert + redeploy (flag-off first).

## 7. What staging proves (acceptance mapping)

| Master-prompt requirement | Proof point |
|---|---|
| all existing functionality preserved | P0–P2 parity suites + §5 checklist + Phase 11 DoD |
| no data loss | Phase 14 §9 criteria measured on staging restore |
| multi-tenant security | cross-tenant probes every stage; Phase 4 fixes regression-tested |
| two frontends, one backend | P2 includes the actual RN app build |
| tests honest | Phase 19 runs suites here; only executed results recorded |

## 8. UNVERIFIED

- Which `vercel.json` is live (D-06) — staging preview setup depends on it; both
  variants are supported (static+proxy works either way since `frontend/vercel.json`
  already rewrites `/api` → Render).
- Render plan capacity (starter/free) for a second instance — owner/billing.
- Whether preview deployments can reach the staging Render service (CORS origins list).
- Prod Atlas cluster identity (G1) and dump size/RTO (affects §3 timing).
- RN staging build mechanism (EAS build profile exists — `eas.json` present; details
  UNVERIFIED).

**Phase 15 gate:** ✅ staging topology + separate-DB guard · env matrix (names only) ·
restore-based data strategy · 4-stage pilot with entry/exit criteria · per-wave smoke
checklist · rollback triggers · acceptance mapping · owner dependencies listed.
