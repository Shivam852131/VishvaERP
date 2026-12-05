const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const mongoose = require('mongoose');
const { ObjectId } = mongoose.Types;

const { parseMigrationArgs, assertSafeMigrationTarget } = require('../backend/scripts/migrations/_migrationLib');
const { runInventory } = require('../backend/scripts/migrations/00_inventory');
const { runIndexes } = require('../backend/scripts/migrations/01_indexes');
const { runNormalizeDatesAndRoles } = require('../backend/scripts/migrations/02_normalize_dates_and_roles');
const { runFeesDualFields } = require('../backend/scripts/migrations/03_fees_dual_fields');
const { runAttendanceAuditBackfill } = require('../backend/scripts/migrations/04_attendance_audit_backfill');
const { runIdentityAndCoursesQuarantine } = require('../backend/scripts/migrations/05_identity_and_courses_quarantine');
const { runReconcile } = require('../backend/scripts/migrations/06_reconcile');
const { runRollback } = require('../backend/scripts/migrations/07_rollback');

const TEST_URI = 'mongodb://127.0.0.1:27017/vishva_erp_migrations_test';

async function runTests() {
  console.log('\n===============================================================');
  console.log(' VISHVA ERP - SAFE DATABASE MIGRATION & ROLLBACK SUITE');
  console.log('===============================================================\n');

  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'vishva-mig-'));
  const conn = await mongoose.createConnection(TEST_URI, { serverSelectionTimeoutMS: 5000 }).asPromise();
  const db = conn.db;
  await db.dropDatabase();

  const collegeId = new ObjectId();
  const stuId = new ObjectId();
  await db.collection('users').insertMany([
    { name: 'Admin Web', email: 'adm@mig.edu', role: 'collegeAdmin', collegeId },
    { name: 'Dup User 1', email: 'dup@mig.edu', role: 'student', collegeId },
    { name: 'Dup User 2', email: 'DUP@mig.edu', role: 'student', collegeId },
  ]);
  await db.collection('courses').insertMany([
    { collegeId, code: 'CS101', name: 'Intro 1' },
    { collegeId, code: 'CS101', name: 'Intro Dup' },
  ]);
  await db.collection('fees').insertMany([
    { collegeId, studentId: stuId, feeType: 'tuition', amount: 1000, status: 'pending' },
    { collegeId, userId: stuId, type: 'hostel', amount: 50000, status: 'pending' },
  ]);
  await db.collection('attendance_records').insertMany([
    { collegeId, studentId: stuId, courseId: new ObjectId(), date: '2026-12-01', status: 'present' },
  ]);

  // 1. Safety guard rejects non-local --apply without explicit production confirm flags
  assert.throws(() => {
    assertSafeMigrationTarget({ apply: true, dryRun: false, mongoUri: 'mongodb+srv://prod.example.com/erp', confirmProd: false });
  }, /SAFETY ABORT/);
  console.log('  [PASS] Production / non-local URI guard aborts unconfirmed --apply');

  // 2. Default mode is dry-run and performs ZERO mutations
  const dryOpts = { ...parseMigrationArgs(['--dry-run', `--uri=${TEST_URI}`, `--out-dir=${tmpOut}`]) };
  const inv0 = await runInventory(dryOpts);
  assert.strictEqual(inv0.anomalies.legacyRoleUsers, 1);
  assert.strictEqual(inv0.anomalies.unAuditedAttendanceRecords, 1);

  const dryRoles = await runNormalizeDatesAndRoles(dryOpts);
  assert.strictEqual(dryRoles.dryRun, true);
  assert.strictEqual(dryRoles.updated, 0);
  const stillLegacy = await db.collection('users').countDocuments({ role: 'collegeAdmin' });
  assert.strictEqual(stillLegacy, 1, 'Dry-run must never mutate database');
  console.log('  [PASS] Dry-run default mode performs zero database mutations');

  // 3. Apply all migrations cleanly & check idempotent second run
  const applyOpts = { ...parseMigrationArgs(['--apply', '--batch-size=25', `--uri=${TEST_URI}`, `--out-dir=${tmpOut}`, '--run-id=test_run_1']) };
  await runIndexes(applyOpts);
  const r2 = await runNormalizeDatesAndRoles(applyOpts);
  assert.strictEqual(r2.updated, 1);
  const r3 = await runFeesDualFields(applyOpts);
  assert.strictEqual(r3.updated, 2);
  const r4 = await runAttendanceAuditBackfill(applyOpts);
  assert.strictEqual(r4.backfilled, 1);
  const r5 = await runIdentityAndCoursesQuarantine(applyOpts);
  assert.strictEqual(r5.quarantinedCount, 2);
  assert(fs.existsSync(r5.csvPath), 'Quarantine CSV must be written');

  // Idempotent re-run must apply 0 changes
  const r2Again = await runNormalizeDatesAndRoles(applyOpts);
  const r3Again = await runFeesDualFields(applyOpts);
  const r4Again = await runAttendanceAuditBackfill(applyOpts);
  assert.strictEqual(r2Again.updated, 0);
  assert.strictEqual(r3Again.updated, 0);
  assert.strictEqual(r4Again.backfilled, 0);
  console.log('  [PASS] Bounded --apply transforms records + quarantines conflicts + re-run is idempotent (0 changes)');

  // 4. Reconcile passes cleanly
  const rec = await runReconcile(applyOpts);
  assert.strictEqual(rec.ok, true, JSON.stringify(rec));
  console.log('  [PASS] 06_reconcile verifies 0 remaining unnormalized/unaudited records');

  // 5. Rollback restores prior role & clears added fields without deleting records
  const rb = await runRollback(applyOpts);
  assert.strictEqual(rb.reverted, 4);
  const restoredWebAdmin = await db.collection('users').countDocuments({ role: 'collegeAdmin' });
  assert.strictEqual(restoredWebAdmin, 1);
  const totalUsers = await db.collection('users').countDocuments({});
  assert.strictEqual(totalUsers, 3, 'Rollback must never delete user records');
  console.log('  [PASS] 07_rollback cleanly restores prior field state with zero data loss');

  await db.dropDatabase();
  await conn.close();
  fs.rmSync(tmpOut, { recursive: true, force: true });
  console.log('\nMigration Suite Summary: 5/5 passed (100%)\n');
}

runTests().catch((err) => {
  console.error('Migration suite error:', err);
  process.exit(1);
});
