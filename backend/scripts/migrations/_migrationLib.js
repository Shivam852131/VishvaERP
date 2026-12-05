const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { ObjectId } = mongoose.Types;

function parseMigrationArgs(argv = process.argv.slice(2)) {
  const apply = argv.includes('--apply');
  const dryRun = !apply || argv.includes('--dry-run');
  const batchArg = argv.find((a) => a.startsWith('--batch-size='));
  const batchSize = Math.max(10, Math.min(2000, parseInt(batchArg ? batchArg.split('=')[1] : '200', 10) || 200));
  const uriArg = argv.find((a) => a.startsWith('--uri='));
  const mongoUri = uriArg ? uriArg.slice('--uri='.length) : (process.env.MIGRATION_MONGO_URI || process.env.MONGO_URI || '');
  const runArg = argv.find((a) => a.startsWith('--run-id='));
  const runId = runArg ? runArg.slice('--run-id='.length) : `mig_${Date.now()}`;
  const outDirArg = argv.find((a) => a.startsWith('--out-dir='));
  const outDir = outDirArg ? path.resolve(outDirArg.slice('--out-dir='.length)) : path.resolve(__dirname);
  const confirmProd = argv.includes('--i-understand-production') && process.env.CONFIRM_MIGRATION_APPLY === 'YES';
  return { apply, dryRun, batchSize, mongoUri, runId, outDir, confirmProd };
}

function isLocalMongoUri(uri) {
  return /^mongodb(\+srv)?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(String(uri || '').trim());
}

function assertSafeMigrationTarget(opts) {
  if (!opts.mongoUri) {
    throw new Error('Refusing migration: no MONGO_URI / --uri specified.');
  }
  if (opts.apply && !opts.dryRun) {
    const isProdEnv = process.env.NODE_ENV === 'production';
    if ((isProdEnv || !isLocalMongoUri(opts.mongoUri)) && !opts.confirmProd) {
      throw new Error(
        'SAFETY ABORT: --apply against non-local or production MongoDB requires --i-understand-production and CONFIRM_MIGRATION_APPLY=YES.'
      );
    }
  }
}

async function withMigrationDb(opts, fn) {
  assertSafeMigrationTarget(opts);
  const conn = await mongoose.createConnection(opts.mongoUri, { serverSelectionTimeoutMS: 5000 }).asPromise();
  try {
    return await fn(conn.db, conn);
  } finally {
    await conn.close();
  }
}

function sanitizeCsvCell(val) {
  let str = val == null ? '' : String(val);
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
  if (/[",\n\r]/.test(str)) str = `"${str.replace(/"/g, '""')}"`;
  return str;
}

function writeCsvRows(filePath, headers, rows) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const lines = [headers.map(sanitizeCsvCell).join(',')];
  for (const r of rows) {
    lines.push(headers.map((h) => sanitizeCsvCell(r[h])).join(','));
  }
  fs.writeFileSync(filePath, `${lines.join('\n')}\n`, 'utf8');
}

async function saveCheckpoint(db, scriptName, lastId, processedCount, stats = {}) {
  await db.collection('migration_checkpoints').updateOne(
    { scriptName },
    { $set: { scriptName, lastId: lastId ? String(lastId) : null, processedCount, stats, updatedAt: new Date().toISOString() } },
    { upsert: true }
  );
}

async function recordLedgerEntry(db, entry) {
  await db.collection('migration_ledger').insertOne({
    ...entry,
    recordedAt: new Date().toISOString(),
  });
}

module.exports = {
  ObjectId,
  parseMigrationArgs,
  isLocalMongoUri,
  assertSafeMigrationTarget,
  withMigrationDb,
  writeCsvRows,
  saveCheckpoint,
  recordLedgerEntry,
};
