const path = require('path');
const { parseMigrationArgs, withMigrationDb, writeCsvRows, saveCheckpoint, recordLedgerEntry } = require('./_migrationLib');

async function runIdentityAndCoursesQuarantine(opts) {
  return withMigrationDb(opts, async (db) => {
    const quarantineRows = [];

    // 1. Detect duplicate lowercase emails across users
    const dupEmails = await db.collection('users').aggregate([
      { $project: { emailLower: { $toLower: '$email' }, collegeId: 1, role: 1 } },
      { $group: { _id: '$emailLower', count: { $sum: 1 }, ids: { $push: '$_id' } } },
      { $match: { count: { $gt: 1 } } },
    ]).toArray();
    for (const d of dupEmails) {
      quarantineRows.push({
        entity: 'users',
        conflictKey: d._id,
        reason: `Duplicate email (${d.count} records)`,
        docIds: d.ids.map(String).join(';'),
        action: 'MANUAL_REVIEW_REQUIRED',
      });
    }

    // 2. Detect duplicate (collegeId, courseCode) across courses
    const dupCourses = await db.collection('courses').aggregate([
      { $project: { cidStr: { $toString: '$collegeId' }, codeUpper: { $toUpper: '$code' } } },
      { $group: { _id: { collegeId: '$cidStr', code: '$codeUpper' }, count: { $sum: 1 }, ids: { $push: '$_id' } } },
      { $match: { count: { $gt: 1 } } },
    ]).toArray();
    for (const c of dupCourses) {
      quarantineRows.push({
        entity: 'courses',
        conflictKey: `${c._id.collegeId}:${c._id.code}`,
        reason: `Duplicate course code (${c.count} records)`,
        docIds: c.ids.map(String).join(';'),
        action: 'MANUAL_REVIEW_REQUIRED',
      });
    }

    const csvPath = path.join(opts.outDir, 'MIGRATION_QUARANTINE.csv');
    if (opts.apply && !opts.dryRun) {
      writeCsvRows(csvPath, ['entity', 'conflictKey', 'reason', 'docIds', 'action'], quarantineRows);
      await recordLedgerEntry(db, {
        runId: opts.runId,
        script: '05_identity_and_courses_quarantine',
        quarantinedCount: quarantineRows.length,
        csvPath,
      });
      await saveCheckpoint(db, '05_identity_and_courses_quarantine', null, quarantineRows.length);
    }

    return { dryRun: opts.dryRun, quarantinedCount: quarantineRows.length, csvPath, quarantineRows };
  });
}

if (require.main === module) {
  const opts = parseMigrationArgs();
  runIdentityAndCoursesQuarantine(opts)
    .then((res) => { console.log(JSON.stringify(res, null, 2)); process.exit(0); })
    .catch((err) => { console.error(err.message); process.exit(1); });
}

module.exports = { runIdentityAndCoursesQuarantine };
