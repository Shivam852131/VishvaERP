# MIGRATION & DATA RECONCILIATION PLAN — Zero-Loss Consolidation

**Phase 14 deliverable** · Generated: 2026-12-04 · Status: **IMPLEMENTED & LOCALLY TESTED (`tests/migrations.test.js` 5/5 passed)** — production execution awaits owner authorization; see [CENTRAL_DATABASE_MIGRATION_PLAN.md](CENTRAL_DATABASE_MIGRATION_PLAN.md) and [ROLLBACK_RUNBOOK.md](ROLLBACK_RUNBOOK.md).

Builds on: `DATABASE_COMPATIBILITY_MATRIX.md` (field maps, risk register R1–R10,
quantine categories Q1–Q7), `DATABASE_ACCESS_STRATEGY.md` (index/schema rules),
`PAYMENTS_SUBSCRIPTION_CONSOLIDATION.md` §7 (money rules).

---

## 1. Non-negotiable rules

1. **No deletion, no in-place destructive rewrite.** Every transform is additive
   (new fields alongside old) or reversible (old value preserved in the document's
   `_migration` block or the ledger).
2. **Dry-run before every write batch.** Each script has `--dry-run` (default) and
   requires `--apply` explicitly; dry-run output = exactly what apply would do.
3. **Ledger for every transformed document:** `{collection, docId, field, oldValue,
   newValue, batch, ts, scriptVersion}` in `migration_ledger` — the rollback source of
   truth.
4. **Quarantine over guessing.** Anything matching Phase 5 Q1–Q7 categories is
   *reported and skipped*, never auto-fixed.
5. **Backups before first write:** `mongodump` of affected collections to owner-designated
   storage (owner-run; this plan defines the step, not the credentials).
6. **Reconciliation after every batch:** document counts + per-field null/duplicate
   counts must match the dry-run projection exactly, else the batch is rolled back.
7. **Production guard:** scripts refuse `NODE_ENV=production` without
   `--i-understand-production` + explicit collection allow-list (SEC-11 class fix).

## 2. Preconditions (blocking gates)

| # | Precondition | Source |
|---|---|---|
| G1 | Owner confirms whether both services share one Atlas cluster/DB (env not read) | Phase 6 §8.1 |
| G2 | Phase 6 canonical choice approved | Phase 6 §8.2 |
| G3 | Read-only DB inventory produced: collections, counts, indexes, duplicate-email report, money-unit sample, ISO-string field inventory | §3 |
| G4 | SEC-03 encryption-key inventory complete (which key encrypted `payment_configs`) | Phase 13 P1 |
| G5 | Wave 0–4 code deployed to **staging** against a restored copy (not prod) | Phase 15 |
| G6 | `mongodump` taken and restore-tested | §1.5 |

**No migration step runs until G1–G6 are checked off.**

## 3. Step 0 — Read-only inventory (runs first, writes only a report)

Script class: `migration/00_inventory.js` (read-only by construction — no `update*` calls).
Produces `MIGRATION_INVENTORY.md` + CSVs:
- Collection list + document counts (both naming variants, e.g. `subjects` vs `courses`).
- Index dump per collection (`listIndexes`) → diff vs target index set (Phase 8 §5).
- Duplicate email report across identity candidates (never auto-merge — Q2).
- ISO-string vs Date field inventory per collection (R5) — samples + counts.
- `fees` shape split: docs with only `studentId`, only `userId`, both, neither (R1).
- Money-unit sample: 50 random amounts per money field + observed decimal patterns (R9).
- `collegeId` null/missing counts per collection (Q1/R8).
- `courses` provenance classification attempt (subject-mirror markers vs native) (R4).
- Attendance rows whose `subjectId` no longer resolves (Q5).
- Receipt-number uniqueness check (R10).

## 4. Step sequence (each step = dry-run → apply → reconcile → ledger sign-off)

```
S0 inventory (§3, read-only)
S1 backup + restore-test (owner-run)
S2 index reconciliation — create missing indexes only (idempotent createIndex);
   never drop an existing index in this phase (drops only after Phase 17 proves unused)
S3 type normalization (additive): add Date-typed shadow fields alongside ISO strings
   (e.g. createdAt_date = new Date(createdAt)); reads switch in code (Phase 8 §3);
   original strings untouched until S8
S4 dual-field backfill (fees): where only userId exists → set studentId = userId
   (same document, reversible via ledger; NOT a cross-doc merge)
   where only studentId exists → set userId = studentId (android readers)
S5 tenant backfill candidates: rows with collegeId null are QUARANTINED (Q1) —
   script only produces the assignment worksheet for the owner; no guessing
S6 identity mapping: candidate pairs (same email) listed for owner approval per batch;
   approved pairs get `identity_map` documents (sourceId, targetId, approvedBy, ts);
   user documents themselves are NOT merged — accounts stay separate unless owner
   explicitly orders merge with a documented procedure (default: keep both, link via map)
S7 hierarchy adoption: android collections (academic_sessions, programs, branches,
   sections, course_enrollments) become canonical — no transform needed for website
   side (it has none); website `subjects` rows classified against `courses` (R4):
   same-entity (bridge-created, _id preserved) → keep; ambiguous → quarantine list
S8 conversion commit (only after S2–S7 reconcile clean): shadow fields promoted,
   ISO strings retired per collection in small batches with ledger entries;
   rollback = restore shadow→primary from ledger
S9 reconciliation report: per-collection counts before/after, field-level
   before/after samples, quarantine counts, ledger totals → sign-off artifact
```

**Ordering rationale:** indexes first (everything else relies on them); additive
transforms before read-path switches; irreversible steps (S8) last, only after two clean
reconciliations.

## 5. Ledger & rollback

**Ledger document** (`migration_ledger`):
```json
{ "_id": "<uuid>", "batch": "S4-fees-003", "scriptVersion": "1.0.0",
  "collection": "fees", "docId": "...", "op": "setField",
  "field": "studentId", "oldValue": null, "newValue": "...",
  "ts": "...", "revertedAt": null }
```

**Rollback levels:**
| Level | Trigger | Procedure |
|---|---|---|
| L1 single doc | reconcile mismatch on one doc | inverse op from ledger entry; mark `revertedAt` |
| L2 batch | batch reconcile fails | reverse all ledger entries of the batch (newest first); re-run dry-run to diagnose |
| L3 step | repeated L2 failure or unexpected counts | revert all batches of the step; hold step; report |
| L4 full | anything touches money/auth incorrectly **or** restore drill fails | `mongodump` restore of affected collections (S1 backup), code rollback to previous wave, incident report |
| Cutover | post-cutover defect | **rollback runbook Phase 21**: clients point back to Android service (standby) / previous canonical deploy; data written during the window is reconciled forward from app logs + ledger before retry |

**Never roll back by re-running forward scripts** — always inverse-from-ledger or
restore-from-backup.

## 6. Reconciliation checks (automated per batch)

1. `countDocuments` per affected collection == dry-run projection.
2. Field-null counts (e.g., fees missing owner field) == projection.
3. Uniqueness assertions: email, receiptNo, `processed_payments._id` — count of
   violations == 0 (or == pre-existing quarantine count).
4. Sample diff: 20 random docs re-read; old values still present where required
   (additive-phase invariant).
5. Money totals: sum(amount) per college before == after (additive phases must not
   change any amount).
6. Referential spot-checks: 20 random attendance/fee/payment docs — all refs resolve
   or are on the quarantine list.
7. Ledger row count == number of writes performed (no out-of-band edits).

Any failure → L2 rollback of that batch (rule 6 of §1).

## 7. Reconciliation *between systems* (while two backends still run)

During T1 (Phase 7 §8) both the canonical service and the standby Android service may
write the same shared DB:

- **Write partition by module:** each module has exactly one *writer* (the canonical
  service after its wave completes; the Android service before). Waves publish the
  partition table; no module has two writers at once.
- **The existing `crossPlatformSync` bridge** remains the web→mobile mirror until the
  wave's merged schema makes it redundant (Phase 11 Wave 7 exit) — its `console.warn`
  error-swallowing is replaced with a reconciliation job that counts mirror divergence
  per handler and alerts (Phase 5 R7).
- **Daily divergence report** during T1: per shared collection, count docs where the
  mirrored fields disagree; must be 0 for bridged domains; any non-zero → investigate
  before the next wave starts (blocks progression).
- Android-service standby (no writes after cutover decision) — from cutover rehearsal
  onward the Android service runs read-only? **No** — it keeps full behavior until
  cutover; the partition table prevents double-writes, not the service's capability.

## 8. Quarantine handling (Q1–Q7 from Phase 5)

| Category | Handling |
|---|---|
| Q1 null `collegeId` | worksheet for owner tenant assignment; excluded from tenant-merged reads (fail-closed already returns nothing for them) |
| Q2 duplicate emails | identity-map candidates; never auto-merge (§4 S6) |
| Q3 ambiguous `courses` | classified in S7; ambiguous → excluded from hierarchy reads until owner classifies |
| Q4 fees with one owner field | S4 fills the other (same value, same doc) — this is *completion*, not merge; docs with **conflicting** values (both present but different) → quarantine |
| Q5 orphan attendance refs | read path degrades gracefully (subject shown as unresolved id); no deletion |
| Q6 unparseable timestamps | quarantined, original preserved, reported |
| Q7 non-canonical roles | kept in enum (Phase 9), flagged for RBAC decision — no rewrite |

Quarantine output: `MIGRATION_QUARANTINE.csv` (collection, docId, category, reason,
suggested action) — owner-facing, updated each step.

## 9. Success criteria (migration exit gate for Phase 15/21)

- [ ] All S0–S9 steps applied with clean reconciliation (§6 checks all green).
- [ ] `MIGRATION_INVENTORY.md`, `MIGRATION_QUARANTINE.csv`, ledger export attached.
- [ ] Zero document deletions attributable to migration (count proof).
- [ ] Money sums identical pre/post (per college).
- [ ] Restore drill completed (S1) with measured RTO.
- [ ] Owner sign-off on quarantine dispositions.

## 10. UNVERIFIED

- Whether the databases are already shared (G1) — determines whether S2–S8 operate on
  one DB or two (two-DB variant: same steps per DB + cross-DB identity mapping first).
- Existing duplicate data blocking unique indexes (S2 may surface these — resolution is
  quarantine + owner decision, never auto-dedup).
- Replica-set status (transactions, Phase 8 §6).
- Atlas tier/connection limits for dump/restore and batch sizes (owner).

**Phase 14 gate:** ✅ rules + blocking gates · read-only inventory spec · 10-step
sequence with ordering rationale · 4-level rollback model · 7 automated reconciliation
checks · dual-writer partition strategy · quarantine dispositions · exit criteria.
