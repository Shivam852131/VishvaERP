const { parseMigrationArgs, withMigrationDb, saveCheckpoint, recordLedgerEntry } = require('./_migrationLib');

async function runFeesDualFields(opts) {
  return withMigrationDb(opts, async (db) => {
    const feesCol = db.collection('fees');
    const query = {
      $or: [
        { userId: { $exists: false }, studentId: { $exists: true } },
        { studentId: { $exists: false }, userId: { $exists: true } },
        { type: { $exists: false }, feeType: { $exists: true } },
        { feeType: { $exists: false }, type: { $exists: true } },
      ],
    };
    const candidates = await feesCol.countDocuments(query);
    let updated = 0;

    if (opts.apply && !opts.dryRun) {
      const cursor = feesCol.find(query).batchSize(opts.batchSize);
      while (await cursor.hasNext()) {
        const fee = await cursor.next();
        const patch = {};
        const beforePatch = {};
        if (!fee.userId && fee.studentId) {
          beforePatch.userId = undefined;
          patch.userId = fee.studentId;
        }
        if (!fee.studentId && fee.userId) {
          beforePatch.studentId = undefined;
          patch.studentId = fee.userId;
        }
        if (!fee.type && fee.feeType) {
          beforePatch.type = undefined;
          patch.type = fee.feeType;
        }
        if (!fee.feeType && fee.type) {
          beforePatch.feeType = undefined;
          patch.feeType = ['tuition', 'hostel', 'transport', 'library', 'lab', 'exam', 'development', 'exam-retake', 'sports', 'other']
            .includes(String(fee.type).toLowerCase()) ? String(fee.type).toLowerCase() : 'other';
        }
        if (!Object.keys(patch).length) continue;

        await feesCol.updateOne({ _id: fee._id }, { $set: patch });
        await recordLedgerEntry(db, {
          runId: opts.runId,
          script: '03_fees_dual_fields',
          collection: 'fees',
          docId: fee._id,
          beforePatch,
          afterPatch: patch,
        });
        updated += 1;
        if (updated % opts.batchSize === 0) {
          await saveCheckpoint(db, '03_fees_dual_fields', fee._id, updated);
        }
      }
      await saveCheckpoint(db, '03_fees_dual_fields', null, updated, { candidates });
    }

    return { dryRun: opts.dryRun, candidates, updated };
  });
}

if (require.main === module) {
  const opts = parseMigrationArgs();
  runFeesDualFields(opts)
    .then((res) => { console.log(JSON.stringify(res, null, 2)); process.exit(0); })
    .catch((err) => { console.error(err.message); process.exit(1); });
}

module.exports = { runFeesDualFields };
