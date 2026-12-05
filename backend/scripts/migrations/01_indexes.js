const { parseMigrationArgs, withMigrationDb, saveCheckpoint, recordLedgerEntry } = require('./_migrationLib');

const TARGET_INDEXES = [
  { col: 'users', spec: { collegeId: 1, role: 1 } },
  { col: 'users', spec: { collegeId: 1, email: 1 } },
  { col: 'courses', spec: { collegeId: 1, code: 1 } },
  { col: 'fees', spec: { collegeId: 1, userId: 1 } },
  { col: 'fees', spec: { collegeId: 1, studentId: 1 } },
  { col: 'fee_payments', spec: { collegeId: 1, createdAt: -1 } },
  { col: 'fee_payments', spec: { razorpayPaymentId: 1 } },
  { col: 'processed_payments', spec: { paymentId: 1 }, opts: { unique: true, sparse: true } },
  { col: 'attendance_records', spec: { collegeId: 1, courseId: 1, date: 1, studentId: 1 } },
  { col: 'attendance_sessions', spec: { collegeId: 1, isActive: 1, createdAt: -1 } },
  { col: 'attendance_audit_log', spec: { recordId: 1, createdAt: -1 } },
  { col: 'security_audit_log', spec: { collegeId: 1, createdAt: -1 } },
];

async function runIndexes(opts) {
  return withMigrationDb(opts, async (db) => {
    const plan = [];
    let created = 0;
    for (const item of TARGET_INDEXES) {
      const existing = await db.collection(item.col).indexes().catch(() => []);
      const keysStr = JSON.stringify(item.spec);
      const found = existing.some((ix) => JSON.stringify(ix.key) === keysStr);
      plan.push({ collection: item.col, keys: item.spec, exists: found });
      if (!found && opts.apply && !opts.dryRun) {
        await db.collection(item.col).createIndex(item.spec, item.opts || {});
        created += 1;
        await recordLedgerEntry(db, {
          runId: opts.runId,
          script: '01_indexes',
          collection: item.col,
          action: 'createIndex',
          keys: item.spec,
        });
      }
    }
    if (opts.apply && !opts.dryRun) {
      await saveCheckpoint(db, '01_indexes', null, created, { planned: plan.length });
    }
    return { dryRun: opts.dryRun, planned: plan.length, created, plan };
  });
}

if (require.main === module) {
  const opts = parseMigrationArgs();
  runIndexes(opts)
    .then((res) => { console.log(JSON.stringify(res, null, 2)); process.exit(0); })
    .catch((err) => { console.error(err.message); process.exit(1); });
}

module.exports = { runIndexes };
