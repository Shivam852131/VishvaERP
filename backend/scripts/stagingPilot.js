/**
 * Synthetic Multi-College Staging Pilot Seed & Cross-Platform Smoke Runner
 * Always targets an isolated staging DB (default mongodb://127.0.0.1:27017/vishva_erp_staging_pilot).
 */
process.env.DISABLE_AUTO_START = 'true';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'staging-pilot-jwt-secret-0123456789abcdef012345';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'staging-pilot-refresh-secret-0123456789abcdef';
process.env.MASTER_ENCRYPTION_KEY = process.env.MASTER_ENCRYPTION_KEY || 'staging-pilot-master-key-0123456789abcdef01';
process.env.MONGO_URI = process.env.STAGING_MONGO_URI || 'mongodb://127.0.0.1:27017/vishva_erp_staging_pilot';

const http = require('http');
const assert = require('assert');
const mongoose = require('mongoose');
const app = require('../server');
const College = require('../models/College');
const User = require('../models/User');
const Course = require('../models/Course');
const Subscription = require('../models/Subscription');
const PaymentConfig = require('../models/PaymentConfig');
const Fee = require('../models/Fee');
const { AcademicSession, Program, Branch, CourseEnrollment } = require('../models/AcademicStructure');

function isLocalUri(uri) {
  return /^mongodb(\+srv)?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(String(uri || '').trim());
}

async function seedStagingPilot() {
  if (!isLocalUri(process.env.MONGO_URI)) {
    throw new Error('SAFETY ABORT: stagingPilot.js only runs against localhost staging MongoDB');
  }

  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.db.dropDatabase();

  const future = new Date(Date.now() + 365 * 86400000);
  const tenants = [];

  // Super Admin for platform + Playwright smoke alignment
  const rootSuper = await User.create({
    name: 'Platform Super Admin',
    email: 'superadmin@vishvaerp.com',
    password: 'SuperAdmin@123',
    role: 'superadmin',
  });

  const defs = [
    { name: 'Tech University Pilot', code: 'TECHU', slug: 'techu', emailPrefix: 'techu' },
    { name: 'National Engineering College', code: 'NATENG', slug: 'nateng', emailPrefix: 'nateng' },
    { name: 'Global Management Institute', code: 'GMI', slug: 'gmi', emailPrefix: 'gmi' },
  ];

  for (const d of defs) {
    const col = await College.create({
      name: d.name,
      code: d.code,
      slug: d.slug,
      plan: 'pro',
      planExpiry: future,
      isActive: true,
    });
    await Subscription.create({
      collegeId: col._id,
      plan: 'pro',
      amount: 2999,
      status: 'active',
      startDate: new Date(),
      endDate: future,
      billingCycle: 'monthly',
    });
    await PaymentConfig.create({
      collegeId: col._id,
      keyId: `rzp_test_${d.slug}_01`,
      keySecret: `secret_${d.slug}_0123456789abcdef`,
      webhookSecret: `wh_${d.slug}_0123456789`,
      mode: 'test',
      status: 'active',
    });

    const admin = await User.create({ name: `${d.code} Admin`, email: `admin@${d.emailPrefix}.edu`, password: 'Admin@123', role: 'collegeAdmin', collegeId: col._id });
    const faculty = await User.create({ name: `${d.code} Faculty`, email: `faculty@${d.emailPrefix}.edu`, password: 'Faculty@123', role: 'faculty', collegeId: col._id });
    const student = await User.create({ name: `${d.code} Student`, email: `student@${d.emailPrefix}.edu`, password: 'Student@123', role: 'student', collegeId: col._id, rollNo: `${d.code}001` });
    const parent = await User.create({ name: `${d.code} Parent`, email: `parent@${d.emailPrefix}.edu`, password: 'Parent@123', role: 'parent', collegeId: col._id, children: [student._id] });
    student.parentId = parent._id;
    await student.save();

    const session = await AcademicSession.create({ collegeId: col._id, name: '2026-27', startDate: '2026-07-01', endDate: '2027-06-30', isCurrent: true });
    const program = await Program.create({ collegeId: col._id, name: 'B.Tech', code: 'BTECH', durationYears: 4 });
    const branch = await Branch.create({ collegeId: col._id, programId: program._id, name: 'Computer Science', code: 'CSE' });
    const course = await Course.create({ collegeId: col._id, code: `${d.code}-CS101`, name: 'Algorithms & Systems', department: 'CSE', facultyId: faculty._id, programId: program._id, branchId: branch._id });
    await CourseEnrollment.create({ collegeId: col._id, courseId: course._id, studentId: student._id });
    await Fee.create({ collegeId: col._id, studentId: student._id, userId: student._id, feeType: 'tuition', type: 'tuition', amount: 45000, amountUnit: 'INR', dueDate: future, status: 'pending', semester: 1 });

    tenants.push({ college: col, admin, faculty, student, parent, session, course });
  }

  return { rootSuper, tenants };
}

async function runPilotVerification() {
  const { tenants } = await seedStagingPilot();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Verify Health
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.strictEqual(healthRes.status, 200);

    // 2. Verify Cross-Platform Dialect & Cross-Tenant Isolation across colleges
    const webLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Dialect': 'website' },
      body: JSON.stringify({ email: tenants[0].admin.email, password: 'Admin@123' }),
    });
    const webLogin = await webLoginRes.json();
    assert.strictEqual(webLoginRes.status, 200);
    assert.strictEqual(webLogin.user.role, 'collegeAdmin');

    const mobLoginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Dialect': 'android' },
      body: JSON.stringify({ email: tenants[0].student.email, password: 'Student@123' }),
    });
    const mobLogin = await mobLoginRes.json();
    assert.strictEqual(mobLoginRes.status, 200);
    assert.strictEqual(mobLogin.user.role, 'student');

    // Website admin creates fee for student 0 -> Android student immediately sees it!
    const createFeeRes = await fetch(`${baseUrl}/api/fees/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${webLogin.token}`,
        'X-Client-Dialect': 'website',
      },
      body: JSON.stringify({ userId: String(tenants[0].student._id), type: 'lab', amount: 2500 }),
    });
    assert.strictEqual(createFeeRes.status, 201);

    const mobFeesRes = await fetch(`${baseUrl}/api/fees/me`, {
      headers: { Authorization: `Bearer ${mobLogin.token}`, 'X-Client-Dialect': 'android' },
    });
    const mobFees = await mobFeesRes.json();
    assert.strictEqual(mobFeesRes.status, 200);
    assert(Array.isArray(mobFees) && mobFees.length === 2, 'Cross-platform fee write must appear immediately on Android');

    // Tenant B student cannot access Tenant A college courses/fees
    const bLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Client-Dialect': 'android' },
      body: JSON.stringify({ email: tenants[1].student.email, password: 'Student@123' }),
    });
    const bLogin = await bLoginRes.json();
    const bFeesRes = await fetch(`${baseUrl}/api/fees/me`, {
      headers: { Authorization: `Bearer ${bLogin.token}`, 'X-Client-Dialect': 'android' },
    });
    const bFees = await bFeesRes.json();
    assert(bFees.every((f) => String(f.collegeId) === String(tenants[1].college._id)), 'Zero cross-tenant leak');

    console.log(JSON.stringify({
      ok: true,
      collegesSeeded: tenants.length,
      usersPerCollege: 4,
      crossPlatformSyncVerified: true,
      tenantIsolationVerified: true,
    }, null, 2));
  } finally {
    await new Promise((r) => server.close(r));
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  runPilotVerification().catch((err) => {
    console.error('Staging pilot failed:', err);
    process.exit(1);
  });
}

module.exports = { seedStagingPilot, runPilotVerification };
