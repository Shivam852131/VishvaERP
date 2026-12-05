require('dotenv').config({ path: require('path').resolve(__dirname, '..', '.env') });
const dns = require('dns');
if (process.env.MONGO_URI && process.env.MONGO_URI.includes('+srv')) {
  try {
    dns.setServers(['8.8.8.8', '8.8.4.4']);
  } catch (dnsErr) {
    console.warn('DNS server fallback notice:', dnsErr.message);
  }
}
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('./models/User');
const College = require('./models/College');
const Course = require('./models/Course');
const Subject = require('./models/Subject');
const Attendance = require('./models/Attendance');
const Exam = require('./models/Exam');
const Result = require('./models/Result');
const Fee = require('./models/Fee');
const Leave = require('./models/Leave');
const Timetable = require('./models/Timetable');
const Assignment = require('./models/Assignment');
const Notice = require('./models/Notice');
const { Book } = require('./models/Library');
const {
  Hostel,
  Room,
  Bed,
  HostelApplication,
  HostelOutpass,
  HostelVisitor,
  MessMenu,
} = require('./models/Hostel');
const PaymentConfig = require('./models/PaymentConfig');
const TransportRoute = require('./models/Transport');
const Subscription = require('./models/Subscription');
const PlatformSetting = require('./models/PlatformSetting');
const QuestionBank = require('./models/QuestionBank');
const Quiz = require('./models/Quiz');

const DEPARTMENTS = ['Computer Science', 'Electronics', 'Mechanical', 'Civil', 'Business Administration'];
const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const TIMES = ['09:00', '10:00', '11:00', '12:00', '14:00', '15:00', '16:00'];
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function randomDate(s, e) { return new Date(s.getTime() + Math.random() * (e.getTime() - s.getTime())); }

async function seed() {
  const uri = process.env.MONGO_URI || 'mongodb://localhost:27017/vishvaerp';
  await mongoose.connect(uri);
  console.log('\n=== VishvaERP Database Seeder ===\n');

  const args = process.argv.slice(2);
  if (args.includes('--drop')) {
    const cols = await mongoose.connection.db.listCollections().toArray();
    for (const c of cols) await mongoose.connection.db.dropCollection(c.name);
    console.log('All collections dropped.\n');
  }

  // 1. Platform Settings
  console.log('1. Creating platform settings...');
  await PlatformSetting.findOneAndUpdate({ key: 'platform' }, {
    key: 'platform',
    general: { appName: 'VishvaERP', appVersion: '2.0.0', supportEmail: 'support@vishvaerp.com', timezone: 'Asia/Kolkata', dateFormat: 'DD/MM/YYYY' },
    security: { maxLoginAttempts: 5, sessionTimeout: 60, passwordMinLength: 6 },
    ai: { enabled: true, defaultModel: 'gpt-4o-mini', features: ['chat', 'tutor', 'notes', 'exam-generator'] },
  }, { upsert: true, new: true });

  // 2. Super Admin
  console.log('2. Creating super admin...');
  const saEmail = process.env.SUPER_ADMIN_EMAIL || 'superadmin@vishvaerp.com';
  const saPass = process.env.SUPER_ADMIN_PASSWORD || 'SuperAdmin@123';
  let sa = await User.findOne({ email: saEmail });
  if (!sa) sa = await User.create({ name: 'Super Admin', email: saEmail, password: saPass, role: 'superadmin', isActive: true });
  console.log('   Super Admin: ' + sa.email);

  if (args.includes('--no-sample')) {
    console.log('\nSeeder finished (--no-sample, base only).');
    await mongoose.connection.close(); process.exit(0);
  }

  // 3. College
  console.log('3. Creating sample college...');
  const demoExpiry = new Date(Date.now() + 365 * 86400000);
  const [college] = await College.insertMany([
    { name: 'Vishva Institute of Technology', code: 'VIT', email: 'admin@techuniversity.edu', phone: '+91-9876543210', address: 'Tech Campus, Electronic City', city: 'Bangalore', state: 'Karnataka', country: 'India', isActive: true, plan: 'enterprise', planExpiry: demoExpiry, departments: DEPARTMENTS },
  ]);
  await Subscription.create({
    collegeId: college._id,
    plan: 'enterprise',
    amount: 0,
    status: 'active',
    billingCycle: 'yearly',
    startDate: new Date(),
    endDate: demoExpiry,
  });
  // Also register alias code TECH001 for legacy references
  await College.updateOne(
    { code: 'TECH001' },
    { $setOnInsert: { name: 'Vishva Institute of Technology', code: 'TECH001', email: 'admin@techuniversity.edu', phone: '+91-9876543210', address: 'Tech Campus, Electronic City', city: 'Bangalore', state: 'Karnataka', country: 'India', isActive: true, plan: 'enterprise', planExpiry: demoExpiry, departments: DEPARTMENTS } },
    { upsert: true }
  );

  // 4. Users
  console.log('4. Creating sample users...');
  const ca = await User.create({ name: 'Dr. A. Sharma', email: 'admin@techuniversity.edu', password: 'Admin@123', role: 'collegeAdmin', collegeId: college._id, college: college.name, status: 'active', isActive: true });
  college.adminId = ca._id; await college.save();

  // Mobile College Admin persona
  await User.create({ name: 'Ananya Reddy', email: 'ananya@campus.edu', password: 'Admin@123', role: 'collegeAdmin', collegeId: college._id, college: college.name, status: 'active', isActive: true });
  await User.create({ name: 'Campus Admin', email: 'admin@vishvaerp.com', password: 'Admin@123456', role: 'collegeAdmin', collegeId: college._id, college: college.name, status: 'active', isActive: true });

  const fData = [
    { name: 'Prof. Rajesh Kumar', email: 'rajesh@techuniversity.edu', department: 'Computer Science' },
    { name: 'Dr. Sunita Verma', email: 'sunita@techuniversity.edu', department: 'Computer Science' },
    { name: 'Prof. Amit Patel', email: 'amit@techuniversity.edu', department: 'Electronics' },
    { name: 'Dr. Priya Singh', email: 'priya@techuniversity.edu', department: 'Mechanical' },
    { name: 'Dr. Meera Iyer', email: 'meera@campus.edu', department: 'Computer Science' },
  ];
  const faculty = [];
  for (const f of fData) {
    const fac = await User.create(Object.assign({}, f, { password: 'Faculty@123', role: 'faculty', collegeId: college._id, college: college.name, status: 'active', subjects: [], isActive: true }));
    faculty.push(fac);
  }

  const sNames = ['Aarav Sharma','Diya Patel','Arjun Singh','Ananya Sharma','Rohan Verma','Ishita Kumar','Vivaan Reddy','Myra Joshi','Aditya Nair','Sara Khan'];
  const students = [];
  for (let i = 0; i < sNames.length; i++) {
    const s = await User.create({
      name: sNames[i], email: 'student' + (i+1) + '@techuniversity.edu', password: 'Student@123', role: 'student',
      collegeId: college._id, college: college.name, status: 'active', rollNo: 'VIT-' + String(i+1).padStart(3,'0'), semester: SEMESTERS[i % SEMESTERS.length],
      department: DEPARTMENTS[i % DEPARTMENTS.length], isActive: true, gender: i % 2 === 0 ? 'male' : 'female',
      enrollmentNo: 'ENR24' + String(i+1).padStart(5,'0'),
      admissionDate: randomDate(new Date('2023-06-01'), new Date('2024-08-01')),
      dateOfBirth: randomDate(new Date('2000-01-01'), new Date('2006-12-31')),
    });
    students.push(s);
  }

  // Mobile student persona: aarav@campus.edu
  const aaravCampus = await User.create({
    name: 'Aarav Sharma', email: 'aarav@campus.edu', password: 'Student@123', role: 'student',
    collegeId: college._id, college: college.name, status: 'active', rollNo: 'VIT-001', semester: 3,
    department: 'Computer Science', isActive: true, gender: 'male', enrollmentNo: 'ENR2400001',
    admissionDate: new Date('2023-08-01'), dateOfBirth: new Date('2003-05-15'),
  });
  students.push(aaravCampus);

  for (let i = 0; i < 2; i++) {
    const p = await User.create({ name: 'Parent ' + (i+1), email: 'parent' + (i+1) + '@example.com', password: 'Parent@123', role: 'parent', collegeId: college._id, college: college.name, status: 'active', children: [students[i]._id], isActive: true });
    students[i].parentId = p._id; await students[i].save();
  }

  // Mobile Parent persona: rohit@campus.edu
  const rohitCampus = await User.create({ name: 'Rohit Sharma', email: 'rohit@campus.edu', password: 'Parent@123', role: 'parent', collegeId: college._id, college: college.name, status: 'active', children: [aaravCampus._id], isActive: true });
  aaravCampus.parentId = rohitCampus._id; await aaravCampus.save();

  // Additional campus personnel
  await User.create({ name: 'Rajesh Accountant', email: 'accountant@techuniversity.edu', password: 'Accountant@123', role: 'accountant', collegeId: college._id, college: college.name, status: 'active', isActive: true });
  await User.create({ name: 'Anita Librarian', email: 'librarian@techuniversity.edu', password: 'Librarian@123', role: 'librarian', collegeId: college._id, college: college.name, status: 'active', isActive: true });
  await User.create({ name: 'Ramesh Warden', email: 'warden@techuniversity.edu', password: 'Warden@123', role: 'warden', collegeId: college._id, college: college.name, status: 'active', isActive: true });
  await User.create({ name: 'Suresh Transport', email: 'transport@techuniversity.edu', password: 'Transport@123', role: 'transport', collegeId: college._id, college: college.name, status: 'active', isActive: true });

  console.log('   ' + faculty.length + ' faculty, ' + students.length + ' students, plus admins, parents, and campus staff');

  // 5. Courses & Subjects
  console.log('5. Creating courses and subjects...');
  const courses = await Course.insertMany([
    { collegeId: college._id, name: 'B.Tech Computer Science', code: 'BTCS', department: 'Computer Science', duration: 4, totalSemesters: 8 },
    { collegeId: college._id, name: 'B.Tech Electronics', code: 'BTEC', department: 'Electronics', duration: 4, totalSemesters: 8 },
  ]);

  const subjects = [];
  const sData = [
    { name: 'Data Structures', code: 'CS201', course: 'BTCS', sem: 3, credits: 4, type: 'theory' },
    { name: 'Algorithms', code: 'CS202', course: 'BTCS', sem: 3, credits: 4, type: 'theory' },
    { name: 'Database Systems', code: 'CS301', course: 'BTCS', sem: 4, credits: 3, type: 'theory' },
    { name: 'Operating Systems', code: 'CS401', course: 'BTCS', sem: 5, credits: 4, type: 'theory' },
    { name: 'Digital Electronics', code: 'EC201', course: 'BTEC', sem: 3, credits: 4, type: 'theory' },
  ];
  for (const sd of sData) {
    const c = courses.find(function(x) { return x.code === sd.course; });
    const f = pick(faculty);
    const sub = await Subject.create({ collegeId: college._id, courseId: c ? c._id : null, name: sd.name, code: sd.code, semester: sd.sem, credits: sd.credits, facultyId: f._id, type: sd.type, isActive: true });
    subjects.push(sub);
    f.subjects.push(sub._id); await f.save();
  }
  console.log('   ' + subjects.length + ' subjects across ' + courses.length + ' courses');

  // 6. Timetable
  console.log('6. Creating timetable...');
  const ttData = subjects.map(function(s) {
    return { collegeId: college._id, subjectId: s._id, facultyId: pick(faculty)._id, courseId: s.courseId, semester: s.semester, dayOfWeek: pick(DAYS), startTime: pick(TIMES), endTime: '11:00', room: 'Room-' + Math.floor(100+Math.random()*200), type: 'lecture', isActive: true };
  });
  await Timetable.insertMany(ttData);
  console.log('   ' + ttData.length + ' timetable slots');

  // 7. Attendance
  console.log('7. Creating attendance records...');
  const attRecords = [];
  for (const st of students) {
    const ss = subjects.filter(function(s) { return s.semester === st.semester; });
    for (const sub of ss.slice(0, 2)) {
      for (let d = 0; d < 10; d++) {
        const date = new Date(); date.setDate(date.getDate() - d*2);
        if (date.getDay() === 0 || date.getDay() === 6) continue;
        attRecords.push({ collegeId: college._id, studentId: st._id, subjectId: sub._id, facultyId: pick(faculty)._id, date: date, status: pick(['present','present','present','absent','late']), source: 'manual' });
      }
    }
  }
  if (attRecords.length > 0) {
    try { await Attendance.insertMany(attRecords, { ordered: false }); } catch (e) { console.log('   (some attendance records skipped)'); }
  }
  console.log('   ' + attRecords.length + ' attendance records');

  // 8. Exams & Results
  console.log('8. Creating exams and results...');
  for (const sub of subjects) {
    const exam = await Exam.create({ collegeId: college._id, subjectId: sub._id, courseId: sub.courseId, semester: sub.semester, name: sub.name + ' - Mid Term', examType: 'midterm', date: randomDate(new Date('2024-09-01'), new Date('2024-11-30')), startTime: '10:00', duration: 180, totalMarks: 50, passingMarks: 20, venue: 'Hall-' + Math.floor(1+Math.random()*5), isPublished: true });
    const es = students.filter(function(st) { return st.semester === sub.semester; });
    const results = es.map(function(st) {
      const marks = Math.floor(Math.random() * 46) + 5;
      const pct = (marks / 50) * 100;
      const grade = pct >= 90 ? 'O' : pct >= 80 ? 'A+' : pct >= 70 ? 'A' : pct >= 60 ? 'B+' : pct >= 50 ? 'B' : pct >= 40 ? 'C' : 'F';
      return { collegeId: college._id, studentId: st._id, examId: exam._id, subjectId: sub._id, marksObtained: marks, totalMarks: 50, percentage: Number(pct.toFixed(2)), grade: grade, gradePoints: grade === 'O' ? 10 : grade === 'A+' ? 9 : grade === 'A' ? 8 : grade === 'B+' ? 7 : grade === 'B' ? 6 : grade === 'C' ? 5 : 0, publishedAt: new Date() };
    });
    if (results.length > 0) { try { await Result.insertMany(results, { ordered: false }); } catch (e) {} }
  }

  // 9. Fees
  console.log('9. Creating fee records...');
  const feeRecords = students.map(function(st) {
    return { collegeId: college._id, studentId: st._id, feeType: 'tuition', amount: 25000, dueDate: new Date('2024-07-15'), paidDate: new Date('2024-07-10'), paidAmount: 25000, status: 'paid', receiptNo: 'RCPT-' + st.rollNo, paymentMethod: 'online', semester: st.semester, academicYear: '2024-2025' };
  });
  if (feeRecords.length > 0) { try { await Fee.insertMany(feeRecords, { ordered: false }); } catch (e) {} }

  // 10. Leaves
  console.log('10. Creating leave records...');
  for (const f of faculty.slice(0, 2)) {
    await Leave.create({ collegeId: college._id, userId: f._id, leaveType: 'casual', startDate: new Date('2024-08-01'), endDate: new Date('2024-08-02'), reason: 'Personal', status: 'approved', approvedBy: ca._id });
  }

  // 11. Library
  console.log('11. Creating library books...');
  try {
    await Book.insertMany([
      { collegeId: college._id, title: 'Introduction to Algorithms', author: 'CLRS', isbn: '978-0262033848', category: 'Computer Science', totalCopies: 10, availableCopies: 8, location: 'CS-Shelf-A1', isActive: true },
      { collegeId: college._id, title: 'Database System Concepts', author: 'Silberschatz', isbn: '978-0073523323', category: 'Computer Science', totalCopies: 8, availableCopies: 6, location: 'CS-Shelf-B2', isActive: true },
    ]);
  } catch (e) {}

  // 12. Notices
  console.log('12. Creating notices...');
  try {
    await Notice.insertMany([
      { collegeId: college._id, title: 'Holiday Notice - Diwali', content: 'College closed Oct 30 to Nov 3.', type: 'holiday', targetRoles: ['student','faculty'], isPinned: true, isActive: true, createdBy: ca._id },
      { collegeId: college._id, title: 'Exam Schedule', content: 'Mid-term exam schedule published.', type: 'exam', targetRoles: ['student'], isActive: true, createdBy: ca._id },
    ]);
  } catch (e) {}

  // 13. Question Bank & Quiz (MCQ exam-prep module)
  console.log('13. Creating question bank & a sample quiz...');
  let seededQuestions = 0;
  let seededQuiz = null;
  try {
    const qSubject = subjects.find(function(s) { return !!s.facultyId; }) || subjects[0];
    if (qSubject) {
      const qAuthor = qSubject.facultyId || pick(faculty)._id;
      const mkMcq = function(text, opts, correctIdx, unit, difficulty) {
        return {
          collegeId: college._id, subjectId: qSubject._id, createdBy: qAuthor,
          unit: unit, chapter: 'Fundamentals', questionText: text, questionType: 'mcq',
          options: opts.map(function(t, i) { return { text: t, isCorrect: i === correctIdx }; }),
          difficulty: difficulty || 'easy', marks: 1,
          explanation: 'See the standard definition for this concept.',
          source: 'manual', educationLevel: 'undergraduate', tags: ['seed'],
        };
      };
      const qDocs = await QuestionBank.insertMany([
        mkMcq('Which data structure uses FIFO order?', ['Stack', 'Queue', 'Tree', 'Graph'], 1, 'Data Structures'),
        mkMcq('Time complexity of binary search?', ['O(n)', 'O(log n)', 'O(n log n)', 'O(1)'], 1, 'Algorithms', 'medium'),
        mkMcq('Which of these is a NoSQL database?', ['MySQL', 'PostgreSQL', 'MongoDB', 'Oracle'], 2, 'Databases'),
        mkMcq('HTTP stands for?', ['HyperText Transfer Protocol', 'High Transfer Text Protocol', 'Hyperlink Text Protocol', 'None'], 0, 'Web'),
        mkMcq('1 GB equals?', ['1024 KB', '1024 MB', '1024 bytes', '1000 MB'], 1, 'Computer Fundamentals'),
        { collegeId: college._id, subjectId: qSubject._id, createdBy: qAuthor, unit: 'Computer Fundamentals', chapter: 'Basics', questionText: 'RAM is volatile memory.', questionType: 'true_false', options: [], correctAnswer: 'True', difficulty: 'easy', marks: 1, explanation: 'RAM contents are lost on power-off.', source: 'manual', educationLevel: 'undergraduate', tags: ['seed'] },
        { collegeId: college._id, subjectId: qSubject._id, createdBy: qAuthor, unit: 'Algorithms', chapter: 'Basics', questionText: 'Define big-O notation in one line.', questionType: 'short_answer', options: [], correctAnswer: 'upper bound on growth rate', difficulty: 'medium', marks: 1, explanation: 'Describes the upper bound of algorithm growth.', source: 'manual', educationLevel: 'undergraduate', tags: ['seed'] },
      ]);
      seededQuestions = qDocs.length;
      const quiz = new Quiz({
        collegeId: college._id, createdBy: qAuthor,
        title: 'Sample Practice Quiz — Computer Science Basics',
        description: 'A short practice quiz generated by the seeder. Try it from the Exam Prep dashboard.',
        type: 'quiz', subjectId: qSubject._id, educationLevel: 'undergraduate',
        sections: [{ name: 'Section A', questionIds: qDocs.map(function(q) { return q._id; }), marksEach: 2 }],
        settings: { duration: 20, maxAttempts: 2, passPercentage: 40, negativeMarking: 0, showResults: true, allowReview: true, shuffleQuestions: false },
        isPublished: true, isActive: true,
      });
      quiz.recomputeTotals();
      await quiz.save();
      seededQuiz = quiz;
    }
  } catch (e) { console.log('   (question bank/quiz seed skipped: ' + e.message + ')'); }
  console.log('   ' + seededQuestions + ' questions' + (seededQuiz ? ', 1 published quiz (' + seededQuiz.questionCount + ' Qs)' : ''));

  // 14. Hostel Management Domain (Hostels, Rooms, Beds, Outpasses, Visitors & Mess Menu)
  console.log('14. Creating comprehensive hostel sample data...');
  try {
    const boysHostel = await Hostel.create({
      collegeId: college._id,
      name: 'Kaveri Boys Hostel (Block A)',
      type: 'boys',
      blockCode: 'BLK-A',
      totalRooms: 20,
      facilities: ['WiFi', 'Power Backup', 'Mess', 'Gym', 'Hot Water'],
      wardenContact: { name: 'Mr. Ramesh Shinde', phone: '+91-9876543230' },
      isActive: true,
    });

    const girlsHostel = await Hostel.create({
      collegeId: college._id,
      name: 'Ganga Girls Hostel (Block B)',
      type: 'girls',
      blockCode: 'BLK-B',
      totalRooms: 20,
      facilities: ['WiFi', 'Power Backup', 'Mess', 'CCTV', 'Hot Water', 'Study Room'],
      wardenContact: { name: 'Mrs. Vandana Patil', phone: '+91-9876543231' },
      isActive: true,
    });

    // Rooms with beds and initial occupants
    const room101Boys = await Room.create({
      collegeId: college._id,
      hostelId: boysHostel._id,
      roomNumber: 'A-101',
      floor: 1,
      capacity: 2,
      occupants: [students[0]._id, students[2]._id],
      status: 'occupied',
      rent: 4500,
      roomType: 'double',
      amenities: ['Attached Washroom', 'Balcony', 'Study Table'],
    });

    const room101Girls = await Room.create({
      collegeId: college._id,
      hostelId: girlsHostel._id,
      roomNumber: 'B-101',
      floor: 1,
      capacity: 2,
      occupants: [students[1]._id, students[3]._id],
      status: 'occupied',
      rent: 4500,
      roomType: 'double',
      amenities: ['Attached Washroom', 'Study Table', 'Air Conditioner'],
    });

    // Bed Inventory
    await Bed.insertMany([
      { collegeId: college._id, hostelId: boysHostel._id, roomId: room101Boys._id, bedNumber: 'Bed-1', occupantId: students[0]._id, status: 'occupied' },
      { collegeId: college._id, hostelId: boysHostel._id, roomId: room101Boys._id, bedNumber: 'Bed-2', occupantId: students[2]._id, status: 'occupied' },
      { collegeId: college._id, hostelId: girlsHostel._id, roomId: room101Girls._id, bedNumber: 'Bed-1', occupantId: students[1]._id, status: 'occupied' },
      { collegeId: college._id, hostelId: girlsHostel._id, roomId: room101Girls._id, bedNumber: 'Bed-2', occupantId: students[3]._id, status: 'occupied' },
    ]);

    // Hostel Admission Applications
    await HostelApplication.insertMany([
      {
        collegeId: college._id,
        studentId: students[4]._id,
        hostelId: boysHostel._id,
        preference: 'A-Block double room',
        status: 'pending',
      },
      {
        collegeId: college._id,
        studentId: students[5]._id,
        hostelId: girlsHostel._id,
        preference: 'B-Block AC double room',
        status: 'approved',
        reviewedBy: ca._id,
        decisionDate: new Date(),
      },
    ]);

    // Hostel Outpasses
    await HostelOutpass.insertMany([
      {
        collegeId: college._id,
        hostelId: boysHostel._id,
        studentId: students[0]._id,
        outTime: new Date(Date.now() - 3600000 * 5),
        expectedReturnTime: new Date(Date.now() + 3600000 * 24),
        reason: 'Weekend home visit with parent approval',
        status: 'approved',
        approvedBy: ca._id,
      },
      {
        collegeId: college._id,
        hostelId: girlsHostel._id,
        studentId: students[1]._id,
        outTime: new Date(),
        expectedReturnTime: new Date(Date.now() + 3600000 * 4),
        reason: 'Academic project group study at library',
        status: 'pending',
      },
    ]);

    // Hostel Visitors
    await HostelVisitor.insertMany([
      {
        collegeId: college._id,
        hostelId: boysHostel._id,
        studentId: students[0]._id,
        visitorName: 'Mr. Rohit Sharma',
        visitorPhone: '+91-9876543215',
        relationship: 'Father',
        purpose: 'Semester fee discussion & semester book delivery',
        entryTime: new Date(Date.now() - 7200000),
      },
    ]);

    // Dynamic Mess Menu
    await MessMenu.create({
      collegeId: college._id,
      hostelId: boysHostel._id,
      schedule: {
        breakfast: { label: 'Breakfast', time: '7:30 - 9:00 AM', items: ['Idli Sambar', 'Poha & Hot Tea', 'Bread Butter Jam', 'Boiled Eggs / Toast'], icon: '🌅' },
        lunch: { label: 'Lunch', time: '12:30 - 2:00 PM', items: ['Steamed Rice', 'Dal Tadka', 'Paneer Butter Masala', 'Warm Chapatis', 'Curd Rice & Pickle'], icon: '☀️' },
        snacks: { label: 'Snacks', time: '4:30 - 5:30 PM', items: ['Crispy Samosa & Mint Chutney', 'Filter Coffee / Masala Tea', 'Biscuits'], icon: '🍵' },
        dinner: { label: 'Dinner', time: '7:30 - 9:00 PM', items: ['Veg Dum Biryani with Raita', 'Jeera Rice & Rajma', 'Tandoori Roti', 'Gulab Jamun'], icon: '🌙' },
      },
      updatedBy: ca._id,
    });
    console.log('   2 hostels, 2 occupied rooms, 4 beds, outpasses, applications, visitors, and dynamic mess menu');
  } catch (e) {
    console.log('   (hostel seed skipped: ' + e.message + ')');
  }

  // 15. Transport Routes & Digital Passes
  console.log('15. Creating transport fleet & digital transit passes...');
  try {
    const route1 = await TransportRoute.create({
      collegeId: college._id,
      routeName: 'Route 101 - Koramangala to Campus',
      routeCode: 'R101',
      busNumber: 'KA-01-A-1001',
      driverName: 'Suresh Patil',
      driverPhone: '+91-9876543280',
      capacity: 40,
      enrolledStudents: [students[0]._id, students[1]._id],
      stops: [
        { stopName: 'Koramangala Water Tank', sequence: 1, pickupTime: '07:30 AM', dropTime: '05:30 PM' },
        { stopName: 'HSR Layout 5th Sector', sequence: 2, pickupTime: '07:50 AM', dropTime: '05:10 PM' },
        { stopName: 'Campus Main Gate', sequence: 3, pickupTime: '08:30 AM', dropTime: '04:30 PM' },
      ],
      passes: [
        { studentId: students[0]._id, passNumber: 'PASS-R101-0001', stopName: 'Koramangala Water Tank', feePaid: true, status: 'active', issueDate: new Date(), expiryDate: new Date(Date.now() + 180 * 86400000), qrCode: 'PASS:R101:0001' },
      ],
      status: 'active',
    });
    console.log('   1 transport route with digital bus pass issued');
  } catch (e) {
    console.log('   (transport seed skipped: ' + e.message + ')');
  }

  // 16. Encrypted College Razorpay Payment Gateway Config
  console.log('16. Configuring encrypted college-level Razorpay gateway...');
  try {
    await PaymentConfig.findOneAndUpdate(
      { collegeId: college._id },
      {
        collegeId: college._id,
        keyId: 'rzp_test_techuniv01',
        keySecret: 'sec_live_sampleCollegeTopSecretKey9988',
        webhookSecret: 'whsec_sampleCollegeWebhookSecret1234',
        mode: 'test',
        status: 'active',
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    console.log('   Encrypted college Razorpay credentials saved to PaymentConfig');
  } catch (e) {
    console.log('   (payment config seed skipped: ' + e.message + ')');
  }

  // 17. Harmonizing Cross-Platform Collections for Mobile App Parity
  console.log('17. Harmonizing cross-platform collections for Mobile App parity...');
  try {
    const db = mongoose.connection.db;

    // 17a. programs collection (Mobile equivalent of Course)
    const progCol = db.collection('programs');
    for (const c of courses) {
      await progCol.updateOne(
        { collegeId: college._id, code: c.code },
        {
          $set: {
            _id: c._id,
            collegeId: college._id,
            name: c.name,
            code: c.code,
            department: c.department,
            duration: c.duration,
            totalSemesters: c.totalSemesters,
            isActive: true,
            updatedAt: new Date().toISOString(),
          }
        },
        { upsert: true }
      );
    }

    // 17b. courses collection (Mobile equivalent of Subject)
    const cCol = db.collection('courses');
    for (const s of subjects) {
      await cCol.updateOne(
        { collegeId: college._id, code: s.code },
        {
          $set: {
            _id: s._id,
            collegeId: college._id,
            programId: s.courseId,
            name: s.name,
            code: s.code,
            semester: String(s.semester),
            credits: s.credits,
            facultyId: s.facultyId,
            type: s.type,
            isActive: true,
            updatedAt: new Date().toISOString(),
          }
        },
        { upsert: true }
      );
    }

    // 17c. classrooms collection
    const classCol = db.collection('classrooms');
    await classCol.deleteMany({ collegeId: college._id });
    const cls = await classCol.insertMany([
      { collegeId: college._id, name: 'LH-101', building: 'Academic Block A', floor: 1, capacity: 60, type: 'lecture_hall', facilities: ['Projector', 'AC', 'WiFi'] },
      { collegeId: college._id, name: 'LH-102', building: 'Academic Block A', floor: 1, capacity: 60, type: 'lecture_hall', facilities: ['Projector', 'AC', 'WiFi'] },
      { collegeId: college._id, name: 'CS-Lab-1', building: 'IT Block', floor: 2, capacity: 40, type: 'computer_lab', facilities: ['Computers', 'LAN', 'AC'] },
      { collegeId: college._id, name: 'EC-Lab-1', building: 'Science Block', floor: 1, capacity: 35, type: 'lab', facilities: ['Oscilloscopes', 'Breadboards'] },
    ]);

    // 17d. course_enrollments
    const enrCol = db.collection('course_enrollments');
    await enrCol.deleteMany({ collegeId: college._id });
    const enrollments = [];
    for (const stu of students) {
      for (const sub of subjects) {
        if (sub.semester === stu.semester) {
          enrollments.push({
            collegeId: college._id,
            studentId: stu._id,
            courseId: sub._id,
            programId: sub.courseId,
            semester: String(sub.semester),
            academicYear: '2024-2025',
            status: 'enrolled',
            enrolledAt: new Date().toISOString(),
          });
        }
      }
    }
    if (enrollments.length > 0) await enrCol.insertMany(enrollments);

    // 17e. timetable_slots
    const ttCol = db.collection('timetable_slots');
    await ttCol.deleteMany({ collegeId: college._id });
    const slots = [];
    const classList = Object.values(cls.insertedIds);
    for (let d = 0; d < DAYS.length; d++) {
      for (let t = 0; t < 3; t++) {
        const sub = subjects[(d * 3 + t) % subjects.length];
        slots.push({
          collegeId: college._id,
          courseId: sub._id,
          programId: sub.courseId,
          facultyId: sub.facultyId,
          classroomId: classList[t % classList.length],
          dayOfWeek: DAYS[d],
          startTime: TIMES[t],
          endTime: TIMES[t + 1],
          room: 'LH-10' + (t + 1),
          updatedAt: new Date().toISOString(),
        });
      }
    }
    if (slots.length > 0) await ttCol.insertMany(slots);

    // 17f. hostel_allocations
    const haCol = db.collection('hostel_allocations');
    await haCol.deleteMany({ collegeId: college._id });
    const boysHostelDoc = await Hostel.findOne({ collegeId: college._id, type: 'boys' });
    const girlsHostelDoc = await Hostel.findOne({ collegeId: college._id, type: 'girls' });
    if (boysHostelDoc && girlsHostelDoc) {
      await haCol.insertMany([
        { collegeId: college._id, hostelId: boysHostelDoc._id, studentId: students[0]._id, room: 'A-101', bed: 'Bed-1', status: 'active', startDate: new Date().toISOString().slice(0, 10), updatedAt: new Date().toISOString() },
        { collegeId: college._id, hostelId: boysHostelDoc._id, studentId: students[2]._id, room: 'A-101', bed: 'Bed-2', status: 'active', startDate: new Date().toISOString().slice(0, 10), updatedAt: new Date().toISOString() },
        { collegeId: college._id, hostelId: girlsHostelDoc._id, studentId: students[1]._id, room: 'B-101', bed: 'Bed-1', status: 'active', startDate: new Date().toISOString().slice(0, 10), updatedAt: new Date().toISOString() },
        { collegeId: college._id, hostelId: girlsHostelDoc._id, studentId: students[3]._id, room: 'B-101', bed: 'Bed-2', status: 'active', startDate: new Date().toISOString().slice(0, 10), updatedAt: new Date().toISOString() },
      ]);
    }

    // 17g. Dynamic Mess Menus in both mobile collections
    const menuDoc = {
      collegeId: college._id,
      hostelId: boysHostelDoc ? boysHostelDoc._id : null,
      schedule: {
        breakfast: { label: 'Breakfast', time: '7:30 - 9:00 AM', items: ['Idli Sambar', 'Poha & Hot Tea', 'Bread Butter Jam', 'Boiled Eggs / Toast'], icon: '🌅' },
        lunch: { label: 'Lunch', time: '12:30 - 2:00 PM', items: ['Steamed Rice', 'Dal Tadka', 'Paneer Butter Masala', 'Warm Chapatis', 'Curd Rice & Pickle'], icon: '☀️' },
        snacks: { label: 'Snacks', time: '4:30 - 5:30 PM', items: ['Crispy Samosa & Mint Chutney', 'Filter Coffee / Masala Tea', 'Biscuits'], icon: '🍵' },
        dinner: { label: 'Dinner', time: '7:30 - 9:00 PM', items: ['Veg Dum Biryani with Raita', 'Jeera Rice & Rajma', 'Tandoori Roti', 'Gulab Jamun'], icon: '🌙' },
      },
      updatedAt: new Date().toISOString(),
    };
    await db.collection('mess_menu').updateOne({ collegeId: college._id }, { $set: menuDoc }, { upsert: true });
    await db.collection('mess_menus').updateOne({ collegeId: college._id }, { $set: menuDoc }, { upsert: true });

    // 17h. announcements (mirroring notices)
    const annCol = db.collection('announcements');
    await annCol.deleteMany({ collegeId: college._id });
    await annCol.insertMany([
      { collegeId: college._id, title: 'Holiday Notice - Diwali', body: 'College closed Oct 30 to Nov 3 for Diwali festivities.', audience: 'all', createdById: ca._id, createdAt: new Date().toISOString() },
      { collegeId: college._id, title: 'Mid-Term Exam Schedule', body: 'Mid-term exams commence next Monday. Check your course dashboard.', audience: 'student', createdById: ca._id, createdAt: new Date().toISOString() },
      { collegeId: college._id, title: 'Campus Placement Drive 2025', body: 'Top tech tier-1 companies visiting campus next week. Register with TPO.', audience: 'student', createdById: ca._id, createdAt: new Date().toISOString() },
    ]);

    // 17i. transport_routes
    const trCol = db.collection('transport_routes');
    await trCol.deleteMany({ collegeId: college._id });
    await trCol.insertOne({
      collegeId: college._id,
      routeName: 'Route 101 - Koramangala to Campus',
      routeCode: 'R101',
      busNumber: 'KA-01-A-1001',
      driverName: 'Suresh Patil',
      driverPhone: '+91-9876543280',
      capacity: 40,
      stops: [
        { stopName: 'Koramangala Water Tank', sequence: 1, pickupTime: '07:30 AM', dropTime: '05:30 PM' },
        { stopName: 'HSR Layout 5th Sector', sequence: 2, pickupTime: '07:50 AM', dropTime: '05:10 PM' },
        { stopName: 'Campus Main Gate', sequence: 3, pickupTime: '08:30 AM', dropTime: '04:30 PM' },
      ],
      status: 'active',
      updatedAt: new Date().toISOString(),
    });

    // 17j. grievances & admissions
    await db.collection('grievances').deleteMany({ collegeId: college._id });
    await db.collection('grievances').insertOne({
      collegeId: college._id,
      studentId: students[0]._id,
      category: 'hostel',
      subject: 'High-speed WiFi router installation in Block A',
      description: 'Corner rooms have low signal strength during evening hours.',
      status: 'in_progress',
      createdAt: new Date().toISOString(),
    });

    await db.collection('admissions').deleteMany({ collegeId: college._id });
    await db.collection('admissions').insertOne({
      collegeId: college._id,
      applicantName: 'Kunal Deshmukh',
      email: 'kunal@example.com',
      phone: '+91-9876543290',
      programApplied: 'B.Tech Computer Science',
      status: 'approved',
      submittedAt: new Date().toISOString(),
    });

    console.log('   Synchronized programs, courses, classrooms, timetable_slots, hostel_allocations, mess menus, announcements, and transit fleet');
  } catch (syncErr) {
    console.warn('   (Cross-platform mobile sync warning: ' + syncErr.message + ')');
  }

  college.totalStudents = students.length;
  college.totalFaculty = faculty.length;
  await college.save();

  console.log('\n=== Seeding Complete ===');
  console.log('   College: ' + college.name);
  console.log('   Users: ' + (await User.countDocuments()) + ' total');
  console.log('   Subjects: ' + subjects.length);
  console.log('   Questions: ' + seededQuestions + (seededQuiz ? ', Quizzes: 1 published' : ''));
  console.log('   Attendance: ' + attRecords.length);
  console.log('\nSample Login Credentials:');
  console.log('   Super Admin: ' + saEmail + ' / ' + saPass);
  console.log('   College Admin: admin@techuniversity.edu / Admin@123');
  console.log('   Faculty: rajesh@techuniversity.edu / Faculty@123');
  console.log('   Student: student1@techuniversity.edu / Student@123');
  console.log('   Parent: parent1@example.com / Parent@123\n');
  await mongoose.connection.close();
  process.exit(0);
}

function isLocalMongoUri(uri) {
  if (!uri) return false;
  return /^mongodb:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?\//i.test(String(uri).trim());
}

const cliArgs = new Set(process.argv.slice(2));
const allowProdSeed = cliArgs.has('--i-understand-production') && process.env.CONFIRM_DESTRUCTIVE_SEED === 'YES';
const shouldApply = cliArgs.has('--apply') || cliArgs.has('--drop');
const isDryRun = cliArgs.has('--dry-run') || !shouldApply;

if (process.env.NODE_ENV === 'production' && !allowProdSeed && !cliArgs.has('--dry-run')) {
  console.error('[Seeder BLOCKED] Refusing to run destructive seed in NODE_ENV=production without --i-understand-production and CONFIRM_DESTRUCTIVE_SEED=YES.');
  process.exit(1);
}

if (!isLocalMongoUri(process.env.MONGO_URI) && !allowProdSeed && !isDryRun) {
  console.error('[Seeder BLOCKED] Refusing to run destructive seed against a non-local MONGO_URI without --i-understand-production and CONFIRM_DESTRUCTIVE_SEED=YES.');
  process.exit(1);
}

if (isDryRun) {
  console.log('[Seeder DRY-RUN] Would connect to:', isLocalMongoUri(process.env.MONGO_URI) ? process.env.MONGO_URI : '<REMOTE_OR_REDACTED_URI>');
  console.log('[Seeder DRY-RUN] Mode is read-only. Re-run with --apply on a local test database to seed synthetic data.');
  process.exit(0);
}

seed().catch(function(err) { console.error('Seeder failed:', err.message); process.exit(1); });
