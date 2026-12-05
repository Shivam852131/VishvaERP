process.env.DISABLE_AUTO_START = 'true';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'wave34-test-jwt-secret-0123456789abcdef0123456789';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'wave34-test-refresh-secret-0123456789abcdef';
process.env.MASTER_ENCRYPTION_KEY = process.env.MASTER_ENCRYPTION_KEY || 'wave34-test-master-key-0123456789abcdef0123';
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/vishva_erp_waves34_test';
process.env.PLATFORM_RAZORPAY_KEY_ID = 'rzp_test_platform_dummy_01';
process.env.PLATFORM_RAZORPAY_KEY_SECRET = 'platform_secret_dummy_0123456789';
process.env.PLATFORM_RAZORPAY_WEBHOOK_SECRET = 'platform_wh_secret_dummy_012345';

const assert = require('assert');
const crypto = require('crypto');
const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../backend/server');
const College = require('../backend/models/College');
const User = require('../backend/models/User');
const Course = require('../backend/models/Course');
const PaymentConfig = require('../backend/models/PaymentConfig');
const Subscription = require('../backend/models/Subscription');
const { CourseEnrollment } = require('../backend/models/AcademicStructure');
const { AttendanceRecord, AttendanceAuditLog } = require('../backend/models/AttendanceFacade');
const { FeePayment, WebhookLog } = require('../backend/models/PaymentUnified');
const { SecurityAuditLog } = require('../backend/models/SecurityAuditLog');

let passed = 0;
let total = 0;

async function test(name, fn) {
  total++;
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${name}: ${err.stack || err.message}`);
  }
}

function makeTestSelfieDataUri() {
  const buf = Buffer.alloc(1024);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  for (let i = 3; i < buf.length; i++) {
    buf[i] = Math.max(10, Math.min(245, Math.round(127 + 90 * Math.sin(i * 0.45))));
  }
  return `data:image/jpeg;base64,${buf.toString('base64')}`;
}

function signPayment(orderId, paymentId, secret) {
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

function signWebhook(bodyString, secret) {
  return crypto.createHmac('sha256', secret).update(bodyString).digest('hex');
}

async function runSuite() {
  console.log('\n===============================================================');
  console.log(' VISHVA ERP - WAVES 3 & 4 ATTENDANCE, FACE & PAYMENTS SUITE');
  console.log('===============================================================\n');

  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.db.dropDatabase();
  await Promise.all([
    FeePayment.createIndexes(),
    WebhookLog.createIndexes(),
    AttendanceRecord.createIndexes(),
  ]).catch(() => {});

  const state = {};

  await test('Bootstrap multi-college tenants, active subscription, faculty & students', async () => {
    const regA = await request(app)
      .post('/api/auth/register')
      .set('X-Client-Dialect', 'android')
      .send({
        name: 'Admin Alpha',
        email: 'admin.alpha@w34.edu',
        password: 'Password@123',
        role: 'college_admin',
        collegeName: 'Alpha University W34',
      });
    assert.strictEqual(regA.status, 201, regA.text);
    state.adminAToken = regA.body.token;
    state.collegeAId = String(regA.body.user.collegeId || regA.body.user.college_id);

    const future = new Date(Date.now() + 90 * 86400000);
    await College.findByIdAndUpdate(state.collegeAId, { plan: 'pro', planExpiry: future });
    await Subscription.create({
      collegeId: state.collegeAId,
      plan: 'pro',
      amount: 2999,
      status: 'active',
      startDate: new Date(),
      endDate: future,
      billingCycle: 'monthly',
    });

    const facRes = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${state.adminAToken}`)
      .send({ name: 'Prof Rao', email: 'rao@w34.edu', role: 'faculty', password: 'Password@123' });
    assert.strictEqual(facRes.status, 201, facRes.text);
    state.facultyId = facRes.body.user.id || facRes.body.user._id;

    const stu1Res = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${state.adminAToken}`)
      .send({ name: 'Student Present', email: 'stu1@w34.edu', role: 'student', password: 'Password@123', rollNo: 'CS101' });
    assert.strictEqual(stu1Res.status, 201, stu1Res.text);
    state.stu1Id = stu1Res.body.user.id || stu1Res.body.user._id;

    const stu2Res = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${state.adminAToken}`)
      .send({ name: 'Student Absent', email: 'stu2@w34.edu', role: 'student', password: 'Password@123', rollNo: 'CS102' });
    assert.strictEqual(stu2Res.status, 201, stu2Res.text);
    state.stu2Id = stu2Res.body.user.id || stu2Res.body.user._id;

    const [facLogin, s1Login, s2Login] = await Promise.all([
      request(app).post('/api/auth/login').set('X-Client-Dialect', 'android').send({ email: 'rao@w34.edu', password: 'Password@123' }),
      request(app).post('/api/auth/login').set('X-Client-Dialect', 'android').send({ email: 'stu1@w34.edu', password: 'Password@123' }),
      request(app).post('/api/auth/login').set('X-Client-Dialect', 'android').send({ email: 'stu2@w34.edu', password: 'Password@123' }),
    ]);
    state.facultyToken = facLogin.body.token;
    state.stu1Token = s1Login.body.token;
    state.stu2Token = s2Login.body.token;

    // Create Super Admin directly in DB for admin oversight checks
    const superUser = await User.create({
      name: 'Super Root',
      email: 'super@vishva.edu',
      password: 'Password@123',
      role: 'superadmin',
      collegeId: state.collegeAId,
    });
    state.superId = String(superUser._id);
    const superLogin = await request(app)
      .post('/api/auth/login')
      .set('X-Client-Dialect', 'android')
      .send({ email: 'super@vishva.edu', password: 'Password@123' });
    assert.strictEqual(superLogin.status, 200);
    assert.strictEqual(superLogin.body.user.role, 'super_admin');
    state.superToken = superLogin.body.token;

    // Create course and enroll both students
    const courseRes = await request(app)
      .post('/api/courses')
      .set('Authorization', `Bearer ${state.adminAToken}`)
      .send({ name: 'Operating Systems', code: 'CS301', facultyId: state.facultyId, year: 2, semester: 4 });
    assert.strictEqual(courseRes.status, 201, courseRes.text);
    state.courseId = courseRes.body.course?.id || courseRes.body.course?._id || courseRes.body.id;
    await CourseEnrollment.insertMany([
      { collegeId: state.collegeAId, courseId: state.courseId, studentId: state.stu1Id },
      { collegeId: state.collegeAId, courseId: state.courseId, studentId: state.stu2Id },
    ]);
  });

  await test('Wave 3: Live attendance session -> OTP checkin -> close auto-absent -> heatmap & notify absentees', async () => {
    const startRes = await request(app)
      .post('/api/attendance/sessions')
      .set('Authorization', `Bearer ${state.facultyToken}`)
      .send({ courseId: state.courseId, durationMinutes: 15, requireFace: false });
    assert.strictEqual(startRes.status, 201, startRes.text);
    state.sessionId = startRes.body.id || startRes.body.session?.id;
    const code = startRes.body.code;
    assert(code, 'Attendance OTP code expected');

    const activeRes = await request(app)
      .get('/api/attendance/sessions/active')
      .set('Authorization', `Bearer ${state.stu1Token}`);
    assert.strictEqual(activeRes.status, 200, activeRes.text);
    assert(Array.isArray(activeRes.body.sessions) && activeRes.body.sessions.length >= 1);

    const checkinRes = await request(app)
      .post('/api/attendance/checkin')
      .set('Authorization', `Bearer ${state.stu1Token}`)
      .send({ sessionId: state.sessionId, code });
    assert.strictEqual(checkinRes.status, 200, checkinRes.text);

    const notifyRes = await request(app)
      .post('/api/admin/notifications/absentees')
      .set('Authorization', `Bearer ${state.facultyToken}`)
      .send({ courseId: state.courseId });
    assert.strictEqual(notifyRes.status, 200, notifyRes.text);
    assert.strictEqual(notifyRes.body.notifications_sent, 1);

    const closeRes = await request(app)
      .post(`/api/attendance/sessions/${state.sessionId}/close`)
      .set('Authorization', `Bearer ${state.facultyToken}`);
    assert.strictEqual(closeRes.status, 200, closeRes.text);

    const heatRes = await request(app)
      .get('/api/attendance/heatmap')
      .set('Authorization', `Bearer ${state.stu1Token}`);
    assert.strictEqual(heatRes.status, 200, heatRes.text);
    assert(Array.isArray(heatRes.body.heatmap) && heatRes.body.heatmap.length >= 1);

    const absentRecord = await AttendanceRecord.findOne({
      studentId: { $in: [new mongoose.Types.ObjectId(state.stu2Id), state.stu2Id] },
      courseId: { $in: [new mongoose.Types.ObjectId(state.courseId), state.courseId] },
    }).lean();
    assert(absentRecord && absentRecord.status === 'absent', 'Unchecked-in student should be marked absent on close');
    state.absentRecordId = String(absentRecord._id);
  });

  await test('Wave 3: Attendance correction guardrails (reason >= 5, window lock 403, optimistic 409 & audit)', async () => {
    const shortReason = await request(app)
      .patch('/api/attendance/records/correct')
      .set('Authorization', `Bearer ${state.facultyToken}`)
      .send({ recordId: state.absentRecordId, status: 'present', reason: 'ok' });
    assert.strictEqual(shortReason.status, 400);

    // Concurrent correction race test: one must succeed and preserve originalStatus + immutable audit
    const [r1, r2] = await Promise.all([
      request(app)
        .patch('/api/attendance/records/correct')
        .set('Authorization', `Bearer ${state.facultyToken}`)
        .send({ recordId: state.absentRecordId, status: 'excused', reason: 'Medical certificate submitted #1' }),
      request(app)
        .patch('/api/attendance/records/correct')
        .set('Authorization', `Bearer ${state.facultyToken}`)
        .send({ recordId: state.absentRecordId, status: 'present', reason: 'Second simultaneous attempt #2' }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    assert.deepStrictEqual(statuses, [200, 409], `Expected [200, 409], got ${JSON.stringify(statuses)}`);

    const logs = await AttendanceAuditLog.find({ recordId: state.absentRecordId }).lean();
    assert.strictEqual(logs.length, 1);

    // Verify correction window lock against an old record when windowDays = 7
    await College.findByIdAndUpdate(state.collegeAId, { $set: { 'settings.attendanceCorrectionWindowDays': 7 } });
    const oldRec = await AttendanceRecord.create({
      collegeId: state.collegeAId,
      studentId: state.stu2Id,
      courseId: state.courseId,
      date: '2020-01-15',
      status: 'absent',
      method: 'manual',
    });
    const lockedRes = await request(app)
      .patch('/api/attendance/records/correct')
      .set('Authorization', `Bearer ${state.facultyToken}`)
      .send({ recordId: String(oldRec._id), status: 'present', reason: 'Trying past window lock' });
    assert.strictEqual(lockedRes.status, 403, lockedRes.text);
  });

  await test('Wave 3: Face profile lifecycle (enroll selfie, blink-report, dual-mode verify, delete)', async () => {
    const pre = await request(app).get('/api/face/profile').set('Authorization', `Bearer ${state.stu1Token}`);
    assert.strictEqual(pre.status, 200);
    assert.strictEqual(pre.body.enrolled, false);

    const badImg = await request(app)
      .post('/api/face/enroll')
      .set('Authorization', `Bearer ${state.stu1Token}`)
      .send({ selfie_base64: 'not-valid-base64!!!' });
    assert.strictEqual(badImg.status, 400);

    const selfie = makeTestSelfieDataUri();
    const enroll = await request(app)
      .post('/api/face/enroll')
      .set('Authorization', `Bearer ${state.stu1Token}`)
      .send({ selfie_base64: selfie });
    assert.strictEqual(enroll.status, 200, enroll.text);
    assert.strictEqual(enroll.body.ok, true);

    const blink = await request(app)
      .post('/api/face/blink-report')
      .set('Authorization', `Bearer ${state.stu1Token}`)
      .send({ eyeAspectRatio: 0.19, frameIndex: 12 });
    assert.strictEqual(blink.status, 200);
    assert.strictEqual(blink.body.history_length, 1);

    const verify = await request(app)
      .post('/api/face/verify')
      .set('Authorization', `Bearer ${state.stu1Token}`)
      .send({ selfie_base64: selfie });
    assert.strictEqual(verify.status, 200, verify.text);
    assert.strictEqual(verify.body.ok, true);

    const del = await request(app).delete('/api/face/profile').set('Authorization', `Bearer ${state.stu1Token}`);
    assert.strictEqual(del.status, 200);

    const post = await request(app).get('/api/face/profile').set('Authorization', `Bearer ${state.stu1Token}`);
    assert.strictEqual(post.body.enrolled, false);
  });

  await test('Wave 4: Fail-closed payment isolation (rejects when college lacks PaymentConfig)', async () => {
    const feeCreate = await request(app)
      .post('/api/fees/create')
      .set('Authorization', `Bearer ${state.adminAToken}`)
      .set('X-Client-Dialect', 'android')
      .send({ userId: state.stu1Id, type: 'tuition', amount: 150000, semester: '4' });
    assert.strictEqual(feeCreate.status, 201, feeCreate.text);
    state.feeId = feeCreate.body.fee.id;

    // Must fail closed even though PLATFORM_RAZORPAY_KEY_ID is set!
    const unconfiguredPay = await request(app)
      .post('/api/fees/pay')
      .set('Authorization', `Bearer ${state.stu1Token}`)
      .send({ feeId: state.feeId });
    assert.strictEqual(unconfiguredPay.status, 400, unconfiguredPay.text);

    const unconfiguredCp = await request(app)
      .post('/api/college-payments/create-order')
      .set('Authorization', `Bearer ${state.stu1Token}`)
      .send({ feeId: state.feeId, amount: 150000 });
    assert.strictEqual(unconfiguredCp.status, 400, unconfiguredCp.text);

    // Configure College A PaymentConfig
    state.colAKeyId = 'rzp_test_collegeA_key_01';
    state.colAKeySecret = 'colA_secret_0123456789abcdef';
    state.colAWebhookSecret = 'colA_wh_secret_0123456789';
    const saveCfg = await request(app)
      .post('/api/payment-config')
      .set('Authorization', `Bearer ${state.adminAToken}`)
      .send({
        keyId: state.colAKeyId,
        keySecret: state.colAKeySecret,
        webhookSecret: state.colAWebhookSecret,
        mode: 'test',
        status: 'active',
      });
    assert.strictEqual(saveCfg.status, 200, saveCfg.text);

    const payRes = await request(app)
      .post('/api/fees/pay')
      .set('Authorization', `Bearer ${state.stu1Token}`)
      .send({ feeId: state.feeId });
    assert.strictEqual(payRes.status, 200, payRes.text);
    assert.strictEqual(payRes.body.keyId, state.colAKeyId);
    assert.strictEqual(payRes.body.amount, 150000);
    state.feeOrderId = payRes.body.orderId;
  });

  await test('Wave 4: Payment verify, claimPayment idempotency, webhook fail-closed & PDF receipt', async () => {
    state.razorpayPaymentId = `pay_w34_${Date.now()}`;

    // Tampered signature must fail 403 WITHOUT claiming the paymentId
    const badSig = await request(app)
      .post('/api/fees/verify')
      .set('Authorization', `Bearer ${state.stu1Token}`)
      .send({
        feeId: state.feeId,
        razorpayOrderId: state.feeOrderId,
        razorpayPaymentId: state.razorpayPaymentId,
        razorpaySignature: '0'.repeat(64),
      });
    assert.strictEqual(badSig.status, 403);

    // Legitimate concurrent verify x2 -> exactly 1 FeePayment created
    const validSig = signPayment(state.feeOrderId, state.razorpayPaymentId, state.colAKeySecret);
    const [v1, v2] = await Promise.all([
      request(app).post('/api/fees/verify').set('Authorization', `Bearer ${state.stu1Token}`).send({
        feeId: state.feeId,
        razorpayOrderId: state.feeOrderId,
        razorpayPaymentId: state.razorpayPaymentId,
        razorpaySignature: validSig,
      }),
      request(app).post('/api/fees/verify').set('Authorization', `Bearer ${state.stu1Token}`).send({
        feeId: state.feeId,
        razorpayOrderId: state.feeOrderId,
        razorpayPaymentId: state.razorpayPaymentId,
        razorpaySignature: validSig,
      }),
    ]);
    assert.strictEqual(v1.status, 200, v1.text);
    assert.strictEqual(v2.status, 200, v2.text);

    const fpCount = await FeePayment.countDocuments({ razorpayPaymentId: state.razorpayPaymentId });
    assert.strictEqual(fpCount, 1, 'claimPayment must guarantee exactly 1 FeePayment');
    const fp = await FeePayment.findOne({ razorpayPaymentId: state.razorpayPaymentId }).lean();
    state.feePaymentId = String(fp._id);
    const receiptId = v1.body.receipt?._id || v1.body.id || v2.body._id;
    assert(receiptId, 'Receipt ID expected');

    // Replay webhook signed with PLATFORM secret for college event -> MUST fail 403 fail-closed!
    const whPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: state.razorpayPaymentId,
            order_id: state.feeOrderId,
            amount: 150000,
            currency: 'INR',
            notes: { collegeId: state.collegeAId, feeId: state.feeId },
          },
        },
      },
    });
    const forgedSig = signWebhook(whPayload, process.env.PLATFORM_RAZORPAY_WEBHOOK_SECRET);
    const forgedWh = await request(app)
      .post('/api/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', forgedSig)
      .send(whPayload);
    assert.strictEqual(forgedWh.status, 403, forgedWh.text);

    // Properly signed webhook with college secret -> accepted idempotently as duplicate
    const validWhSig = signWebhook(whPayload, state.colAWebhookSecret);
    const validWh = await request(app)
      .post('/api/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', validWhSig)
      .send(whPayload);
    assert.strictEqual(validWh.status, 200, validWh.text);
    assert.strictEqual(validWh.body.duplicate, true);

    const whLogs = await WebhookLog.find({
      collegeId: { $in: [state.collegeAId, new mongoose.Types.ObjectId(state.collegeAId)] },
    }).lean();
    assert(whLogs.some((w) => w.signatureVerified === false) && whLogs.some((w) => w.signatureVerified === true));

    // Verify receipt PDF streams real PDF bytes
    const pdfRes = await request(app)
      .get(`/api/fees/receipts/${receiptId}/pdf`)
      .set('Authorization', `Bearer ${state.stu1Token}`);
    assert.strictEqual(pdfRes.status, 200);
    assert(pdfRes.headers['content-type'].includes('application/pdf'));
  });

  await test('Wave 4: Refund idempotency, settlement summary & Super Admin payment oversight', async () => {
    const refund1 = await request(app)
      .post(`/api/fees/${state.feePaymentId}/refund`)
      .set('Authorization', `Bearer ${state.adminAToken}`)
      .send({ amount: 50000, reason: 'Partial scholarship' });
    assert.strictEqual(refund1.status, 200, refund1.text);
    assert.strictEqual(refund1.body.refundStatus, 'processed');

    const refund2 = await request(app)
      .post(`/api/fees/${state.feePaymentId}/refund`)
      .set('Authorization', `Bearer ${state.adminAToken}`)
      .send({ amount: 50000 });
    assert.strictEqual(refund2.status, 200);
    assert.strictEqual(refund2.body.alreadyRefunded, true);

    const settle = await request(app)
      .get('/api/fees/reports/settlement')
      .set('Authorization', `Bearer ${state.adminAToken}`);
    assert.strictEqual(settle.status, 200, settle.text);
    assert.strictEqual(settle.body.gross, 150000);
    assert.strictEqual(settle.body.refunded, 50000);
    assert.strictEqual(settle.body.net, 100000);

    // Super Admin oversight strictly rejects college_admin
    const forbidden = await request(app)
      .get('/api/admin/payments/colleges')
      .set('Authorization', `Bearer ${state.adminAToken}`);
    assert.strictEqual(forbidden.status, 403);

    const saList = await request(app)
      .get('/api/admin/payments/colleges')
      .set('X-Client-Dialect', 'android')
      .set('Authorization', `Bearer ${state.superToken}`);
    assert.strictEqual(saList.status, 200, saList.text);
    const list = Array.isArray(saList.body) ? saList.body : (saList.body.colleges || saList.body.items || []);
    assert(list.some((c) => c.id === state.collegeAId && c.capturedTotal === 150000));

    const saDetail = await request(app)
      .get(`/api/admin/payments/colleges/${state.collegeAId}`)
      .set('Authorization', `Bearer ${state.superToken}`);
    assert.strictEqual(saDetail.status, 200, saDetail.text);
    assert(Array.isArray(saDetail.body.recentWebhooks));

    const saToggle = await request(app)
      .post(`/api/admin/payments/colleges/${state.collegeAId}/toggle`)
      .set('Authorization', `Bearer ${state.superToken}`)
      .send({ enabled: false });
    assert.strictEqual(saToggle.status, 200);
    assert.strictEqual(saToggle.body.status, 'inactive');

    const auditCount = await SecurityAuditLog.countDocuments({
      collegeId: { $in: [state.collegeAId, new mongoose.Types.ObjectId(state.collegeAId)] },
      action: /^payment_config\./,
    });
    assert(auditCount >= 1);
  });

  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();

  console.log(`\nWaves 3 & 4 Integration Summary: ${passed}/${total} passed\n`);
  if (passed !== total) process.exit(1);
}

runSuite().catch(async (err) => {
  console.error('Fatal suite error:', err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
