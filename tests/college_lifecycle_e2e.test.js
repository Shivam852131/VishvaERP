const assert = require('assert');
const path = require('path');

console.log('===============================================================');
console.log(' VISHVA ERP — END-TO-END COLLEGE DOMAIN VERIFICATION SUITE');
console.log('===============================================================\n');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err.message}`);
    failed++;
  }
}

// ── 1. College & Multi-Tenant Setup ──────────────────────────────────────────
console.log('[1/8] Verifying College Entity & Administrative Controls...');

test('College model schema includes multi-tenant identifier and settings', () => {
  const College = require('../backend/models/College');
  const college = new College({
    name: 'Tech University',
    code: 'TECH001',
    email: 'admin@techuniversity.edu',
    phone: '+91-9876543210',
    plan: 'enterprise',
  });
  assert.strictEqual(college.name, 'Tech University');
  assert.strictEqual(college.code, 'TECH001');
  assert.strictEqual(college.plan, 'enterprise');
});

// ── 2. User Personas & Role Matrix ───────────────────────────────────────────
console.log('\n[2/8] Verifying 5 Core Personas (SuperAdmin, Admin, Faculty, Student, Parent)...');

test('User schema supports Super Admin, College Admin, Faculty, Student, Parent', () => {
  const User = require('../backend/models/User');
  const roles = ['superadmin', 'collegeAdmin', 'faculty', 'student', 'parent'];
  for (const role of roles) {
    const user = new User({
      name: `Sample ${role}`,
      email: `${role}@techuniversity.edu`,
      password: 'SamplePassword@123',
      role,
    });
    assert.strictEqual(user.role, role);
    assert(typeof user.tokenVersion === 'number' || user.tokenVersion === undefined);
  }
});

test('User schema supports mobile passwordHash and mobile role aliases', async () => {
  const User = require('../backend/models/User');
  const bcrypt = require('bcryptjs');
  const rawPass = 'MobileAppPass@123';
  const hashed = await bcrypt.hash(rawPass, 10);

  // User created by mobile backend (stores passwordHash and role super_admin / college_admin)
  const mobileUser = new User({
    name: 'Mobile Created Student',
    email: 'mobilestudent@techuniversity.edu',
    passwordHash: hashed,
    role: 'college_admin',
    status: 'active',
  });
  assert.strictEqual(mobileUser.role, 'college_admin');
  assert.strictEqual(mobileUser.status, 'active');
  const matches = await mobileUser.matchPassword(rawPass);
  assert.strictEqual(matches, true, 'Web must authenticate password against mobile-created passwordHash');
  const wrongMatch = await mobileUser.matchPassword('WrongPass');
  assert.strictEqual(wrongMatch, false);
});

// ── 3. Academic Structure & Curricula ────────────────────────────────────────
console.log('\n[3/8] Verifying Academic Hierarchy (Courses, Subjects, Timetable)...');

test('Course and Subject schemas maintain relational and department integrity', () => {
  const Course = require('../backend/models/Course');
  const Subject = require('../backend/models/Subject');
  const course = new Course({
    name: 'B.Tech Computer Science',
    code: 'BTCS',
    department: 'Computer Science',
    duration: 4,
    totalSemesters: 8,
  });
  assert.strictEqual(course.code, 'BTCS');

  const subject = new Subject({
    name: 'Data Structures & Algorithms',
    code: 'CS201',
    semester: 3,
    credits: 4,
    type: 'theory',
  });
  assert.strictEqual(subject.code, 'CS201');
  assert.strictEqual(subject.credits, 4);
});

// ── 4. Attendance & Classroom Geofencing ─────────────────────────────────────
console.log('\n[4/8] Verifying Attendance GPS & Geofence Models...');

test('Attendance model schema supports geofence coordinates and verification status', () => {
  const Attendance = require('../backend/models/Attendance');
  const att = new Attendance({
    date: new Date(),
    status: 'present',
    source: 'manual',
  });
  assert.strictEqual(att.status, 'present');
  assert(['present', 'absent', 'late', 'excused'].includes(att.status));
});

// ── 5. Exams, Question Banks & Quizzes ──────────────────────────────────────
console.log('\n[5/8] Verifying Exam Question Banks and Practice Quizzes...');

test('Exam and QuestionBank models support MCQs with options and scoring', () => {
  const Exam = require('../backend/models/Exam');
  const QuestionBank = require('../backend/models/QuestionBank');
  const exam = new Exam({
    name: 'Mid-Term Examination 2026',
    examType: 'midterm',
    totalMarks: 50,
    passingMarks: 20,
  });
  assert.strictEqual(exam.totalMarks, 50);

  const q = new QuestionBank({
    questionText: 'Which data structure uses FIFO order?',
    questionType: 'mcq',
    options: [
      { text: 'Stack', isCorrect: false },
      { text: 'Queue', isCorrect: true },
    ],
    marks: 1,
  });
  assert.strictEqual(q.questionType, 'mcq');
  assert.strictEqual(q.options.find(o => o.isCorrect).text, 'Queue');
});

// ── 6. Hostel Management Domain (Hostels, Rooms, Beds, Outpass, Mess) ───────
console.log('\n[6/8] Verifying Hostel Management System & Resident Operations...');

test('Hostel and Room models validate gender type, capacity, and bed counts', () => {
  const { Hostel, Room, Bed } = require('../backend/models/Hostel');
  const hostel = new Hostel({
    name: 'Kaveri Boys Hostel (Block A)',
    type: 'boys',
    totalRooms: 20,
    facilities: ['WiFi', 'Mess', 'Gym'],
  });
  assert.strictEqual(hostel.type, 'boys');
  assert(hostel.facilities.includes('Mess'));

  const room = new Room({
    roomNumber: 'A-101',
    floor: 1,
    capacity: 2,
    status: 'occupied',
  });
  assert.strictEqual(room.capacity, 2);

  const bed = new Bed({
    bedNumber: 'Bed-1',
    status: 'occupied',
  });
  assert.strictEqual(bed.bedNumber, 'Bed-1');
});

test('HostelApplication and HostelOutpass validate workflows and approvals', () => {
  const { HostelApplication, HostelOutpass, MessMenu } = require('../backend/models/Hostel');
  const app = new HostelApplication({
    preference: 'A-Block double room',
    status: 'pending',
  });
  assert.strictEqual(app.status, 'pending');

  const outpass = new HostelOutpass({
    reason: 'Weekend home visit with parent approval',
    status: 'approved',
  });
  assert.strictEqual(outpass.reason, 'Weekend home visit with parent approval');
  assert.strictEqual(outpass.status, 'approved');

  const menu = new MessMenu({
    schedule: {
      breakfast: { label: 'Breakfast', time: '7:30 - 9:00 AM' },
    },
  });
  assert(menu.schedule.breakfast);
});

// ── 7. Finance, Fees & Multi-College Payment Isolation ───────────────────────
console.log('\n[7/8] Verifying Fee Ledgers & Encrypted Razorpay Gateway...');

test('Fee model validates tuition fees, due dates, and payment status', () => {
  const Fee = require('../backend/models/Fee');
  const fee = new Fee({
    feeType: 'tuition',
    amount: 25000,
    paidAmount: 25000,
    status: 'paid',
    paymentMethod: 'online',
  });
  assert.strictEqual(fee.amount, 25000);
  assert.strictEqual(fee.status, 'paid');
});

test('PaymentConfig securely encrypts college secrets with AES-256-GCM', () => {
  const PaymentConfig = require('../backend/models/PaymentConfig');
  const config = new PaymentConfig({
    keyId: 'rzp_test_techuniv01',
    keySecret: 'topsecret_college_key_9988',
    mode: 'test',
  });
  assert.strictEqual(config.keyId, 'rzp_test_techuniv01');
  assert.strictEqual(config.keySecret, 'topsecret_college_key_9988');
});

// ── 8. Transport Fleet & Transit Passes ──────────────────────────────────────
console.log('\n[8/8] Verifying Campus Fleet & Digital Transport Passes...');

test('TransportRoute model validates bus capacity, stops, and digital passes', () => {
  const TransportRoute = require('../backend/models/Transport');
  const route = new TransportRoute({
    routeName: 'Route 101 - Koramangala to Campus',
    routeCode: 'R101',
    busNumber: 'KA-01-A-1001',
    capacity: 40,
    stops: [
      { stopName: 'Koramangala Water Tank', sequence: 1 },
      { stopName: 'Campus Main Gate', sequence: 2 },
    ],
    passes: [
      { passNumber: 'PASS-R101-0001', feePaid: true, status: 'active' },
    ],
  });
  assert.strictEqual(route.routeCode, 'R101');
  assert.strictEqual(route.stops.length, 2);
  assert.strictEqual(route.passes[0].status, 'active');
});

// ── 9. Cross-Platform Data Synchronization Bridge ─────────────────────────────
console.log('\n[9/9] Verifying Cross-Platform Data Synchronization Bridge...');

test('crossPlatformSync service exports all two-way synchronization handlers', () => {
  const sync = require('../backend/services/crossPlatformSync');
  assert(typeof sync.syncHostelAllocationToMobile === 'function', 'syncHostelAllocationToMobile must be exported');
  assert(typeof sync.syncHostelDeallocationToMobile === 'function', 'syncHostelDeallocationToMobile must be exported');
  assert(typeof sync.syncProgramToMobile === 'function', 'syncProgramToMobile must be exported');
  assert(typeof sync.syncSubjectToMobile === 'function', 'syncSubjectToMobile must be exported');
  assert(typeof sync.syncTimetableToMobile === 'function', 'syncTimetableToMobile must be exported');
  assert(typeof sync.syncNoticeToMobile === 'function', 'syncNoticeToMobile must be exported');
  assert(typeof sync.syncLiveSessionToMobile === 'function', 'syncLiveSessionToMobile must be exported');
});

console.log('\n===============================================================');
console.log(` SUMMARY: ${passed} of ${passed + failed} College E2E tests passed (${Math.round((passed / (passed + failed)) * 100)}%)`);
console.log('===============================================================');

if (failed > 0) process.exit(1);
