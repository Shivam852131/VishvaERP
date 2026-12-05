process.env.DISABLE_AUTO_START = 'true';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'wave12-test-jwt-secret-0123456789abcdef0123456789';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'wave12-test-refresh-secret-0123456789abcdef';
process.env.MASTER_ENCRYPTION_KEY = process.env.MASTER_ENCRYPTION_KEY || 'wave12-test-master-key-0123456789abcdef0123';
process.env.MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/vishva_erp_waves12_test';

const assert = require('assert');
const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../backend/server');
const College = require('../backend/models/College');
const User = require('../backend/models/User');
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
    console.error(`  [FAIL] ${name}: ${err.message}`);
  }
}

async function runSuite() {
  console.log('\n===============================================================');
  console.log(' VISHVA ERP - WAVES 1 & 2 CROSS-PLATFORM INTEGRATION SUITE');
  console.log('===============================================================\n');

  console.log('Connecting to Mongo...');
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  console.log('Connected! Dropping isolated test DB...');
  await mongoose.connection.db.dropDatabase();
  console.log('Dropped! Starting tests...');

  const state = {};

  await test('Dual dialect registration & login return collegeAdmin (website) vs college_admin (android)', async () => {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .set('X-Client-Dialect', 'android')
      .send({
        name: 'Dean Alpha',
        email: 'dean.alpha@test.edu',
        password: 'Password@123',
        role: 'college_admin',
        collegeName: 'Alpha Institute',
      });
    assert.strictEqual(reg.status, 201, reg.text);
    assert.strictEqual(reg.body.user.role, 'college_admin');
    state.adminAlphaToken = reg.body.token;
    state.collegeAlphaId = String(reg.body.user.collegeId || reg.body.user.college_id);

    const webLogin = await request(app)
      .post('/api/auth/login')
      .set('X-Client-Dialect', 'website')
      .send({ email: 'dean.alpha@test.edu', password: 'Password@123' });
    assert.strictEqual(webLogin.status, 200);
    assert.strictEqual(webLogin.body.user.role, 'collegeAdmin');

    // Create second tenant College Beta for cross-tenant isolation tests
    const regB = await request(app)
      .post('/api/auth/register')
      .send({
        name: 'Dean Beta',
        email: 'dean.beta@test.edu',
        password: 'Password@123',
        role: 'collegeAdmin',
        collegeName: 'Beta Institute',
      });
    assert.strictEqual(regB.status, 201);
    state.adminBetaToken = regB.body.token;
    state.collegeBetaId = String(regB.body.user.collegeId);
  });

  await test('SEC-05 download ticket minting rejects ?token= and enforces path binding', async () => {
    const rejectQueryTok = await request(app)
      .get(`/api/auth/me?token=${encodeURIComponent(state.adminAlphaToken)}`);
    assert.strictEqual(rejectQueryTok.status, 401);

    const ticketRes = await request(app)
      .post('/api/v1/auth/download-ticket')
      .set('Authorization', `Bearer ${state.adminAlphaToken}`)
      .send({ path: '/api/auth/me' });
    assert.strictEqual(ticketRes.status, 200);
    assert.ok(ticketRes.body.ticket);

    const okTicket = await request(app)
      .get(`/api/auth/me?ticket=${encodeURIComponent(ticketRes.body.ticket)}`);
    assert.strictEqual(okTicket.status, 200);

    const badPath = await request(app)
      .get(`/api/courses?ticket=${encodeURIComponent(ticketRes.body.ticket)}`);
    assert.strictEqual(badPath.status, 401);
  });

  await test('Admin Users CRUD, CSPRNG temp password, SEC-017 tokenVersion bump & immutable audit log', async () => {
    const createStudent = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${state.adminAlphaToken}`)
      .set('X-Client-Dialect', 'android')
      .send({
        name: 'Student One',
        email: 'stu1@alpha.edu',
        role: 'student',
        student_id: 'ALPHA-001',
        year: 1,
        parent_email: 'par1@alpha.edu',
      });
    assert.strictEqual(createStudent.status, 200, createStudent.text);
    assert.ok(createStudent.body.temporaryPassword, 'CSPRNG temp password should be returned');
    assert.ok(createStudent.body.parent && createStudent.body.parent.temporaryPassword);
    state.studentId = createStudent.body.id;

    // Login as student to obtain JWT
    const stuLogin = await request(app)
      .post('/api/auth/login')
      .set('X-Client-Dialect', 'android')
      .send({ email: 'stu1@alpha.edu', password: createStudent.body.temporaryPassword });
    assert.strictEqual(stuLogin.status, 200);
    state.studentToken = stuLogin.body.token;

    // Create faculty member
    const createFac = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${state.adminAlphaToken}`)
      .set('X-Client-Dialect', 'android')
      .send({ name: 'Prof Rao', email: 'rao@alpha.edu', role: 'faculty', password: 'Password@123' });
    assert.strictEqual(createFac.status, 200);
    state.facultyId = createFac.body.id;

    // Cross-tenant admin Beta MUST be denied editing Alpha student
    const crossEdit = await request(app)
      .put(`/api/admin/users/${state.studentId}`)
      .set('Authorization', `Bearer ${state.adminBetaToken}`)
      .send({ name: 'Hacked' });
    assert.strictEqual(crossEdit.status, 403);

    // Promote role test triggers tokenVersion revocation on old token (SEC-017)
    await request(app)
      .put(`/api/admin/users/${state.studentId}`)
      .set('Authorization', `Bearer ${state.adminAlphaToken}`)
      .send({ role: 'faculty' })
      .expect(200);
    const revokedCheck = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${state.studentToken}`);
    assert.strictEqual(revokedCheck.status, 401, 'Old student JWT must be revoked after role change');

    // Revert role back to student and re-login
    await request(app)
      .put(`/api/admin/users/${state.studentId}`)
      .set('Authorization', `Bearer ${state.adminAlphaToken}`)
      .send({ role: 'student' })
      .expect(200);
    const stuReLogin = await request(app)
      .post('/api/auth/login')
      .set('X-Client-Dialect', 'android')
      .send({ email: 'stu1@alpha.edu', password: createStudent.body.temporaryPassword });
    state.studentToken = stuReLogin.body.token;

    // Audit log is readable and strictly append-only (SEC-020)
    const auditRes = await request(app)
      .get('/api/admin/audit-log')
      .set('Authorization', `Bearer ${state.adminAlphaToken}`)
      .set('X-Client-Dialect', 'android');
    assert.strictEqual(auditRes.status, 200);
    assert.ok(Array.isArray(auditRes.body) && auditRes.body.length >= 3);
    assert.ok(auditRes.headers['x-total-count']);

    await assert.rejects(
      () => SecurityAuditLog.updateMany({}, { $set: { action: 'tampered' } }),
      /append-only/i
    );
    await assert.rejects(
      () => SecurityAuditLog.deleteMany({}),
      /append-only/i
    );
  });

  await test('Academic Hierarchy + Subjects + Courses + Assignments + Promotion preserves history', async () => {
    const h = { Authorization: `Bearer ${state.adminAlphaToken}`, 'X-Client-Dialect': 'android' };

    const ses = await request(app).post('/api/academic/sessions').set(h).send({ name: '2026-27', is_current: true });
    assert.strictEqual(ses.status, 201, ses.text);
    const prog = await request(app).post('/api/academic/programs').set(h).send({ name: 'B.Tech', code: 'BTECH', duration_years: 4 });
    assert.strictEqual(prog.status, 201, prog.text);
    const branch = await request(app).post('/api/academic/branches').set(h).send({ program_id: prog.body.id, name: 'Computer Science', code: 'CSE' });
    assert.strictEqual(branch.status, 201, branch.text);
    const sec = await request(app).post('/api/academic/sections').set(h).send({ program_id: prog.body.id, branch_id: branch.body.id, name: 'A', year: 1 });
    assert.strictEqual(sec.status, 201, sec.text);
    const subj = await request(app).post('/api/academic/subjects').set(h).send({
      name: 'Data Structures', code: 'CS201', program_id: prog.body.id, branch_id: branch.body.id, year: 1, semester: 1, credits: 4,
    });
    assert.strictEqual(subj.status, 201, subj.text);
    state.courseId = subj.body.id;

    const facAssign = await request(app).post('/api/academic/assignments').set(h).send({
      session_id: ses.body.id, course_id: subj.body.id, faculty_id: state.facultyId, section_id: sec.body.id,
    });
    assert.strictEqual(facAssign.status, 201, facAssign.text);

    const enr = await request(app).post('/api/academic/enrollments').set(h).send({
      session_id: ses.body.id, program_id: prog.body.id, branch_id: branch.body.id, section_id: sec.body.id, year: 1, semester: 1, studentIds: [state.studentId],
    });
    assert.strictEqual(enr.status, 201, enr.text);
    assert.strictEqual(enr.body.created, 1);

    const subjEnr = await request(app).post('/api/academic/enrollments/subjects').set(h).send({
      session_id: ses.body.id, program_id: prog.body.id, year: 1, semester: 1, studentIds: [state.studentId],
    });
    assert.strictEqual(subjEnr.status, 201, subjEnr.text);
    assert.strictEqual(subjEnr.body.created, 1);

    const promo = await request(app).post('/api/academic/enrollments/promote').set(h).send({
      session_id: ses.body.id, to_year: 1, to_semester: 2, studentIds: [state.studentId],
    });
    assert.strictEqual(promo.status, 200);
    assert.strictEqual(promo.body.promoted, 1);

    const listEnr = await request(app).get('/api/academic/enrollments').set(h);
    assert.strictEqual(listEnr.status, 200);
    assert.strictEqual(listEnr.body.length, 2, 'Both historical promoted row and new active row must exist');
  });

  await test('Wave 1 Conflicts (Notes, Exams/GeneratedExams/QuestionBank, Classrooms/Schedules, Dashboards, Announcements, Visitors)', async () => {
    const ah = { Authorization: `Bearer ${state.adminAlphaToken}`, 'X-Client-Dialect': 'android' };

    // Notes create (JSON without multipart files), update PUT /:id, read Android array vs Website wrapper
    const noteCreate = await request(app).post('/api/notes').set(ah).send({
      courseId: state.courseId, title: 'Trees & Graphs', content: 'BFS and DFS lecture summary',
    });
    assert.strictEqual(noteCreate.status, 201, noteCreate.text);
    const notePut = await request(app).put(`/api/notes/${noteCreate.body.id}`).set(ah).send({ title: 'Trees & Graphs v2' });
    assert.strictEqual(notePut.status, 200, notePut.text);
    assert.strictEqual(notePut.body.title, 'Trees & Graphs v2');

    // Exam generate + hall-ticket + generated-exams + Question Bank
    const genExam = await request(app).post('/api/exams/generate').set(ah).send({
      courseId: state.courseId, title: 'Midterm DSA', type: 'midterm', totalMarks: 50,
    });
    assert.strictEqual(genExam.status, 201, genExam.text);
    const hallTicket = await request(app)
      .get(`/api/exams/${genExam.body.exam_id}/hall-ticket`)
      .set({ Authorization: `Bearer ${state.studentToken}`, 'X-Client-Dialect': 'android' });
    assert.strictEqual(hallTicket.status, 200, hallTicket.text);
    assert.strictEqual(hallTicket.body.exam_title, 'Midterm DSA');

    const qbPost = await request(app).post('/api/question-bank').set(ah).send({
      subject: 'DSA', question: 'What is worst-case Big-O of QuickSort?', difficulty: 'medium', options: ['O(n)', 'O(n^2)'], correctAnswer: 'O(n^2)',
    });
    assert.strictEqual(qbPost.status, 201, qbPost.text);
    const qbStats = await request(app).get('/api/question-bank/stats').set(ah);
    assert.strictEqual(qbStats.status, 200);
    assert.strictEqual(qbStats.body.total, 1);

    // Classroom & Schedule
    const room = await request(app).post('/api/classrooms').set(ah).send({ name: 'LH-101', building: 'Main', capacity: 60 });
    assert.strictEqual(room.status, 201, room.text);
    const sched = await request(app).post('/api/schedules').set(ah).send({ courseId: state.courseId, classroomId: room.body.id, dayOfWeek: 'monday' });
    assert.strictEqual(sched.status, 201, sched.text);

    // Announcement & Dashboard & Visitor
    const ann = await request(app).post('/api/announcements').set(ah).send({ title: 'Welcome', body: 'Classes start Monday', audience: 'all' });
    assert.strictEqual(ann.status, 201, ann.text);
    const dashAdmin = await request(app).get('/api/dashboard/admin').set(ah);
    assert.strictEqual(dashAdmin.status, 200);
    assert.ok(dashAdmin.body.courses >= 1);
    const visDeniedGet = await request(app).get('/api/visitors').set({ Authorization: `Bearer ${state.studentToken}`, 'X-Client-Dialect': 'android' });
    assert.strictEqual(visDeniedGet.status, 403);
    const visDeniedPost = await request(app).post('/api/visitors').set({ Authorization: `Bearer ${state.studentToken}`, 'X-Client-Dialect': 'android' }).send({
      name: 'Parent Guest', phone: '9876543210',
    });
    assert.strictEqual(visDeniedPost.status, 403);
    const vis = await request(app).post('/api/visitors').set(ah).send({
      name: 'Parent Guest', phone: '9876543210',
    });
    assert.strictEqual(vis.status, 201, vis.text);
  });

  await mongoose.connection.db.dropDatabase();
  await mongoose.connection.close();

  console.log('\n===============================================================');
  console.log(` SUMMARY: ${passed} of ${total} Waves 1-2 tests passed (${Math.round((passed / total) * 100)}%)`);
  console.log('===============================================================\n');
  process.exit(passed === total ? 0 : 1);
}

runSuite().catch(async (err) => {
  console.error('Waves 1-2 suite crashed:', err);
  try { await mongoose.connection.close(); } catch {}
  process.exit(1);
});
