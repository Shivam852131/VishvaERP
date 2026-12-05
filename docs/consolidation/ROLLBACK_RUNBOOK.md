# Rollback Runbook — Vishva ERP Central Backend Consolidation

> Status: **READY FOR STAGING DRILL / OWNER CUTOVER GATE** (Android standby backend preserved 100% untouched on `vishva erp app/backend` `main` @ `1895315`).

## 1. Rollback Principles

1. **Zero Data Loss First:** Never drop collections or roll back database documents destructively if traffic routing alone restores service health.
2. **Standby Readiness:** `vishva erp app/backend` (`main` commit `1895315`, `git diff main -- backend` = empty) remains completely unmodified as the instant mobile standby backend throughout the transition window.
3. **Config-Only Traffic Revert (Target RTO <= 5 min):** Rolling back Website (`/api/*` Vercel rewrite / DNS) and Android (`APP_BACKEND_URL` env/config) restores legacy paths without code rebuilds where possible.

---

## 2. Rollback Decision Flow

```mermaid
flowchart TD
    Alert["Incident Detected During Cutover / Soak"] --> Sev{"Error Category?"}
    Sev -->|"Auth / Dialect / Endpoint 5xx on Mobile"| FlipApp["LEVEL 1: Point Android traffic/staging config back to standby backend (vishva-erp-backend on main)"]
    Sev -->|"Website Regression / Socket / PDF Ticket Failure"| FlipWeb["LEVEL 2: Revert Vercel API rewrite or deploy prior tag of vishva erp backend"]
    Sev -->|"Payment Webhook / Gateway Mismatch"| DisablePG["Pause college webhook consumer + inspect WebhookLog & ProcessedPayment claims (zero double charge)"]
    Sev -->|"Database Schema / Field Transform Issue"| RunRB["LEVEL 3: Execute 07_rollback.js --apply --run-id=<id> (restores beforePatch diffs cleanly)"]
    RunRB --> Verify["Run 06_reconcile.js & Verify Business Counts Intact"]
    FlipApp --> Verify
    FlipWeb --> Verify
    DisablePG --> Verify
```

**Plain-language explanation:** Operators revert traffic routing first (mobile app URL back to untouched Android backend on `main`, Website rewrite back to previous backend build), stop payment retries safely (idempotency table prevents double charges), and only run `07_rollback.js` if a reversible migration batch needs field-level reversion.

---

## 3. Rollback Procedures by Failure Domain

### Level 1 — Revert Android Traffic to Standby Backend (Owner Action)
1. Update the Android build config / release env (`APP_BACKEND_URL`) back to the standby `vishva-erp-backend` Render URL (`main` @ `1895315`).
2. Confirm `vishva-erp-backend` Render health check returns `200 OK` on `/api/health`.
3. Do NOT flush or drop `processed_payments` or `webhook_logs` — both backends share/respect idempotency claims cleanly.

### Level 2 — Revert Website API Routing (Owner Action)
1. In Vercel project settings / rewrite configuration, point `/api/*` back to the prior verified Website backend deployment (or roll back the Render deploy to the pre-consolidation commit).
2. Confirm Website static assets load and `POST /api/auth/login` returns `200` with `user.role: "collegeAdmin"`.

### Level 3 — Revert Reversible Migration Transform (`07_rollback.js`)
1. Always preview first using default `--dry-run`:
   ```bash
   node backend/scripts/migrations/07_rollback.js --uri="<STAGING_OR_TARGET_URI>" --run-id="<RUN_ID>"
   ```
2. Apply only when explicitly authorized:
   ```bash
   CONFIRM_MIGRATION_APPLY=YES node backend/scripts/migrations/07_rollback.js --apply --i-understand-production --uri="<TARGET_URI>" --run-id="<RUN_ID>"
   ```
3. Confirm user roles, dual fee fields, and record counts match pre-migration inventory (`00_inventory.js`).

### Level 4 — Full MongoDB Restore (Worst-Case Disaster Only — Owner Action)
- Restore the pre-cutover `mongodump` / Atlas continuous backup snapshot to a staging verification cluster first, verify counts, then promote.

---

## 4. Post-Rollback Verification Checklist

- [ ] Website login (`collegeAdmin`) and Student/Faculty dashboards load HTTP `200`.
- [ ] Android app login (`college_admin` / `student`) succeeds against standby.
- [ ] Razorpay webhooks pause/drain with zero duplicate `fee_payments` rows (`processed_payments` intact).
- [ ] Post-mortem logged referencing exact `requestId` / `correlationId` and `security_audit_log` / `webhook_logs` timestamps.
