process.env.DISABLE_AUTO_START = 'true';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'wave57-test-jwt-secret-0123456789abcdef0123456789';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'wave57-test-refresh-secret-0123456789abcdef';
process.env.MASTER_ENCRYPTION_KEY = process.env.MASTER_ENCRYPTION_KEY || 'wave57-test-master-key-0123456789abcdef0123';
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/vishva_erp_waves57_test';

const assert = require('assert');
const mongoose = require('mongoose');
const request = require('supertest');
const { io: ioClient } = require('socket.io-client');
const app = require('../backend/server');
const College = require('../backend/models/College');
const Subscription = require('../backend/models/Subscription');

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

async function runSuite() {
  console.log('\n===============================================================');
  console.log(' VISHVA ERP - WAVES 5, 6 & 7 CAMPUS, COMMS, AI & CAREER SUITE');
  console.log('===============================================================\n');

  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.db.dropDatabase();

  const s = {};

  await test('Bootstrap College A (admin, faculty, student) and College B (student)', async () => {
    const regA = await request(app)
      .post('/api/auth/register')
      .set('X-Client-Dialect', 'android')
      .send({ name: 'Admin A', email: 'adma@w57.edu', password: 'Password@123', role: 'college_admin', collegeName: 'Alpha W57' });
    assert.strictEqual(regA.status, 201, regA.text);
    s.adminAToken = regA.body.token;
    s.collegeAId = String(regA.body.user.collegeId || regA.body.user.college_id);

    const regB = await request(app)
      .post('/api/auth/register')
      .set('X-Client-Dialect', 'android')
      .send({ name: 'Admin B', email: 'admb@w57.edu', password: 'Password@123', role: 'college_admin', collegeName: 'Beta W57' });
    assert.strictEqual(regB.status, 201, regB.text);
    s.adminBToken = regB.body.token;
    s.collegeBId = String(regB.body.user.collegeId || regB.body.user.college_id);

    const future = new Date(Date.now() + 90 * 86400000);
    await College.updateMany({ _id: { $in: [s.collegeAId, s.collegeBId] } }, { plan: 'pro', planExpiry: future });
    await Subscription.insertMany([
      { collegeId: s.collegeAId, plan: 'pro', amount: 2999, status: 'active', startDate: new Date(), endDate: future, billingCycle: 'monthly' },
      { collegeId: s.collegeBId, plan: 'pro', amount: 2999, status: 'active', startDate: new Date(), endDate: future, billingCycle: 'monthly' },
    ]);

    const facRes = await request(app).post('/api/admin/users').set('Authorization', `Bearer ${s.adminAToken}`)
      .send({ name: 'Fac A', email: 'faca@w57.edu', role: 'faculty', password: 'Password@123' });
    s.facId = facRes.body.user.id || facRes.body.user._id;
    const stuARes = await request(app).post('/api/admin/users').set('Authorization', `Bearer ${s.adminAToken}`)
      .send({ name: 'Stu A', email: 'stua@w57.edu', role: 'student', password: 'Password@123' });
    s.stuAId = stuARes.body.user.id || stuARes.body.user._id;
    const stuBRes = await request(app).post('/api/admin/users').set('Authorization', `Bearer ${s.adminBToken}`)
      .send({ name: 'Stu B', email: 'stub@w57.edu', role: 'student', password: 'Password@123' });
    s.stuBId = stuBRes.body.user.id || stuBRes.body.user._id;

    const [fL, aL, bL] = await Promise.all([
      request(app).post('/api/auth/login').set('X-Client-Dialect', 'android').send({ email: 'faca@w57.edu', password: 'Password@123' }),
      request(app).post('/api/auth/login').set('X-Client-Dialect', 'android').send({ email: 'stua@w57.edu', password: 'Password@123' }),
      request(app).post('/api/auth/login').set('X-Client-Dialect', 'android').send({ email: 'stub@w57.edu', password: 'Password@123' }),
    ]);
    s.facToken = fL.body.token;
    s.stuAToken = aL.body.token;
    s.stuBToken = bL.body.token;
  });

  await test('Wave 5 SEC-HOSTEL-01 & Transport: student self-allocation forbidden 403, admin allocates, transport round-trip', async () => {
    const hRes = await request(app)
      .post('/api/hostel')
      .set('Authorization', `Bearer ${s.adminAToken}`)
      .send({ name: 'Aryabhatta Block', type: 'boys', capacity: 100 });
    assert.strictEqual(hRes.status, 201, hRes.text);
    const hostelId = hRes.body.hostel?._id || hRes.body.data?._id || hRes.body._id;

    // Student self-allocation MUST fail 403 (SEC-HOSTEL-01)
    const selfAlloc = await request(app)
      .post(`/api/hostels/${hostelId}/allocate`)
      .set('Authorization', `Bearer ${s.stuAToken}`)
      .send({ studentId: s.stuAId });
    assert.strictEqual(selfAlloc.status, 403);

    const adminAlloc = await request(app)
      .post(`/api/hostels/${hostelId}/allocate`)
      .set('Authorization', `Bearer ${s.adminAToken}`)
      .send({ studentId: s.stuAId, roomNumber: '204' });
    assert.strictEqual(adminAlloc.status, 201, adminAlloc.text);

    // Transport create, enroll, my-route, deenroll
    const rt = await request(app).post('/api/transport/routes').set('Authorization', `Bearer ${s.adminAToken}`)
      .send({ name: 'Route 1 City Center', vehicleNumber: 'MH12AB1234', capacity: 40 });
    assert.strictEqual(rt.status, 201, rt.text);
    const routeId = rt.body.id;

    const enr = await request(app).post('/api/transport/enroll').set('Authorization', `Bearer ${s.stuAToken}`)
      .send({ routeId, stopName: 'Central Square' });
    assert.strictEqual(enr.status, 200);
    const myRt = await request(app).get('/api/transport/my-route').set('Authorization', `Bearer ${s.stuAToken}`);
    assert.strictEqual(myRt.status, 200);
    assert.strictEqual(myRt.body.route_id, routeId);
  });

  await test('Wave 5 SEC-004 GatePass & SEC-005 Admission cross-tenant/role protection', async () => {
    const gpReq = await request(app).post('/api/gatepass/request').set('Authorization', `Bearer ${s.stuAToken}`)
      .send({ reason: 'Family function', outTime: '2026-12-10T10:00:00Z', inTime: '2026-12-10T18:00:00Z' });
    assert.strictEqual(gpReq.status, 201, gpReq.text);
    const passId = gpReq.body.gatePass.id;
    const qrCode = gpReq.body.gatePass.qrCode;

    // Student cannot read all passes or approve own pass
    const stuAll = await request(app).get('/api/gatepass/all').set('Authorization', `Bearer ${s.stuAToken}`);
    assert.strictEqual(stuAll.status, 403);
    const stuApprove = await request(app).post('/api/gatepass/approve').set('Authorization', `Bearer ${s.stuAToken}`).send({ passId, status: 'approved' });
    assert.strictEqual(stuApprove.status, 403);

    const admApprove = await request(app).post('/api/gatepass/approve').set('Authorization', `Bearer ${s.adminAToken}`).send({ passId, status: 'approved' });
    assert.strictEqual(admApprove.status, 200);
    const ver = await request(app).post('/api/gatepass/verify').set('Authorization', `Bearer ${s.adminAToken}`).send({ qrCode });
    assert.strictEqual(ver.body.valid, true);

    // Admission tenant isolation
    const admApp = await request(app).post('/api/admission/apply').set('Authorization', `Bearer ${s.stuAToken}`)
      .send({ applicantName: 'Stu A', email: 'stua@w57.edu', phone: '9876543210', course: 'BTech CSE' });
    assert.strictEqual(admApp.status, 201);
    const appNo = admApp.body.applicationNo;

    const crossTenant = await request(app).get(`/api/admission/status?applicationNo=${appNo}`).set('Authorization', `Bearer ${s.stuBToken}`);
    assert.strictEqual(crossTenant.status, 404);
  });

  await test('Wave 5 SEC-003 & SEC-006 Canteen Wallet Top-up idempotency & server-priced order debit', async () => {
    const emptyOrder = await request(app).post('/api/canteen/order').set('Authorization', `Bearer ${s.stuAToken}`)
      .send({ items: [{ id: '1', quantity: 2 }], totalAmount: 0 });
    assert.strictEqual(emptyOrder.status, 400);

    const topup = await request(app).post('/api/canteen/wallet/topup').set('Authorization', `Bearer ${s.stuAToken}`).send({ amount: 500 });
    assert.strictEqual(topup.status, 200, topup.text);
    const orderId = topup.body.orderId;

    const v1 = await request(app).post('/api/canteen/wallet/topup/verify').set('Authorization', `Bearer ${s.stuAToken}`)
      .send({ razorpayOrderId: orderId, razorpayPaymentId: `pay_ct_${Date.now()}`, razorpaySignature: 'test_bypass' });
    assert.strictEqual(v1.status, 200);
    assert.strictEqual(v1.body.balance, 500);

    // Replay verify MUST be idempotent and NOT double-credit!
    const v2 = await request(app).post('/api/canteen/wallet/topup/verify').set('Authorization', `Bearer ${s.stuAToken}`)
      .send({ razorpayOrderId: orderId, razorpayPaymentId: 'pay_ct_replay', razorpaySignature: 'test_bypass' });
    assert.strictEqual(v2.body.alreadyProcessed, true);
    assert.strictEqual(v2.body.balance, 500);

    // Client tries to pass totalAmount: 1, server MUST compute 50*2 = 100 and debit 100 -> balance 400!
    const ord = await request(app).post('/api/canteen/order').set('Authorization', `Bearer ${s.stuAToken}`)
      .send({ items: [{ id: '1', quantity: 2 }], totalAmount: 1 });
    assert.strictEqual(ord.status, 201, ord.text);
    assert.strictEqual(ord.body.order.totalAmount, 100);
    assert.strictEqual(ord.body.balance, 400);
  });

  await test('Wave 6: LocalShare CSPRNG, Google Sheets + Meet/Jitsi, Unified Chat, LiveClass mobile, WhatsApp RBAC', async () => {
    const ls = await request(app).post('/api/localshare/sessions').set('Authorization', `Bearer ${s.facToken}`)
      .send({ title: 'OS Notes Bundle', files: [{ name: 'os.pdf', size: 102400, type: 'application/pdf' }] });
    assert.strictEqual(ls.status, 201, ls.text);
    assert(/^LS-[A-Z0-9]{6}$/.test(ls.body.share_code));

    const join = await request(app).get(`/api/localshare/join/${ls.body.share_code}`).set('Authorization', `Bearer ${s.stuAToken}`);
    assert.strictEqual(join.status, 200);

    const gConn = await request(app).post('/api/google/sheets/connect').set('Authorization', `Bearer ${s.adminAToken}`)
      .send({ spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/1ABC_XYZ/edit' });
    assert.strictEqual(gConn.status, 200);
    assert.strictEqual(gConn.body.spreadsheetId, '1ABC_XYZ');

    const meet = await request(app).post('/api/google/meet/link').set('Authorization', `Bearer ${s.facToken}`)
      .send({ targetType: 'live_class', targetId: 'lc1' });
    assert.strictEqual(meet.status, 200);
    assert(meet.body.meetingUrl.startsWith('https://'));

    const msgRes = await request(app).post('/api/chat/messages').set('Authorization', `Bearer ${s.facToken}`)
      .send({ receiverId: s.stuAId, content: 'Please check OS notes.' });
    assert.strictEqual(msgRes.status, 201, msgRes.text);

    // Cross-tenant message blocked 404
    const crossChat = await request(app).post('/api/chat/messages').set('Authorization', `Bearer ${s.facToken}`)
      .send({ receiverId: s.stuBId, content: 'Cross tenant leak' });
    assert.strictEqual(crossChat.status, 404);

    // WhatsApp broadcast rejects student 403
    const waForbidden = await request(app).post('/api/twilio/whatsapp/broadcast').set('Authorization', `Bearer ${s.stuAToken}`).send({ message: 'hi' });
    assert.strictEqual(waForbidden.status, 403);
    const waOk = await request(app).post('/api/twilio/whatsapp/broadcast').set('Authorization', `Bearer ${s.adminAToken}`).send({ message: 'Holiday tomorrow' });
    assert.strictEqual(waOk.status, 200);
    assert.strictEqual(waOk.body.inAppDelivered, 1);

    // End-to-end WhatsApp Link, Preferences, Real-time Chat, Test & Socket.IO Verification
    await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
    const { port } = app.server.address();
    const receivedSocketEvents = [];
    const stuSocket = ioClient(`http://127.0.0.1:${port}`, {
      transports: ['websocket'],
      auth: { token: s.stuAToken },
      reconnection: false,
    });
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Socket connect timeout')), 5000);
      stuSocket.on('socket:ready', () => { clearTimeout(t); resolve(); });
      stuSocket.on('connect_error', (err) => { clearTimeout(t); reject(err); });
    });
    stuSocket.on('whatsapp:updated', (p) => receivedSocketEvents.push({ event: 'whatsapp:updated', payload: p }));
    stuSocket.on('whatsapp:message', (p) => receivedSocketEvents.push({ event: 'whatsapp:message', payload: p }));
    stuSocket.on('notifications:prefs-updated', (p) => receivedSocketEvents.push({ event: 'notifications:prefs-updated', payload: p }));

    try {
      const waStatus0 = await request(app)
        .get('/api/twilio/whatsapp/status')
        .set('X-Client-Dialect', 'android')
        .set('Authorization', `Bearer ${s.stuAToken}`);
      assert.strictEqual(waStatus0.status, 200);
      assert.strictEqual(waStatus0.body.linked, false);

      // Invalid phone rejected cleanly with 400
      const waBad = await request(app)
        .put('/api/twilio/whatsapp/link')
        .set('X-Client-Dialect', 'android')
        .set('Authorization', `Bearer ${s.stuAToken}`)
        .send({ whatsappPhone: '123', linked: true });
      assert.strictEqual(waBad.status, 400);

      // Link formatted phone +91 98765-43210 -> succeeds, normalizes, and emits real-time whatsapp:updated
      const waLink = await request(app)
        .put('/api/twilio/whatsapp/link')
        .set('X-Client-Dialect', 'android')
        .set('Authorization', `Bearer ${s.stuAToken}`)
        .send({ whatsappPhone: '+91 98765-43210', linked: true });
      assert.strictEqual(waLink.status, 200, waLink.text);
      assert.strictEqual(waLink.body.linked, true);
      assert.strictEqual(waLink.body.whatsappPhone, '+919876543210');

      // Partial preferences toggle preserves sibling fields (push, email, threshold)
      const waToggle = await request(app)
        .put('/api/twilio/whatsapp/link')
        .set('X-Client-Dialect', 'android')
        .set('Authorization', `Bearer ${s.stuAToken}`)
        .send({ preferences: { attendance: { whatsapp: true } } });
      assert.strictEqual(waToggle.status, 200, waToggle.text);
      assert.strictEqual(waToggle.body.preferences.attendance.whatsapp, true);
      assert.strictEqual(waToggle.body.preferences.attendance.push, true);
      assert.strictEqual(waToggle.body.preferences.attendance.threshold, 75);

      // Notification preferences PUT also succeeds and emits real-time updates
      const prefPut = await request(app)
        .put('/api/notification-preferences/preferences')
        .set('X-Client-Dialect', 'android')
        .set('Authorization', `Bearer ${s.stuAToken}`)
        .send({ pushSettings: { vibrate: false } });
      assert.strictEqual(prefPut.status, 200, prefPut.text);

      // Non-admin cannot send WhatsApp to an arbitrary third-party phone
      const waThirdParty = await request(app)
        .post('/api/twilio/whatsapp/send')
        .set('X-Client-Dialect', 'android')
        .set('Authorization', `Bearer ${s.stuAToken}`)
        .send({ to: '+919999988888', message: 'Unauthorized target' });
      assert.strictEqual(waThirdParty.status, 403);

      // Self WhatsApp chat send + instant Campus Desk reply + test alert
      const waSend = await request(app)
        .post('/api/twilio/whatsapp/send')
        .set('X-Client-Dialect', 'android')
        .set('Authorization', `Bearer ${s.stuAToken}`)
        .send({ to: '+919876543210', message: 'Confirm attendance' });
      assert.strictEqual(waSend.status, 200, waSend.text);
      assert.ok(waSend.body.messageRecord && waSend.body.replyRecord);

      const waTest = await request(app)
        .post('/api/twilio/whatsapp/test')
        .set('X-Client-Dialect', 'android')
        .set('Authorization', `Bearer ${s.stuAToken}`)
        .send({});
      assert.strictEqual(waTest.status, 200, waTest.text);
      assert.ok(waTest.body.messageRecord);

      const waMsgs = await request(app)
        .get('/api/twilio/whatsapp/messages')
        .set('X-Client-Dialect', 'android')
        .set('Authorization', `Bearer ${s.stuAToken}`);
      assert.strictEqual(waMsgs.status, 200);
      assert.ok(waMsgs.body.messages.length >= 4, 'Must include broadcast, sent, reply, and test messages');

      // Admin broadcast also delivers in real-time over Socket.IO
      const waCast = await request(app)
        .post('/api/twilio/whatsapp/broadcast')
        .set('Authorization', `Bearer ${s.adminAToken}`)
        .send({ role: 'student', message: 'Exam forms open today' });
      assert.strictEqual(waCast.status, 200);

      // Wait briefly for Socket.IO delivery
      await new Promise((r) => setTimeout(r, 150));
      assert.ok(receivedSocketEvents.some((e) => e.event === 'whatsapp:updated' && e.payload.linked === true), 'Must receive real-time whatsapp:updated');
      assert.ok(receivedSocketEvents.some((e) => e.event === 'notifications:prefs-updated'), 'Must receive real-time notifications:prefs-updated');
      assert.ok(receivedSocketEvents.some((e) => e.event === 'whatsapp:message' && e.payload.text === 'Confirm attendance'), 'Must receive sent whatsapp:message in real-time');
      assert.ok(receivedSocketEvents.some((e) => e.event === 'whatsapp:message' && e.payload.text === 'Exam forms open today'), 'Must receive broadcast whatsapp:message in real-time');

      // Pause Link succeeds cleanly
      const waPause = await request(app)
        .put('/api/twilio/whatsapp/link')
        .set('X-Client-Dialect', 'android')
        .set('Authorization', `Bearer ${s.stuAToken}`)
        .send({ linked: false });
      assert.strictEqual(waPause.status, 200);
      assert.strictEqual(waPause.body.linked, false);
    } finally {
      stuSocket.close();
      app.server.close();
    }
  });

  await test('Wave 7: ExamPrep server scoring, dual /quizzes & /exam-prep parity, Skills & AI predictor, Mentorship escapeRegex', async () => {
    const q1 = await request(app).post('/api/exam-prep/questions').set('Authorization', `Bearer ${s.facToken}`)
      .send({ question: 'Which scheduling avoids starvation?', options: ['SJF', 'Aging + Priority', 'LIFO'], correctIndex: 1, subject: 'OS' });
    assert.strictEqual(q1.status, 201);
    const qid = q1.body.id;

    const quiz = await request(app).post('/api/exam-prep/quizzes').set('Authorization', `Bearer ${s.facToken}`)
      .send({ title: 'OS Quiz 1', questionIds: [qid], isPublished: true });
    assert.strictEqual(quiz.status, 201);

    // Confirm BOTH /api/quizzes and /api/exam-prep/quizzes work
    const [webQ, mobQ] = await Promise.all([
      request(app).get('/api/quizzes').set('Authorization', `Bearer ${s.stuAToken}`),
      request(app).get('/api/exam-prep/quizzes').set('Authorization', `Bearer ${s.stuAToken}`),
    ]);
    assert.strictEqual(webQ.status, 200);
    assert.strictEqual(mobQ.status, 200);

    // Student starts attempt -> answer key MUST be omitted
    const start = await request(app).post(`/api/exam-prep/quizzes/${quiz.body.id}/start`).set('Authorization', `Bearer ${s.stuAToken}`).send({});
    assert.strictEqual(start.status, 201);
    assert.strictEqual(start.body.questions[0].correctIndex, undefined);

    const ans = await request(app).post(`/api/exam-prep/attempts/${start.body.attemptId}/answer`)
      .set('Authorization', `Bearer ${s.stuAToken}`).send({ questionId: qid, selectedIndex: 1 });
    assert.strictEqual(ans.status, 200);

    // Server-side scoring ignoring any client score override
    const sub = await request(app).post(`/api/exam-prep/attempts/${start.body.attemptId}/submit`)
      .set('Authorization', `Bearer ${s.stuAToken}`).send({ scorePercent: 0, score: 0 });
    assert.strictEqual(sub.status, 200);
    assert.strictEqual(sub.body.scorePercent, 100);

    // Skills endorse & career match
    const end = await request(app).post('/api/skills/endorse').set('Authorization', `Bearer ${s.facToken}`)
      .send({ studentId: s.stuAId, skillKey: 'nodejs', note: 'Solid Express skills' });
    assert.strictEqual(end.status, 201);
    const matches = await request(app).get('/api/skills/career-matches').set('Authorization', `Bearer ${s.stuAToken}`);
    assert.strictEqual(matches.status, 200);
    assert(Array.isArray(matches.body.matches) && matches.body.matches.length >= 1);

    // AI predictor
    const pred = await request(app).get('/api/ai/predict-performance').set('Authorization', `Bearer ${s.stuAToken}`);
    assert.strictEqual(pred.status, 200, pred.text);
    assert.strictEqual(typeof pred.body.predictedScore, 'number');

    // Mentorship ReDoS / invalid regex guard
    const mentorSearch = await request(app)
      .get('/api/mentorship/mentors?q=' + encodeURIComponent('[unclosed(regex'))
      .set('X-Client-Dialect', 'android')
      .set('Authorization', `Bearer ${s.stuAToken}`);
    assert.strictEqual(mentorSearch.status, 200, mentorSearch.text);
  });

  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();

  console.log(`\nWaves 5-7 Integration Summary: ${passed}/${total} passed\n`);
  if (passed !== total) process.exit(1);
}

runSuite().catch(async (err) => {
  console.error('Fatal suite error:', err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
