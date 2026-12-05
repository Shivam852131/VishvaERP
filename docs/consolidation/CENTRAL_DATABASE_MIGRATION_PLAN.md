# Central Database Migration Plan — Zero-Loss Standardization

> Status: **SCRIPTS IMPLEMENTED & VERIFIED ON ISOLATED TEST DB** (`vishva erp/backend/scripts/migrations/` + `tests/migrations.test.js` passing 5/5).
> **Zero production migrations have been executed.** Every script defaults to `--dry-run`.

## 1. Safety & Non-Destructive Architecture

```mermaid
flowchart TD
    Start["Operator Invokes Migration Script"] --> URI{"Target URI Check\nIs localhost/127.0.0.1?"}
    URI -->|No| Confirm{"Both flags set?\n--apply + --i-understand-production\n+ CONFIRM_MIGRATION_APPLY=YES"}
    Confirm -->|No| Abort["ABORT (Zero Writes Executed)"]
    Confirm -->|Yes| Mode
    URI -->|Yes| Mode{"Mode Selection\nDefault = --dry-run"}
    Mode -->|Dry Run| Inspect["Count Candidates & Print Plan\n0 Writes"]
    Mode -->|--apply| Backup["Pre-flight Backup Required (mongodump)"]
    Backup --> Batch["Execute Bounded Batch Updates (--batch-size=200)\nNever Delete Business Records or Audit Logs"]
    Batch --> Ledger["Record beforePatch -> afterPatch in migration_ledger\n& Update migration_checkpoints"]
    Ledger --> Conflicts{"Duplicate Email or Course Conflict?"}
    Conflicts -->|Yes| Quarantine["Write to MIGRATION_QUARANTINE.csv\nSkip Destructive Auto-Merge"]
    Conflicts -->|No| Reconcile["Run 06_reconcile.js Verification"]
    Quarantine --> Reconcile
    Reconcile -->|Pass| Done["Migration Complete (Idempotent on Re-Run)"]
    Reconcile -->|Mismatch| Rollback["Run 07_rollback.js using beforePatch Diffs"]
```

**Plain-language explanation:** Migration scripts refuse to write to remote/production URIs unless explicit confirmation flags and environment guards are set, run read-only `--dry-run` by default, write reversible field-level diffs into `migration_ledger`, export ambiguous identity/course collisions to `MIGRATION_QUARANTINE.csv` instead of guessing or deleting records, and verify completion via `06_reconcile.js`.

---

## 2. Script Pipeline (`vishva erp/backend/scripts/migrations/`)

| Step | Script | Purpose | Mutates Data? | Idempotent? |
|---|---|---|---|---|
| **Lib** | `_migrationLib.js` | Shared CLI flags (`--dry-run`, `--apply`, `--batch-size=N`, `--out-dir`, `--run-id`), URI safety guard, checkpoint & ledger writers, CSV formula sanitizer | Helper only | Yes |
| **00** | `00_inventory.js` | Read-only census of all collections, ObjectId vs String `collegeId`, legacy camelCase roles, dual fee fields, unaudited attendance records | **No (read-only)** | Yes |
| **01** | `01_indexes.js` | Ensures compound tenant indexes on `users`, `courses`, `fees`, `fee_payments`, `processed_payments`, `attendance_*`, `security_audit_log` | Indexes only (`--apply`) | Yes |
| **02** | `02_normalize_dates_and_roles.js` | Normalizes legacy `collegeAdmin`/`superadmin` roles in `users` while saving `legacyRole` + `beforePatch` in `migration_ledger` | Additive/field (`--apply`) | Yes |
| **03** | `03_fees_dual_fields.js` | Backfills bidirectional `userId <-> studentId` and `type <-> feeType` on `fees` without changing financial amounts or payment history | Additive fields (`--apply`) | Yes |
| **04** | `04_attendance_audit_backfill.js` | Populates `originalStatus` anchor on legacy `attendance_records` lacking one; leaves immutable `attendance_audit_log` untouched | Additive baseline (`--apply`) | Yes |
| **05** | `05_identity_and_courses_quarantine.js` | Detects duplicate emails (`users`) and duplicate `(collegeId, code)` (`courses`) and writes `MIGRATION_QUARANTINE.csv` | No DB deletes; writes CSV (`--apply`) | Yes |
| **06** | `06_reconcile.js` | Verifies zero unnormalized roles, zero missing dual fee refs, zero missing attendance baselines, plus ledger/checkpoint totals | **No (read-only)** | Yes |
| **07** | `07_rollback.js` | Reverts documented `beforePatch` changes recorded in `migration_ledger` for a `runId` without deleting any business documents | Reverts fields (`--apply`) | Yes |

---

## 3. Dual-Model Compatibility Without Data Mutation

1. **`fees` & `fee_payments`**:
   - Website historically stored `Fee.studentId` + `Fee.feeType` + INR rupees (`amount`), whereas Android stored `fees.userId` + `fees.type` + paise integers (`amountUnit: 'paise'`).
   - `Fee` schema in `vishva erp/backend/models/Fee.js` now carries both `studentId`/`userId`, `feeType`/`type`, `amountUnit` (`INR` default vs `paise`), `razorpayOrderId`, and `receiptId`.
   - `paymentsAndroid.js` converts amounts via `feeAmountInPaise(fee)` so Website fees and Android fees settle identically through Razorpay without altering legacy fee numbers in MongoDB.
2. **Quarantine Policy (`Q1-Q7`)**:
   - Duplicate lowercase user emails or duplicate `(collegeId, code)` courses are **never merged automatically** by migration scripts; they are written safely to `MIGRATION_QUARANTINE.csv` for owner adjudication.
