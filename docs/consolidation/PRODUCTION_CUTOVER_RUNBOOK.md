# PRODUCTION CUTOVER RUNBOOK — Central Backend

> **Phase 21 Deliverable · Status: RUNBOOK READY FOR OWNER AUTHORIZATION**
> *(No production deployment, DNS flip, Render/Vercel change, or prod migration has been executed. Android standby `vishva erp app/backend` remains untouched on `main` @ `1895315`. Rollback details see [ROLLBACK_RUNBOOK.md](./ROLLBACK_RUNBOOK.md).)*

## Cutover Sequence Architecture

```mermaid
flowchart LR
    Prep["Pre-Cutover Gates\nAll Test Suites + Migrations Dry-Run\n+ Atlas Snapshot (Owner)"] --> Staging["Deploy Central Build to Staging\nVerify Cross-Platform & Payment Webhooks"]
    Staging --> Canary["T-0: Flip Website Vercel /api -> Central"]
    Canary --> Hold1["15-Min Telemetry Hold\nCheck 5xx, Latency, WebhookLogs"]
    Hold1 -->|Green| FlipRN["T+15m: Release RN Config APP_BACKEND_URL -> Central"]
    Hold1 -->|Red| RB1["Execute Level 1-2 Rollback (ROLLBACK_RUNBOOK.md)"]
    FlipRN --> Soak["T+24h to T+30d Soak\nStandby Service Kept Alive Until Sign-Off"]
```

---

## 1. Cutover posture

- **Two production services stay live and untouched until the final flip:**
  website (`vishva-erp` Render + Vercel) and Android backend (`vishva-erp-backend`
  Render, `autoDeploy:false`). The canonical service deploys alongside them.
- **The flip is a routing change, not a deploy:** Vercel rewrite destination and RN
  `APP_BACKEND_URL` are the two switches. Both are one-line config reverts.
- **Android backend is the designated standby** until Phase 21 exit sign-off; it is
  retired only after the soak period (§6), never during the flip window.
- `crossPlatformSync` bridge stays until Wave 7 exit (Phase 11) — cutover does not
  depend on removing it.

## 2. Preconditions (all must be ☑ — nothing proceeds otherwise)

| # | Precondition | Source |
|---|---|---|
| P1 | Phases 0–20 complete; all wave exit gates green | Phase 11 DoD |
| P2 | Phase 14 §9 migration success criteria met **on prod data** (inventory, ledger, zero deletions, money sums equal, owner sign-off on quarantine) | Phase 14 |
| P3 | Phase 15 P3 rehearsal executed incl. rollback drill with measured RTO | Phase 15 |
| P4 | Phase 19 gates green: website 97 + standalone scripts, Android backend 33/33 suites (SEC-HOSTEL-01 resolved), frontend 704, contract/tenant suites | Phase 19 §5 |
| P5 | Owner confirms: shared Atlas cluster (G1), backup snapshot taken <24 h, Atlas connection headroom (Phase 18 §5) | owner |
| P6 | SEC P0 fixes deployed and verified in prod-mirror drill (Phase 4/9) | Phase 4 |
| P7 | Both client releases ready (W1 tickets shipped with grace period; RN A1/A2 staged but **not yet flipped**) | Phase 16 §3 |
| P8 | On-call window booked; stakeholders notified; freeze on unrelated deploys | ops |
| P9 | `CONSOLIDATION_LEDGER.csv` at zero open blockers for cutover-scoped rows | Phase 11 §4 |

**Cutover authority:** owner + one engineer present; single commander; all steps in
one shared log with timestamps.

## 3. Cutover runbook (T2 flip) — target window ≤ 30 min

```
T-7d   Freeze: no schema/index changes, no new waves; standby confirmed healthy;
       P3 rehearsal sign-off filed.
T-48h  Final backup: mongodump (owner) → restore spot-check on staging.
       Verify divergence report (Phase 14 §7) = 0.
T-24h  Deploy canonical service at current verified build to PROD alongside live
       services (new Render service or shadow route); health green for 24 h with
       zero traffic switch. (Additive deploy — no client impact.)
T-0     [SWITCH 1] Vercel rewrite: /api/* → canonical service.
        → Immediately verify: website PWA login (dialect), one tenant-scoped read,
          socket connect, health endpoints, requestId header present.
        → Hold 15 min; watch error rate + tenant-denial logs (Phase 6 §6 alerts).
T+15m  [SWITCH 2] RN: publish/flip APP_BACKEND_URL to canonical (staged build
        already validated in P2). Android standby keeps running — no action.
        → Verify: RN login, one fee test-mode flow, socket events.
T+30m  Decision point: GREEN (continue soak) or RED (§4 rollback).
T+24h  Checkpoint: divergence report, error budget, payment idempotency claim
        rate, support tickets.
T+7d   Soak checkpoint: all §6 exit criteria measured.
T+30d  Retire Android standby service (owner) — ONLY after exit sign-off.
        Query-token grace period ends (Phase 16) → SEC-05 enforcement fully on.
```

**During the window:** canonical is the only writer for migrated modules
(partition table Phase 14 §7); standby's writes are already partitioned out by wave.

## 4. Rollback runbook (any trigger from Phase 15 §6)

```
R1 [IMMEDIATE ≤5 min]  Revert Vercel rewrite to previous destination
                        (website traffic returns to pre-flip state).
R2 [≤5 min]            RN: republish APP_BACKEND_URL to Android standby
                        (or OTA config rollback; standby never stopped).
R3 [assess ≤15 min]    Data check: run Phase 14 §6 reconciliation on collections
                        written since T-0 → classify: none / ledger-reversible
                        (L1-L2) / needs restore (L4).
R4 [if data damage]    Restore affected collections from T-48h mongodump
                        (measured RTO from P3 rehearsal); re-run reconciliation.
R5 [report]            Incident log: trigger, timeline, data classification,
                        forward-fix plan. Canonical code stays deployed but
                        receives no traffic until root cause closed.
```

- **Rollback never destroys data written during the window:** anything written to
  the canonical service between T-0 and R1 is reconciled *forward* (ledger +
  app logs) before the next attempt — never wiped.
- Re-attempt only after root cause + a fresh P3-style rehearsal (§6).
- The Android standby being alive until T+30d is what makes R2 always possible —
  **that is the core of the zero-risk posture and must not be violated** (no
  standby decommission before exit sign-off).

## 5. Communication plan

| Moment | Audience | Message |
|---|---|---|
| T-7d | all users | maintenance notice (optional — flip is designed to be invisible) |
| T-0 +15m | internal | SWITCH 1 confirmed green |
| T+30m | internal | decision point result |
| RED | owner + users | incident notice with R1/R2 status |
| T+7d | owner | soak report (Phase 19 tallies + perf baseline + divergence) |
| T+30d | owner | standby retirement sign-off checklist |

## 6. Exit criteria (standby retirement + phase close)

- [ ] 7 consecutive days: 5xx rate < 0.1%, no Sev-1/2, no tenant-denial anomalies.
- [ ] Divergence report = 0 for 7 days (or bridge retired under Wave 7 with
      reconciliation proof).
- [ ] Money: zero double-charge/missed-credit incidents; `claimPayment` duplicate
      rate explained; settlement totals match pre-cutover projections.
- [ ] Both clients pass the Phase 16 acceptance checklists against production.
- [ ] Perf: Phase 17 p95 targets met or documented exceptions accepted.
- [ ] Migration: final reconciliation + ledger export archived; owner quarantine
      dispositions signed.
- [ ] Security: SEC-01…26 + SEC-HOSTEL-01 dispositioned; query-token grace period
      complete; `npm audit` at-or-below Phase 4 baseline.
- [ ] Docs: `IMPLEMENTATION_CHANGELOG.md` current; `OPENAPI.yaml` regenerated from
      final routes; endpoint CSVs re-crawled.
- [ ] Owner sign-off recorded in `CUTOVER_SIGNOFF.md`.

## 7. What is explicitly NOT in this cutover

- No third backend; no Android repo deletion (kept as archive/standby source).
- No feature removal — retirement applies only to *services and bridges* proven
  redundant by reconciliation (Wave 7), never to functionality.
- No database drop of any legacy collection (legacy collections remain readable
  until a separate, later owner-approved cleanup phase — outside this plan).
- No rush: any failed precondition stops the window; the standby posture means
  waiting costs nothing.

## 8. UNVERIFIED

- Render/Vercel actual flip mechanics (exact rewrite-edit steps) — UI-level
  procedure to be exercised in P3 rehearsal, not from repos.
- RN config-flip mechanism (EAS update vs store build) — Phase 16 UNVERIFIED item.
- Actual Atlas backup/restore RTO (owner-measured in P3).
- Support load expectations during the window.

**Phase 21 gate:** ✅ posture (routing-flip, standby-retained) · 9 preconditions ·
timestamped T-7d→T+30d cutover sequence · 5-step rollback with forward-reconcile
rule · communication plan · 9-item exit criteria · explicit non-goals · owner
dependencies listed.

---

*Master engineering prompt complete: Phases 0–21 delivered across 21 documents +
5 CSVs + OpenAPI spec in `docs/` — audits, decision, architecture, security,
data strategy, auth, contracts, wave plan, realtime, payments, migration,
staging, client integration, performance, scaling, tests, CI/CD, cutover.*
