const { parseMigrationArgs, withMigrationDb } = require('./_migrationLib');

async function runReconcile(opts) {
  return withMigrationDb(opts, async (db) => {
    const [
      unnormalizedRoles,
      feesMissingDualRef,
      attendanceMissingBaseline,
      ledgerCount,
      checkpointsCount,
    ] = await Promise.all([
      db.collection('users').countDocuments({ role: { $in: ['collegeAdmin', 'superadmin'] } }),
      db.collection('fees').countDocuments({
        $or: [
          { userId: { $exists: false }, studentId: { $exists: true } },
          { studentId: { $exists: false }, userId: { $exists: true } },
        ],
      }),
      db.collection('attendance_records').countDocuments({ originalStatus: { $exists: false } }),
      db.collection('migration_ledger').countDocuments({}),
      db.collection('migration_checkpoints').countDocuments({}),
    ]);

    const ok = unnormalizedRoles === 0 && feesMissingDualRef === 0 && attendanceMissingBaseline === 0;
    return {
      ok,
      unnormalizedRoles,
      feesMissingDualRef,
      attendanceMissingBaseline,
      ledgerCount,
      checkpointsCount,
    };
  });
}

if (require.main === module) {
  const opts = parseMigrationArgs();
  runReconcile(opts)
    .then((res) => {
      console.log(JSON.stringify(res, null, 2));
      process.exit(res.ok ? 0 : 1);
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}

module.exports = { runReconcile };
