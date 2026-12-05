const assert = require('assert');
const { authorize, sameCollege, canonicalRole } = require('../backend/middleware/rbac');
const { encrypt, decrypt, isEncrypted } = require('../backend/utils/encryption');

console.log('===============================================================');
console.log(' VISHVA ERP — PHASE 2 IMPLEMENTATION VERIFICATION SUITE');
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

// ── 1. SEC-01: Strict Tenant Boundary in sameCollege Middleware ───────────────
console.log('[1/4] Testing SEC-01: sameCollege Middleware Hardening...');

test('sameCollege passes superadmin without requiring collegeId', () => {
  const req = { user: { role: 'superadmin' } };
  let nextCalled = false;
  sameCollege(req, {}, () => { nextCalled = true; });
  assert.strictEqual(nextCalled, true);
});

test('sameCollege recognizes canonical role alias super_admin', () => {
  const req = { user: { role: 'super_admin' } };
  let nextCalled = false;
  sameCollege(req, {}, () => { nextCalled = true; });
  assert.strictEqual(nextCalled, true);
});

test('sameCollege rejects non-superadmin account with no collegeId (403)', () => {
  const req = { user: { role: 'collegeAdmin', collegeId: null } };
  let status = null;
  let jsonResponse = null;
  const res = {
    status: (s) => { status = s; return res; },
    json: (j) => { jsonResponse = j; },
  };
  sameCollege(req, res, () => {});
  assert.strictEqual(status, 403);
  assert.strictEqual(jsonResponse.success, false);
});

test('sameCollege rejects mismatched collegeId in params/query/body', () => {
  const req = {
    user: { role: 'student', collegeId: 'college_111' },
    params: { collegeId: 'college_222' },
  };
  let status = null;
  const res = {
    status: (s) => { status = s; return res; },
    json: () => {},
  };
  sameCollege(req, res, () => {});
  assert.strictEqual(status, 403);
});

test('sameCollege stamps req.collegeId when college matches', () => {
  const req = {
    user: { role: 'student', collegeId: 'college_111' },
    params: {},
  };
  let nextCalled = false;
  sameCollege(req, {}, () => { nextCalled = true; });
  assert.strictEqual(nextCalled, true);
  assert.strictEqual(req.collegeId, 'college_111');
});

const path = require('path');

// ── 2. PRIV-01: Roommate Contact Privacy ─────────────────────────────────────
console.log('\n[2/4] Testing PRIV-01: Roommate Contact Privacy...');

test('Roommate projection allow-list does NOT include email or phone', () => {
  const logisticsPath = path.join(__dirname, '../backend/controllers/logisticsController.js');
  const logisticsSource = require('fs').readFileSync(logisticsPath, 'utf8');
  // Check that getMyHostel occupants populate does not select email or phone
  const match = logisticsSource.match(/getMyHostel[\s\S]*?populate\('occupants',\s*'([^']+)'\)/);
  assert(match, 'getMyHostel occupants populate not found');
  const fields = match[1].split(' ');
  assert(!fields.includes('email'), 'Privacy violation: email found in roommate projection');
  assert(!fields.includes('phone'), 'Privacy violation: phone found in roommate projection');
  assert(fields.includes('name'), 'Expected name in roommate projection');
  assert(fields.includes('rollNo'), 'Expected rollNo in roommate projection');
});

// ── 3. PAY-01: Encrypted Multi-College Payment Config ────────────────────────
console.log('\n[3/4] Testing PAY-01: Payment Gateway Encryption & Separation...');

test('AES-256-GCM encryption properly encrypts and decrypts Razorpay key secret', () => {
  const rawSecret = 'rzp_sec_live_topsecret998877';
  process.env.MASTER_ENCRYPTION_KEY = process.env.MASTER_ENCRYPTION_KEY || 'test-master-encryption-key-0123456789abcdef0123456789abcdef';
  const encrypted = encrypt(rawSecret);
  assert(isEncrypted(encrypted), 'Result must match AES-256-GCM encrypted format');
  assert.notStrictEqual(encrypted, rawSecret);
  const decrypted = decrypt(encrypted);
  assert.strictEqual(decrypted, rawSecret);
});

test('razorpayService exports multi-college helper functions', () => {
  const rzpService = require('../backend/services/razorpayService');
  assert(typeof rzpService.getCollegeRazorpay === 'function', 'getCollegeRazorpay must be exported');
  assert(typeof rzpService.getCollegeRazorpayKeyId === 'function', 'getCollegeRazorpayKeyId must be exported');
  assert(typeof rzpService.verifyCollegeRazorpaySignature === 'function', 'verifyCollegeRazorpaySignature must be exported');
  assert(typeof rzpService.verifyCollegeWebhookSignature === 'function', 'verifyCollegeWebhookSignature must be exported');
});

// ── 4. CONC-01 & FUNC-01: Concurrency and Student Assignment Verification ─────
console.log('\n[4/4] Testing CONC-01 & FUNC-01: Concurrency and Allocation Logic...');

test('Web logisticsController uses atomic conditional findOneAndUpdate for room allocation', () => {
  const logisticsPath = path.join(__dirname, '../backend/controllers/logisticsController.js');
  const logisticsSource = require('fs').readFileSync(logisticsPath, 'utf8');
  assert(logisticsSource.includes('findOneAndUpdate'), 'Must use findOneAndUpdate for atomic allocation');
  assert(logisticsSource.includes('$expr'), 'Must use $expr for atomic capacity comparison');
  assert(logisticsSource.includes('$addToSet'), 'Must use $addToSet to prevent duplicate occupant entries');
});

test('Mobile campus.js allocates to studentId parameter and includes atomic occupancy update', () => {
  const fs = require('fs');
  const centralHostel = fs.readFileSync(path.join(__dirname, '../backend/routes/hostel.js'), 'utf8');
  const centralAndroidCampus = fs.readFileSync(path.join(__dirname, '../backend/routes/campusOpsAndroid.js'), 'utf8');
  assert(centralHostel.includes("'/mess-menu'"), 'Central hostel routes must support /mess-menu');
  assert(centralAndroidCampus.includes("'/:id/deallocate'"), 'Central Android hostel routes must support /:id/deallocate');

  const campusPath = path.resolve(__dirname, '../../vishva erp app/backend/src/routes/campus.js');
  if (fs.existsSync(campusPath)) {
    const campusSource = fs.readFileSync(campusPath, 'utf8');
    assert(campusSource.includes('targetStudentId'), 'Must resolve targetStudentId from body');
    assert(campusSource.includes('$expr'), 'Must check capacity atomically via $expr');
    assert(campusSource.includes('/hostels/:id/deallocate'), 'Must support /hostels/:id/deallocate route');
    assert(campusSource.includes('/hostel/mess-menu'), 'Must support dynamic /hostel/mess-menu endpoint');
  }
});

test('Web logisticsController and Hostel model export dynamic MessMenu capabilities', () => {
  const { MessMenu } = require('../backend/models/Hostel');
  assert(typeof MessMenu === 'function', 'MessMenu model must be exported');
  const logistics = require('../backend/controllers/logisticsController');
  assert(typeof logistics.getMessMenu === 'function', 'getMessMenu must be exported');
  assert(typeof logistics.updateMessMenu === 'function', 'updateMessMenu must be exported');
});

console.log('\n===============================================================');
console.log(` SUMMARY: ${passed} of ${passed + failed} Phase 2 tests passed (${Math.round((passed / (passed + failed)) * 100)}%)`);
console.log('===============================================================');

if (failed > 0) process.exit(1);
