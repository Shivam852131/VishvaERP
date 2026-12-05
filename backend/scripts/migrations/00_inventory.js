const { parseMigrationArgs, withMigrationDb } = require('./_migrationLib');

async function runInventory(opts) {
  return withMigrationDb(opts, async (db) => {
    const collections = await db.listCollections().toArray();
    const names = collections.map((c) => c.name).sort();
    const counts = {};
    for (const name of names) {
      counts[name] = await db.collection(name).countDocuments({});
    }
    const [stringCollegeFees, legacyRoleUsers, snakeRoleUsers, unAuditedRecords] = await Promise.all([
      counts.fees ? db.collection('fees').countDocuments({ collegeId: { $type: 'string' } }) : 0,
      counts.users ? db.collection('users').countDocuments({ role: { $in: ['collegeAdmin', 'superadmin'] } }) : 0,
      counts.users ? db.collection('users').countDocuments({ role: { $in: ['college_admin', 'super_admin'] } }) : 0,
      counts.attendance_records ? db.collection('attendance_records').countDocuments({ originalStatus: { $exists: false } }) : 0,
    ]);
    return {
      mode: 'read-only-inventory',
      collectionCount: names.length,
      counts,
      anomalies: {
        stringCollegeFees,
        legacyRoleUsers,
        snakeRoleUsers,
        unAuditedAttendanceRecords: unAuditedRecords,
      },
    };
  });
}

if (require.main === module) {
  const opts = parseMigrationArgs();
  runInventory(opts)
    .then((res) => {
      console.log(JSON.stringify(res, null, 2));
      process.exit(0);
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}

module.exports = { runInventory };
