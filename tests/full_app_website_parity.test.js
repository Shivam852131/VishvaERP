process.env.DISABLE_AUTO_START = 'true';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'full-parity-test-jwt-secret-0123456789abcdef';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'full-parity-test-refresh-secret-01234567';
process.env.MASTER_ENCRYPTION_KEY = process.env.MASTER_ENCRYPTION_KEY || 'full-parity-test-master-key-0123456789abcd';
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/vishva_erp_full_parity_test';

const assert = require('assert');
const mongoose = require('mongoose');
const request = require('supertest');
const { io: socketClient } = require('socket.io-client');
const app = require('../backend/server');
const College = require('../backend/models/College');
const Subscription = require('../backend/models/Subscription');
const Result = require('../backend/models/Result');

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
  console.log(' VISHVA ERP - FULL WEBSITE <-> ANDROID APP PARITY E2E SUITE');
  console.log('===============================================================\n');

  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.db.dropDatabase();

  let httpPort;
  await new Promise((resolve) => {
    app.server.listen(0, '127.0.0.1', () => {
      httpPort = app.server.address().port;
      resolve();
    });
  });

  const s = {};
  let stuSocket;

  try {
    await test('Bootstrap College A (Website admin, faculty, student) & College B (student)', async () => {
      const regA = await request(app)
        .post('/api/auth/register')
        .set('X-Client-Dialect', 'website')
        .send({ name: 'Parity Admin A', email: 'admina@parity.edu', password: 'Password@123', role: 'collegeAdmin', collegeName: 'Parity Alpha' });
      assert.strictEqual(regA.status, 201, regA.text);
      s.adminAToken = regA.body.token;
      s.collegeAId = String(regA.body.user.collegeId || regA.body.user.college_id);

      const regB = await request(app)
        .post('/api/auth/register')
        .set('X-Client-Dialect', 'android')
        .send({ name: 'Parity Admin B', email: 'adminb@parity.edu', password: 'Password@123', role: 'college_admin', collegeName: 'Parity Beta' });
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
        .send({ name: 'Dr. Faculty A', email: 'faca@parity.edu', role: 'faculty', password: 'Password@123', designation: 'Professor' });
      assert.strictEqual(facRes.status, 201, facRes.text);
      s.facId = String(facRes.body.user.id || facRes.body.user._id);

      const stuARes = await request(app).post('/api/admin/users').set('Authorization', `Bearer ${s.adminAToken}`)
        .send({ name: 'Student A', email: 'stua@parity.edu', role: 'student', password: 'Password@123' });
      assert.strictEqual(stuARes.status, 201, stuARes.text);
      s.stuAId = String(stuARes.body.user.id || stuARes.body.user._id);

      const stuBRes = await request(app).post('/api/admin/users').set('Authorization', `Bearer ${s.adminBToken}`)
        .send({ name: 'Student B', email: 'stub@parity.edu', role: 'student', password: 'Password@123' });
      assert.strictEqual(stuBRes.status, 201, stuBRes.text);
      s.stuBId = String(stuBRes.body.user.id || stuBRes.body.user._id);

      const [fL, aL, bL] = await Promise.all([
        request(app).post('/api/auth/login').set('X-Client-Dialect', 'website').send({ email: 'faca@parity.edu', password: 'Password@123' }),
        request(app).post('/api/auth/login').set('X-Client-Dialect', 'android').send({ email: 'stua@parity.edu', password: 'Password@123' }),
        request(app).post('/api/auth/login').set('X-Client-Dialect', 'android').send({ email: 'stub@parity.edu', password: 'Password@123' }),
      ]);
      s.facToken = fL.body.token;
      s.stuAToken = aL.body.token;
      s.stuBToken = bL.body.token;
    });

    await test('Live Class bidirectional Web + Android lifecycle & real-time Socket.IO events', async () => {
      const createRes = await request(app)
        .post('/api/live-classes')
        .set('Authorization', `Bearer ${s.facToken}`)
        .set('X-Client-Dialect', 'android')
        .send({ title: 'Operating Systems Live Lecture', description: 'Scheduling & Deadlocks', duration_minutes: 45 });
      assert.strictEqual(createRes.status, 201, createRes.text);
      s.liveId = createRes.body.id;

      const startRes = await request(app)
        .post(`/api/live-classes/${s.liveId}/start`)
        .set('Authorization', `Bearer ${s.facToken}`)
        .set('X-Client-Dialect', 'android');
      assert.strictEqual(startRes.status, 200, startRes.text);

      // Connect student socket and subscribe to live room
      stuSocket = socketClient(`http://127.0.0.1:${httpPort}`, {
        auth: { token: s.stuAToken },
        transports: ['websocket'],
      });
      await new Promise((resolve, reject) => {
        stuSocket.on('socket:ready', () => resolve());
        stuSocket.on('connect_error', reject);
        setTimeout(() => reject(new Error('Socket timeout')), 4000);
      });

      const events = {};
      stuSocket.on('live:message', (p) => { events.message = p; });
      stuSocket.on('live:question', (p) => { events.question = p; });
      stuSocket.on('live:poll', (p) => { events.poll = p; });
      stuSocket.on('live:hand', (p) => { events.hand = p; });
      stuSocket.emit('live:subscribe', s.liveId);
      await new Promise((r) => setTimeout(r, 150));

      const meetRes = await request(app).get(`/api/live-classes/${s.liveId}/meeting`).set('Authorization', `Bearer ${s.stuAToken}`);
      assert.strictEqual(meetRes.status, 200, meetRes.text);
      assert.ok(meetRes.body.room_url, 'room_url expected');

      // College B student must be blocked from College A live session
      const crossMeet = await request(app).get(`/api/live-classes/${s.liveId}/meeting`).set('Authorization', `Bearer ${s.stuBToken}`);
      assert.strictEqual(crossMeet.status, 404);

      const joinRes = await request(app).post(`/api/live-classes/${s.liveId}/join`).set('Authorization', `Bearer ${s.stuAToken}`);
      assert.strictEqual(joinRes.status, 200, joinRes.text);

      const handRes = await request(app).post(`/api/live-classes/${s.liveId}/hand`).set('Authorization', `Bearer ${s.stuAToken}`).send({ raised: true });
      assert.strictEqual(handRes.status, 200);
      assert.strictEqual(handRes.body.raised, true);

      const msgRes = await request(app).post(`/api/live-classes/${s.liveId}/messages`).set('Authorization', `Bearer ${s.stuAToken}`).send({ text: 'Hello from Android live view' });
      assert.strictEqual(msgRes.status, 201, msgRes.text);

      const qRes = await request(app).post(`/api/live-classes/${s.liveId}/questions`).set('Authorization', `Bearer ${s.stuAToken}`).send({ text: 'How does Banker algorithm work?' });
      assert.strictEqual(qRes.status, 201, qRes.text);
      const qId = qRes.body.id;

      const upRes = await request(app).post(`/api/live-classes/${s.liveId}/questions/${qId}/upvote`).set('Authorization', `Bearer ${s.facToken}`);
      assert.strictEqual(upRes.status, 200);
      assert.strictEqual(upRes.body.upvotes, 1);

      const ansRes = await request(app).post(`/api/live-classes/${s.liveId}/questions/${qId}/answer`).set('Authorization', `Bearer ${s.facToken}`).send({ answer: 'Tracks allocated and max resources safely.' });
      assert.strictEqual(ansRes.status, 200);

      const pollRes = await request(app).post(`/api/live-classes/${s.liveId}/polls`).set('Authorization', `Bearer ${s.facToken}`).send({ question: 'Understood Deadlocks?', options: ['Yes', 'Review again'] });
      assert.strictEqual(pollRes.status, 201, pollRes.text);
      const pollId = pollRes.body.id;

      const voteRes = await request(app).post(`/api/live-classes/${s.liveId}/polls/${pollId}/vote`).set('Authorization', `Bearer ${s.stuAToken}`).send({ optionIndex: 0 });
      assert.strictEqual(voteRes.status, 200);

      const closePoll = await request(app).post(`/api/live-classes/${s.liveId}/polls/${pollId}/close`).set('Authorization', `Bearer ${s.facToken}`);
      assert.strictEqual(closePoll.status, 200);

      const attRes = await request(app).get(`/api/live-classes/${s.liveId}/attendance`).set('Authorization', `Bearer ${s.facToken}`);
      assert.strictEqual(attRes.status, 200, attRes.text);
      assert.ok(Array.isArray(attRes.body) && attRes.body.length >= 1, 'Expected at least 1 live participant');
      assert.strictEqual(attRes.body[0].hand_raised, true);

      await new Promise((r) => setTimeout(r, 150));
      assert.strictEqual(events.message?.text, 'Hello from Android live view');
      assert.strictEqual(events.question?.text, 'How does Banker algorithm work?');
      assert.strictEqual(events.poll?.question, 'Understood Deadlocks?');
      assert.strictEqual(events.hand?.raised, true);

      const endRes = await request(app).post(`/api/live-classes/${s.liveId}/end`).set('Authorization', `Bearer ${s.facToken}`);
      assert.strictEqual(endRes.status, 200);
    });

    await test('Skill Assessment Web create -> Android start -> GET attempt -> save answer -> submit', async () => {
      const createRes = await request(app)
        .post('/api/assessments')
        .set('Authorization', `Bearer ${s.adminAToken}`)
        .set('X-Client-Dialect', 'website')
        .send({
          title: 'Core JavaScript Assessment',
          category: 'technical',
          skillTags: ['javascript'],
          passingScore: 50,
          questions: [
            { text: 'typeof [] evaluates to?', options: [{ text: 'object', isCorrect: true }, { text: 'array', isCorrect: false }], points: 1 },
            { text: 'Strict equality operator?', options: [{ text: '===', isCorrect: true }, { text: '==', isCorrect: false }], points: 1 },
          ],
        });
      assert.strictEqual(createRes.status, 201, createRes.text);
      const assessId = String(createRes.body.assessment._id);

      const startRes = await request(app)
        .post(`/api/assessments/${assessId}/start`)
        .set('Authorization', `Bearer ${s.stuAToken}`)
        .set('X-Client-Dialect', 'android');
      assert.strictEqual(startRes.status, 201, startRes.text);
      const attemptId = startRes.body.attempt_id;
      assert.ok(attemptId, 'attempt_id expected');

      const resumeRes = await request(app)
        .get(`/api/assessments/attempts/${attemptId}`)
        .set('Authorization', `Bearer ${s.stuAToken}`)
        .set('X-Client-Dialect', 'android');
      assert.strictEqual(resumeRes.status, 200, resumeRes.text);

      for (const idx of [0, 1]) {
        const saveRes = await request(app)
          .post(`/api/assessments/attempts/${attemptId}/answer`)
          .set('Authorization', `Bearer ${s.stuAToken}`)
          .set('X-Client-Dialect', 'android')
          .send({ index: idx, optionIndex: 0 });
        assert.strictEqual(saveRes.status, 200, saveRes.text);
      }

      const subRes = await request(app)
        .post(`/api/assessments/attempts/${attemptId}/submit`)
        .set('Authorization', `Bearer ${s.stuAToken}`)
        .set('X-Client-Dialect', 'android')
        .send({});
      assert.strictEqual(subRes.status, 200, subRes.text);
      assert.strictEqual(subRes.body.passed, true);
      assert.strictEqual(subRes.body.score_percent, 100);
    });

    await test('ExamPrep CSV upload, AI gen, OCR extract, quiz schedule/analytics, attempt & practice', async () => {
      const csv = 'question,optionA,optionB,optionC,optionD,answer,explanation,subject\n"What is ACID?","Atomicity Consistency Isolation Durability","Array Code ID","Auto Commit","None",0,"Standard DB property","DBMS"\n"Which normal form removes transitive dep?","1NF","2NF","3NF","BCNF",2,"3NF eliminates transitive dependencies","DBMS"\n';
      const upRes = await request(app)
        .post('/api/exam-prep/questions/upload')
        .set('Authorization', `Bearer ${s.facToken}`)
        .field('subject', 'DBMS')
        .attach('file', Buffer.from(csv, 'utf8'), 'dbms.csv');
      assert.strictEqual(upRes.status, 201, upRes.text);
      assert.strictEqual(upRes.body.inserted, 2);

      const aiGenRes = await request(app)
        .post('/api/exam-prep/generate-ai')
        .set('Authorization', `Bearer ${s.facToken}`)
        .send({ subject: 'DBMS', topic: 'Indexing', count: 2, save: true });
      assert.strictEqual(aiGenRes.status, 200, aiGenRes.text);
      assert.ok(Array.isArray(aiGenRes.body.saved_ids) && aiGenRes.body.saved_ids.length >= 1, aiGenRes.text);

      const extRes = await request(app)
        .post('/api/exam-prep/extract-image')
        .set('Authorization', `Bearer ${s.facToken}`)
        .send({ subject: 'DBMS', ocr_text: '1. Which command deletes rows?\nA) DELETE\nB) DROP\nC) ALTER\nD) GRANT' });
      assert.strictEqual(extRes.status, 200, extRes.text);
      assert.ok(extRes.body.extracted_count >= 1);

      const qList = await request(app).get('/api/exam-prep/questions?subject=DBMS').set('Authorization', `Bearer ${s.facToken}`);
      const qIds = (qList.body.questions || []).slice(0, 2).map((q) => q.id);

      const quizCreate = await request(app)
        .post('/api/exam-prep/quizzes')
        .set('Authorization', `Bearer ${s.facToken}`)
        .send({ title: 'DBMS Quiz 1', subject: 'DBMS', question_ids: qIds, duration_minutes: 20, pass_score: 50 });
      assert.strictEqual(quizCreate.status, 201, quizCreate.text);
      const quizId = quizCreate.body.id;

      const quizGet = await request(app).get(`/api/exam-prep/quizzes/${quizId}`).set('Authorization', `Bearer ${s.stuAToken}`);
      assert.strictEqual(quizGet.status, 200, quizGet.text);

      const quizPatch = await request(app).patch(`/api/exam-prep/quizzes/${quizId}`).set('Authorization', `Bearer ${s.facToken}`).send({ title: 'DBMS Midterm Quiz' });
      assert.strictEqual(quizPatch.status, 200);
      assert.strictEqual(quizPatch.body.title, 'DBMS Midterm Quiz');

      const schedRes = await request(app).post(`/api/exam-prep/quizzes/${quizId}/schedule`).set('Authorization', `Bearer ${s.facToken}`)
        .send({ window_start: new Date(Date.now() - 60000).toISOString(), window_end: new Date(Date.now() + 3600000).toISOString(), status: 'published' });
      assert.strictEqual(schedRes.status, 200, schedRes.text);

      const attemptStart = await request(app).post(`/api/exam-prep/quizzes/${quizId}/start`).set('Authorization', `Bearer ${s.stuAToken}`);
      assert.strictEqual(attemptStart.status, 201, attemptStart.text);
      const aid = attemptStart.body.attempt_id;

      const saveAns = await request(app).post(`/api/exam-prep/attempts/${aid}/answer`).set('Authorization', `Bearer ${s.stuAToken}`).send({ index: 0, optionIndex: 0 });
      assert.strictEqual(saveAns.status, 200, saveAns.text);

      const getAttempt = await request(app).get(`/api/exam-prep/attempts/${aid}`).set('Authorization', `Bearer ${s.stuAToken}`);
      assert.strictEqual(getAttempt.status, 200, getAttempt.text);
      assert.strictEqual(getAttempt.body.attempt_id, aid);

      const subAttempt = await request(app).post(`/api/exam-prep/attempts/${aid}/submit`).set('Authorization', `Bearer ${s.stuAToken}`);
      assert.strictEqual(subAttempt.status, 200, subAttempt.text);

      const analytics = await request(app).get(`/api/exam-prep/quizzes/${quizId}/analytics`).set('Authorization', `Bearer ${s.facToken}`);
      assert.strictEqual(analytics.status, 200, analytics.text);
      assert.ok(analytics.body.stats.total_attempts >= 1);

      // Practice flow
      const pStart = await request(app).post('/api/exam-prep/practice/start').set('Authorization', `Bearer ${s.stuAToken}`).send({ subject: 'DBMS', count: 2 });
      assert.strictEqual(pStart.status, 201, pStart.text);
      const pSid = pStart.body.session_id;

      const pGetOpen = await request(app).get(`/api/exam-prep/practice/${pSid}`).set('Authorization', `Bearer ${s.stuAToken}`);
      assert.strictEqual(pGetOpen.status, 200);
      assert.strictEqual(pGetOpen.body.questions[0].correct_index, undefined);

      const pAns = await request(app).post(`/api/exam-prep/practice/${pSid}/answer`).set('Authorization', `Bearer ${s.stuAToken}`).send({ index: 0, optionIndex: 0 });
      assert.strictEqual(pAns.status, 200);
      assert.ok('correct' in pAns.body && 'explanation' in pAns.body);

      const pSub = await request(app).post(`/api/exam-prep/practice/${pSid}/submit`).set('Authorization', `Bearer ${s.stuAToken}`);
      assert.strictEqual(pSub.status, 200);
      assert.strictEqual(pSub.body.session_id, pSid);
    });

    await test('Skills certifications/projects/recommendations + Career 5-pillar dashboard', async () => {
      const sk = await request(app).put('/api/skills/profile/javascript').set('Authorization', `Bearer ${s.stuAToken}`).send({ score: 85 });
      assert.strictEqual(sk.status, 200);

      const cert = await request(app).post('/api/skills/certifications').set('Authorization', `Bearer ${s.stuAToken}`)
        .send({ title: 'Node.js Certified', issuer: 'OpenJS', skillKey: 'nodejs' });
      assert.strictEqual(cert.status, 201, cert.text);

      const proj = await request(app).post('/api/skills/projects').set('Authorization', `Bearer ${s.stuAToken}`)
        .send({ title: 'College ERP Sync', description: 'Unified API', skills: ['nodejs', 'javascript'] });
      assert.strictEqual(proj.status, 201, proj.text);

      const certsList = await request(app).get('/api/skills/certifications').set('Authorization', `Bearer ${s.stuAToken}`);
      assert.strictEqual(certsList.status, 200);
      assert.strictEqual(certsList.body.certifications.length, 1);

      const rec = await request(app).get('/api/skills/career-recommendations').set('Authorization', `Bearer ${s.stuAToken}`);
      assert.strictEqual(rec.status, 200);
      assert.ok(rec.body.recommendations.length > 0);

      const dash = await request(app).get('/api/career/dashboard').set('Authorization', `Bearer ${s.stuAToken}`);
      assert.strictEqual(dash.status, 200, dash.text);
      assert.strictEqual(dash.body.pillars.length, 5);
      assert.strictEqual(dash.body.stats.certifications, 1);
      assert.strictEqual(dash.body.stats.projects, 1);
      assert.ok(dash.body.stats.assessments_passed >= 1);
      assert.ok(dash.body.readiness_score > 0);
    });

    await test('Mentorship Web + Android interoperable request, accept, schedule, rate & overview', async () => {
      const goalRes = await request(app).post('/api/mentorship/goals').set('Authorization', `Bearer ${s.stuAToken}`)
        .send({ title: 'Master System Design', skillKey: 'nodejs' });
      assert.strictEqual(goalRes.status, 201, goalRes.text);

      // Android student connects to Website faculty user directly via /mentors/:id/request
      const connReq = await request(app).post(`/api/mentorship/mentors/${s.facId}/request`).set('Authorization', `Bearer ${s.stuAToken}`)
        .send({ goal: 'Placement Prep' });
      assert.strictEqual(connReq.status, 201, connReq.text);

      // Website request + accept + schedule + rate flow
      const webReq = await request(app).post('/api/mentorship/request').set('Authorization', `Bearer ${s.stuAToken}`)
        .set('X-Client-Dialect', 'website')
        .send({ mentorId: s.facId, type: 'career', goals: ['Mock interview'] });
      assert.strictEqual(webReq.status, 201, webReq.text);
      const msId = String(webReq.body.mentorship._id);

      const acceptRes = await request(app).post(`/api/mentorship/${msId}/accept`).set('Authorization', `Bearer ${s.facToken}`);
      assert.strictEqual(acceptRes.status, 200, acceptRes.text);
      assert.strictEqual(acceptRes.body.mentorship.status, 'active');

      const schedRes = await request(app).post('/api/mentorship/schedule').set('Authorization', `Bearer ${s.facToken}`)
        .send({ mentorshipId: msId, datetime: new Date(Date.now() + 86400000).toISOString(), duration: 45, topic: 'Resume Review' });
      assert.strictEqual(schedRes.status, 201, schedRes.text);
      const sessId = String(schedRes.body.session._id);

      await request(app).put(`/api/mentorship/sessions/${sessId}`).set('Authorization', `Bearer ${s.facToken}`).send({ status: 'completed' });

      const rateRes = await request(app).post(`/api/mentorship/sessions/${sessId}/rate`).set('Authorization', `Bearer ${s.stuAToken}`)
        .send({ rating: 5, feedback: 'Very helpful!' });
      assert.strictEqual(rateRes.status, 200, rateRes.text);

      const ovRes = await request(app).get('/api/mentorship/overview').set('Authorization', `Bearer ${s.stuAToken}`);
      assert.strictEqual(ovRes.status, 200, ovRes.text);
      assert.ok(ovRes.body.stats.completed_sessions >= 1);
      assert.ok(ovRes.body.stats.active_goals >= 1);
    });

    await test('AI submissions, assignment check, interview questions, insights & Gate Passes (/api/gate-passes)', async () => {
      await Result.create({
        collegeId: s.collegeAId,
        studentId: s.stuAId,
        subjectId: new mongoose.Types.ObjectId(),
        examId: new mongoose.Types.ObjectId(),
        subjectName: 'Algorithms',
        marksObtained: 88,
        totalMarks: 100,
      });
      const chk = await request(app).post('/api/ai/check-assignment').set('Authorization', `Bearer ${s.stuAToken}`)
        .send({ subject: 'Algorithms', topic: 'Graphs', content: 'BFS runs in O(V+E).' });
      assert.strictEqual(chk.status, 200, chk.text);

      const subs = await request(app).get('/api/ai/submissions').set('Authorization', `Bearer ${s.stuAToken}`).set('X-Client-Dialect', 'android');
      assert.strictEqual(subs.status, 200, subs.text);
      assert.ok(Array.isArray(subs.body) && subs.body.length >= 1);

      const iq = await request(app).get('/api/ai/interview-questions?type=technical').set('Authorization', `Bearer ${s.stuAToken}`);
      assert.strictEqual(iq.status, 200, iq.text);
      assert.ok(Array.isArray(iq.body.questions) && iq.body.questions.length > 0);

      const ins = await request(app).get('/api/ai/insights').set('Authorization', `Bearer ${s.stuAToken}`);
      assert.strictEqual(ins.status, 200, ins.text);
      assert.ok(Array.isArray(ins.body) && ins.body.length >= 2);

      const gpCreate = await request(app).post('/api/gate-passes').set('Authorization', `Bearer ${s.stuAToken}`)
        .set('X-Client-Dialect', 'android')
        .send({ reason: 'Home visit', out_time: new Date(Date.now() + 3600000).toISOString() });
      assert.strictEqual(gpCreate.status, 201, gpCreate.text);
      const gpId = gpCreate.body.id;

      const gpApp = await request(app).post('/api/gatepass/approve').set('Authorization', `Bearer ${s.adminAToken}`)
        .send({ passId: gpId, status: 'approved' });
      assert.strictEqual(gpApp.status, 200, gpApp.text);

      const gpList = await request(app).get('/api/gate-passes').set('Authorization', `Bearer ${s.stuAToken}`).set('X-Client-Dialect', 'website');
      assert.strictEqual(gpList.status, 200, gpList.text);
      assert.strictEqual(gpList.body.passes[0].status, 'approved');
    });
  } finally {
    if (stuSocket) stuSocket.disconnect();
    await new Promise((resolve) => app.server.close(() => resolve()));
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }

  console.log(`\nFull Parity E2E Result: ${passed}/${total} checks passed.`);
  process.exit(passed === total ? 0 : 1);
}

runSuite().catch((err) => {
  console.error('Fatal full parity suite error:', err);
  process.exit(1);
});
