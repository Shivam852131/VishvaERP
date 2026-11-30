const dns = require('dns');
dns.setServers(['8.8.8.8', '8.8.4.4']);

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

require('dotenv').config({ path: require('path').resolve(__dirname, '..', '.env') });

async function verify() {
  const uri = process.env.MONGO_URI;
  console.log('Connecting to Atlas to verify synchronized collections...');
  await mongoose.connect(uri);

  const db = mongoose.connection.db;
  const collections = await db.listCollections().toArray();
  const colNames = collections.map(c => c.name).sort();
  console.log('\nAtlas Collections Present (' + colNames.length + '):');
  console.log(colNames.join(', '));

  // Count assertions
  const checks = [
    { col: 'colleges', min: 1 },
    { col: 'users', min: 20 },
    { col: 'courses', min: 2 },
    { col: 'programs', min: 2 },
    { col: 'classrooms', min: 2 },
    { col: 'timetable_slots', min: 5 },
    { col: 'hostels', min: 2 },
    { col: 'rooms', min: 2 },
    { col: 'beds', min: 4 },
    { col: 'hostel_allocations', min: 4 },
    { col: 'mess_menu', min: 1 },
    { col: 'messmenus', min: 1 },
    { col: 'announcements', min: 2 },
    { col: 'notices', min: 2 },
    { col: 'transport_routes', min: 1 },
    { col: 'transportroutes', min: 1 },
    { col: 'paymentconfigs', min: 1 },
    { col: 'grievances', min: 1 },
    { col: 'admissions', min: 1 },
  ];

  let passed = 0;
  for (const { col, min } of checks) {
    const count = await db.collection(col).countDocuments();
    const ok = count >= min;
    console.log(`[${ok ? 'PASS' : 'FAIL'}] Collection '${col}': ${count} documents (min expected: ${min})`);
    if (ok) passed++;
  }

  // Verify Auth & Passwords
  console.log('\nVerifying Multi-Platform Auth compatibility:');
  const admin = await db.collection('users').findOne({ email: 'admin@techuniversity.edu' });
  const student = await db.collection('users').findOne({ email: 'student1@techuniversity.edu' });
  const mobileStudent = await db.collection('users').findOne({ email: 'aarav@campus.edu' });

  const adminPassMatch = await bcrypt.compare('Admin@123', admin.password);
  const adminHashMatch = await bcrypt.compare('Admin@123', admin.passwordHash || admin.password);
  console.log(`[${adminPassMatch && adminHashMatch ? 'PASS' : 'FAIL'}] College Admin password & passwordHash verify for Web & Mobile`);

  const studentPassMatch = await bcrypt.compare('Student@123', student.password);
  const studentHashMatch = await bcrypt.compare('Student@123', student.passwordHash || student.password);
  console.log(`[${studentPassMatch && studentHashMatch ? 'PASS' : 'FAIL'}] Student password & passwordHash verify for Web & Mobile`);

  const mobPassMatch = await bcrypt.compare('Student@123', mobileStudent.password);
  console.log(`[${mobPassMatch ? 'PASS' : 'FAIL'}] Mobile Student (aarav@campus.edu) password verifies`);

  // Verify Mess Menu Parity
  console.log('\nVerifying Mess Menu Parity:');
  const webMenu = await db.collection('messmenus').findOne({});
  const mobMenu = await db.collection('mess_menu').findOne({});
  const menuMatch = webMenu && mobMenu && webMenu.schedule.breakfast.items.length === mobMenu.schedule.breakfast.items.length;
  console.log(`[${menuMatch ? 'PASS' : 'FAIL'}] Dynamic mess menu matches across Web ('messmenus') and Mobile ('mess_menu')`);

  // Verify Hostel Allocation Parity
  console.log('\nVerifying Hostel Allocation Parity:');
  const webRoom = await db.collection('rooms').findOne({ roomNumber: 'A-101' });
  const mobAlloc = await db.collection('hostel_allocations').find({ room: 'A-101' }).toArray();
  const hostelMatch = webRoom && mobAlloc.length === webRoom.occupants.length;
  console.log(`[${hostelMatch ? 'PASS' : 'FAIL'}] Hostel occupants in Room A-101 match Mobile allocations (${mobAlloc.length} occupants)`);

  await mongoose.connection.close();
  console.log(`\nVerification Summary: ${passed} of ${checks.length} collection checks passed.`);
  process.exit(passed === checks.length ? 0 : 1);
}

verify().catch(err => {
  console.error('Verification error:', err);
  process.exit(1);
});
