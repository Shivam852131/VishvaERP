const { parseMigrationArgs, withMigrationDb, recordLedgerEntry } = require('./_migrationLib');

async function runRollback(opts) {
  return withMigrationDb(opts, async (db) => {
    const filter = {
      beforePatch: { $exists: true },
      docId: { $exists: true },
      collection: { $exists: true },
      rolledBack: { $ne: true },
    };
    if (opts.runId && !opts.runId.startsWith('mig_')) {
      filter.runId = opts.runId;
    }

    const entries = await db.collection('migration_ledger').find(filter).toArray();
    let reverted = 0;

    if (opts.apply && !opts.dryRun) {
      for (const e of entries) {
        const $set = {};
        const $unset = {};
        for (const [k, v] of Object.entries(e.beforePatch || {})) {
          if (v === undefined || v === null) $unset[k] = '';
          else $set[k] = v;
        }
        const update = {};
        if (Object.keys($set).length) update.$set = $set;
        if (Object.keys($unset).length) update.$unset = $unset;
        if (Object.keys(update).length) {
          await db.collection(e.collection).updateOne({ _id: e.docId }, update);
        }
        await db.collection('migration_ledger').updateOne(
          { _id: e._id },
          { $set: { rolledBack: true, rolledBackAt: new Date().toISOString() } }
        );
        reverted += 1;
      }
      await recordLedgerEntry(db, {
        runId: opts.runId,
        script: '07_rollback',
        action: 'rollback',
        revertedCount: reverted,
      });
    }

    return { dryRun: opts.dryRun, candidates: entries.length, reverted };
  });
}

if (require.main === module) {
  const opts = parseMigrationArgs();
  runRollback(opts)
    .then((res) => { console.log(JSON.stringify(res, null, 2)); process.exit(0); })
    .catch((err) => { console.error(err.message); process.exit(1); });
}

module.exports = { runRollback };
