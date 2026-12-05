process.env.DISABLE_AUTO_START = 'true';
process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_GENERAL = '100000';
process.env.RATE_LIMIT_AUTH = '10000';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'staging-pilot-jwt-secret-0123456789abcdef012345';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'staging-pilot-refresh-secret-0123456789abcdef';
process.env.MASTER_ENCRYPTION_KEY = process.env.MASTER_ENCRYPTION_KEY || 'staging-pilot-master-key-0123456789abcdef01';
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/vishva_erp_staging_pilot';

const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const mongoose = require('mongoose');
const app = require('../../backend/server');
const College = require('../../backend/models/College');
const User = require('../../backend/models/User');
const { seedStagingPilot } = require('../../backend/scripts/stagingPilot');

const BENCH_PORT = 5066;
const BASE_URL = `http://127.0.0.1:${BENCH_PORT}`;
const ROOT = path.resolve(__dirname, '../..');

function runChild(cmd, args, label) {
  console.log(`\n>>> Running ${label}: ${cmd} ${args.join(' ')}`);
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd: ROOT,
      stdio: 'inherit',
      shell: process.platform === 'win32' && cmd.endsWith('.cmd'),
      env: {
        ...process.env,
        NODE_ENV: 'test',
        BASE_URL,
        E2E_BASE_URL: BASE_URL,
        PW_CHANNEL: process.env.PW_CHANNEL || (process.platform === 'win32' ? 'chrome' : ''),
        PW_VIDEO: process.env.PW_VIDEO || (process.platform === 'win32' ? 'off' : 'retain-on-failure'),
        MONGO_URI: process.env.MONGO_URI,
        PORT: String(BENCH_PORT),
      },
    });
    child.on('close', (code) => resolve(code ?? 1));
    child.on('error', () => resolve(1));
  });
}

async function main() {
  const { tenants } = await seedStagingPilot();
  // Ensure Tech University E2E default users exist cleanly on College 0
  const c0 = tenants[0].college;
  const defaults = [
    { name: 'Admin User', email: 'admin@techuniversity.edu', password: 'Admin@123', role: 'collegeAdmin', collegeId: c0._id },
    { name: 'Prof Rajesh', email: 'rajesh@techuniversity.edu', password: 'Faculty@123', role: 'faculty', collegeId: c0._id },
    { name: 'Student One', email: 'student1@techuniversity.edu', password: 'Student@123', role: 'student', collegeId: c0._id, rollNo: 'TECH002' },
    { name: 'Parent One', email: 'parent1@example.com', password: 'Parent@123', role: 'parent', collegeId: c0._id },
  ];
  for (const u of defaults) {
    const exists = await User.findOne({ email: u.email });
    if (!exists) await User.create(u);
  }
  const stu1 = await User.findOne({ email: 'student1@techuniversity.edu' });
  const par1 = await User.findOne({ email: 'parent1@example.com' });
  if (stu1 && par1) {
    par1.children = [stu1._id];
    await par1.save();
    stu1.parentId = par1._id;
    await stu1.save();
  }

  const server = app.server || http.createServer(app);
  await new Promise((r) => server.listen(BENCH_PORT, '127.0.0.1', r));
  console.log(`Central Staging Benchmark Server listening on ${BASE_URL}`);

  const results = {};
  try {
    results.securityE2E = await runChild('node', ['tests/security_e2e.test.js'], 'Security HTTP E2E');
    results.k6 = await runChild('C:\\Program Files\\k6\\k6.exe', [
      'run',
      'tests/load/vishva_erp_load.js',
      '-e', `BASE_URL=${BASE_URL}`,
      '--summary-export', 'tests/load/k6_summary.json',
    ], 'k6 Load Benchmark');
    const summaryPath = path.join(ROOT, 'tests/load/k6_summary.json');
    if (fs.existsSync(summaryPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
        if (parsed && parsed.setup_data) {
          parsed.setup_data = { adminToken: '[REDACTED]', studentToken: '[REDACTED]' };
          fs.writeFileSync(summaryPath, JSON.stringify(parsed, null, 2));
        }
      } catch {}
    }

    const npxBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    results.playwrightE2E = await runChild(npxBin, ['playwright', 'test'], 'Playwright Browser Smoke E2E');
  } finally {
    try { app.io?.close(); } catch {}
    await new Promise((r) => server.close(r));
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }

  console.log('\n=== STAGING BENCHMARKS & E2E EXIT CODES ===', JSON.stringify(results));
  if (results.securityE2E !== 0 || results.k6 !== 0 || results.playwrightE2E !== 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Benchmark harness fatal error:', err);
  process.exit(1);
});
