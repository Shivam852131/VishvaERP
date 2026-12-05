const { parseMigrationArgs, withMigrationDb, saveCheckpoint, recordLedgerEntry } = require('./_migrationLib');

const ROLE_MAP = {
  collegeAdmin: 'college_admin',
  superadmin: 'super_admin',
};

async function runNormalizeDatesAndRoles(opts) {
  return withMigrationDb(opts, async (db) => {
    const usersCol = db.collection('users');
    const query = { role: { $in: Object.keys(ROLE_MAP) } };
    const totalCandidates = await usersCol.countDocuments(query);
    let updated = 0;

    if (opts.apply && !opts.dryRun) {
      const cursor = usersCol.find(query).batchSize(opts.batchSize);
      while (await cursor.hasNext()) {
        const doc = await cursor.next();
        const nextRole = ROLE_MAP[doc.role];
        if (!nextRole) continue;
        await usersCol.updateOne(
          { _id: doc._id, role: doc.role },
          { $set: { role: nextRole, legacyRole: doc.role } }
        );
        await recordLedgerEntry(db, {
          runId: opts.runId,
          script: '02_normalize_dates_and_roles',
          collection: 'users',
          docId: doc._id,
          beforePatch: { role: doc.role },
          afterPatch: { role: nextRole },
        });
        updated += 1;
        if (updated % opts.batchSize === 0) {
          await saveCheckpoint(db, '02_normalize_dates_and_roles', doc._id, updated);
        }
      }
      await saveCheckpoint(db, '02_normalize_dates_and_roles', null, updated, { totalCandidates });
    }

    return { dryRun: opts.dryRun, totalCandidates, updated };
  });
}

if (require.main === module) {
  const opts = parseMigrationArgs();
  runNormalizeDatesAndRoles(opts)
    .then((res) => { console.log(JSON.stringify(res, null, 2)); process.exit(0); })
    .catch((err) => { console.error(err.message); process.exit(1); });
}

module.exports = { runNormalizeDatesAndRoles };
