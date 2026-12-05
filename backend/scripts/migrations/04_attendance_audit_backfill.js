const { parseMigrationArgs, withMigrationDb, saveCheckpoint, recordLedgerEntry } = require('./_migrationLib');

async function runAttendanceAuditBackfill(opts) {
  return withMigrationDb(opts, async (db) => {
    const recCol = db.collection('attendance_records');
    const query = { originalStatus: { $exists: false } };
    const candidates = await recCol.countDocuments(query);
    let backfilled = 0;

    if (opts.apply && !opts.dryRun) {
      const cursor = recCol.find(query).batchSize(opts.batchSize);
      while (await cursor.hasNext()) {
        const rec = await cursor.next();
        const baselineStatus = rec.status || 'present';
        await recCol.updateOne(
          { _id: rec._id, originalStatus: { $exists: false } },
          { $set: { originalStatus: baselineStatus } }
        );
        await recordLedgerEntry(db, {
          runId: opts.runId,
          script: '04_attendance_audit_backfill',
          collection: 'attendance_records',
          docId: rec._id,
          beforePatch: { originalStatus: undefined },
          afterPatch: { originalStatus: baselineStatus },
        });
        backfilled += 1;
        if (backfilled % opts.batchSize === 0) {
          await saveCheckpoint(db, '04_attendance_audit_backfill', rec._id, backfilled);
        }
      }
      await saveCheckpoint(db, '04_attendance_audit_backfill', null, backfilled, { candidates });
    }

    return { dryRun: opts.dryRun, candidates, backfilled };
  });
}

if (require.main === module) {
  const opts = parseMigrationArgs();
  runAttendanceAuditBackfill(opts)
    .then((res) => { console.log(JSON.stringify(res, null, 2)); process.exit(0); })
    .catch((err) => { console.error(err.message); process.exit(1); });
}

module.exports = { runAttendanceAuditBackfill };
