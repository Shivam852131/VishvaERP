const crypto = require('crypto');
const express = require('express');
const College = require('../models/College');
const User = require('../models/User');
const asyncHandler = require('../middleware/asyncHandler');
const { protect } = require('../middleware/auth');
const {
  authorize, requireCollegeAccess, collegeFilter, canonicalRole, toWebsiteRole, isSuperAdmin,
} = require('../middleware/rbac');
const { recordSecurityAudit } = require('../models/SecurityAuditLog');
const {
  oid, paginationParams, sendErr, sendList, serializeAndroidUser,
} = require('../utils/androidHelpers');

const router = express.Router();

const PRIVILEGED_ROLES = new Set(['college_admin', 'super_admin']);
const ALLOWED_ROLES = new Set(['student', 'parent', 'faculty', 'accountant', 'librarian', 'warden', 'transport', 'college_admin', 'super_admin']);

function resolvePassword(supplied) {
  const value = String(supplied || '').trim();
  if (value) return { password: value, temporary: false };
  return { password: crypto.randomBytes(12).toString('base64url'), temporary: true };
}

function parseCsvLines(csvText) {
  return String(csvText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

async function resolveTargetCollegeId(req) {
  if (isSuperAdmin(req.user)) {
    const requestedId = oid(req.body?.collegeId || req.body?.college_id);
    if (requestedId) return requestedId;
    const requestedName = String(req.body?.college || '').trim();
    if (requestedName) {
      const byCode = await College.findOne({ code: requestedName.toUpperCase() }).select('_id').lean();
      if (byCode) return byCode._id;
      const byName = await College.findOne({ name: requestedName }).select('_id').lean();
      if (byName) return byName._id;
    }
    return oid(req.collegeId || req.user.collegeId);
  }
  return oid(req.collegeId || req.user.collegeId);
}

router.use(protect, authorize('college_admin', 'super_admin'), requireCollegeAccess);

router.get('/', asyncHandler(async (req, res) => {
  const { skip, limit } = paginationParams(req.query, { defaultSize: 100, maxSize: 500 });
  const filter = { ...collegeFilter(req) };
  if (req.query.role) {
    const canon = canonicalRole(req.query.role);
    const web = toWebsiteRole(canon);
    filter.role = { $in: Array.from(new Set([req.query.role, canon, web])) };
  }
  if (isSuperAdmin(req.user) && (req.query.college_id || req.query.collegeId)) {
    const cid = oid(req.query.college_id || req.query.collegeId);
    if (!cid) return sendErr(res, req, 'Invalid college id.', 400);
    filter.$or = [{ collegeId: cid }, { collegeId: String(cid) }];
  }

  const [users, total] = await Promise.all([
    User.find(filter).populate('collegeId', 'name code').skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  const serialized = users.map((u) => serializeAndroidUser(u));
  return sendList(res, req, serialized, total, 'users');
}));

router.get('/emails', asyncHandler(async (req, res) => {
  const filter = { ...collegeFilter(req), email: { $exists: true } };
  if (req.query.role) {
    const canon = canonicalRole(req.query.role);
    filter.role = { $in: [canon, toWebsiteRole(canon), req.query.role] };
  }
  const { skip, limit } = paginationParams(req.query, { defaultSize: 500, maxSize: 500 });
  const [users, total] = await Promise.all([
    User.find(filter).select('email name role').skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  const items = users.map((u) => ({
    email: u.email,
    name: u.name,
    role: req.clientDialect === 'android' ? canonicalRole(u.role) : u.role,
  }));
  return sendList(res, req, items, total, 'emails');
}));

router.post('/', asyncHandler(async (req, res) => {
  if (!req.body?.name || !req.body?.email) {
    return sendErr(res, req, 'Name and email are required.', 400);
  }
  const canonRole = canonicalRole(req.body.role || 'student');
  if (!ALLOWED_ROLES.has(canonRole)) return sendErr(res, req, 'Invalid role.', 400);
  if (PRIVILEGED_ROLES.has(canonRole) && !isSuperAdmin(req.user)) {
    return sendErr(res, req, 'Only a super admin can create admin accounts.', 403);
  }

  const email = String(req.body.email).trim().toLowerCase();
  const existing = await User.findOne({ email }).select('_id').lean();
  if (existing) return sendErr(res, req, 'Email already exists.', 400);

  const assignedCollegeId = await resolveTargetCollegeId(req);
  if (!assignedCollegeId) {
    return sendErr(res, req, 'A college must be selected for the new account.', 400);
  }

  const adminPassword = resolvePassword(req.body.password);
  const storedRole = toWebsiteRole(canonRole);

  const doc = await User.create({
    name: String(req.body.name).trim(),
    email,
    password: adminPassword.password,
    mustChangePassword: adminPassword.temporary,
    role: storedRole,
    phone: req.body.phone || null,
    department: req.body.department || null,
    collegeId: assignedCollegeId,
    studentCode: req.body.student_id || req.body.rollNo || null,
    rollNo: req.body.student_id || req.body.rollNo || undefined,
    year: req.body.year || null,
    semester: req.body.semester || undefined,
    cgpa: null,
    status: 'active',
    isActive: true,
    parentId: null,
    tokenVersion: 0,
  });

  let parentCredentials = null;
  if (canonRole === 'student' && req.body.parent_email) {
    const parentEmail = String(req.body.parent_email).trim().toLowerCase();
    const existingParent = await User.findOne({ email: parentEmail });
    if (existingParent && canonicalRole(existingParent.role) === 'parent' && String(existingParent.collegeId) === String(assignedCollegeId)) {
      await User.findByIdAndUpdate(existingParent._id, { $addToSet: { children: doc._id } });
      await User.findByIdAndUpdate(doc._id, { parentId: existingParent._id });
    } else if (!existingParent) {
      const parentPassword = resolvePassword(req.body.parent_password);
      const parentDoc = await User.create({
        name: req.body.parent_name || `${doc.name} Parent`,
        email: parentEmail,
        password: parentPassword.password,
        mustChangePassword: parentPassword.temporary,
        role: 'parent',
        phone: req.body.parent_phone || null,
        collegeId: assignedCollegeId,
        status: 'active',
        isActive: true,
        children: [doc._id],
        tokenVersion: 0,
      });
      await User.findByIdAndUpdate(doc._id, { parentId: parentDoc._id });
      parentCredentials = {
        email: parentDoc.email,
        ...(parentPassword.temporary && { temporaryPassword: parentPassword.password }),
      };
    }
  }

  await doc.populate('collegeId', 'name code');
  await recordSecurityAudit(req, {
    action: 'user.create',
    targetType: 'user',
    targetId: doc._id,
    collegeId: doc.collegeId?._id || doc.collegeId,
    details: {
      email: doc.email,
      role: canonRole,
      temporary_password: adminPassword.temporary,
      parent_account_created: Boolean(parentCredentials),
    },
  });

  const payload = {
    ...serializeAndroidUser(doc),
    ...(adminPassword.temporary && { temporaryPassword: adminPassword.password }),
    ...(parentCredentials && { parent: parentCredentials }),
  };
  if (req.clientDialect === 'android') return res.json(payload);
  return res.status(201).json({ success: true, user: payload, ...payload });
}));

router.put('/:id', asyncHandler(async (req, res) => {
  const userId = oid(req.params.id);
  if (!userId) return sendErr(res, req, 'User not found.', 404);
  const user = await User.findById(userId);
  if (!user) return sendErr(res, req, 'User not found.', 404);

  if (!isSuperAdmin(req.user)) {
    const userCollegeId = user.collegeId ? String(user.collegeId) : null;
    if (!userCollegeId || userCollegeId !== String(req.collegeId || req.user.collegeId || '')) {
      return sendErr(res, req, 'You can only edit users in your own college.', 403);
    }
  }

  const update = {};
  if (req.body.name) update.name = String(req.body.name).trim();
  if (req.body.email) update.email = String(req.body.email).trim().toLowerCase();
  if (req.body.role) {
    const canon = canonicalRole(req.body.role);
    if (!ALLOWED_ROLES.has(canon)) return sendErr(res, req, 'Invalid role.', 400);
    update.role = toWebsiteRole(canon);
  }
  if (req.body.phone !== undefined) update.phone = req.body.phone || null;
  if (req.body.status) {
    update.status = req.body.status;
    update.isActive = req.body.status !== 'suspended' && req.body.status !== 'inactive';
  }
  if (req.body.department !== undefined) update.department = req.body.department || null;
  if (req.body.student_id !== undefined) update.studentCode = req.body.student_id || null;
  if (req.body.year !== undefined) update.year = req.body.year;
  if (req.body.cgpa !== undefined) update.cgpa = req.body.cgpa;

  if (update.role && PRIVILEGED_ROLES.has(canonicalRole(update.role)) && !isSuperAdmin(req.user)) {
    return sendErr(res, req, 'Only a super admin can modify admin accounts.', 403);
  }
  if (PRIVILEGED_ROLES.has(canonicalRole(user.role)) && !isSuperAdmin(req.user)) {
    return sendErr(res, req, 'Only a super admin can modify admin accounts.', 403);
  }

  let emailChanged = false;
  if (update.email && update.email !== String(user.email || '').toLowerCase()) {
    const clash = await User.findOne({ email: update.email, _id: { $ne: user._id } }).select('_id').lean();
    if (clash) return sendErr(res, req, 'Email already exists.', 409);
    emailChanged = true;
    update.mustChangePassword = true;
  }

  const roleChanged = Boolean(update.role) && canonicalRole(update.role) !== canonicalRole(user.role);
  const mongoUpdate = (roleChanged || emailChanged)
    ? { $set: update, $inc: { tokenVersion: 1 } }
    : { $set: update };

  const updated = await User.findByIdAndUpdate(user._id, mongoUpdate, { new: true }).populate('collegeId', 'name code');

  const changes = {};
  for (const key of ['name', 'email', 'role', 'status', 'phone', 'department', 'studentCode', 'year', 'cgpa']) {
    if (key in update && String(user[key] ?? '') !== String(update[key] ?? '')) {
      changes[key] = { from: user[key] ?? null, to: update[key] };
    }
  }

  await recordSecurityAudit(req, {
    action: 'user.update',
    targetType: 'user',
    targetId: user._id,
    collegeId: user.collegeId,
    details: { email: user.email, changes },
  });

  const payload = serializeAndroidUser(updated);
  if (req.clientDialect === 'android') return res.json(payload);
  return res.json({ success: true, user: payload });
}));

router.post('/:id/toggle-status', asyncHandler(async (req, res) => {
  const userId = oid(req.params.id);
  if (!userId) return sendErr(res, req, 'User not found.', 404);
  const user = await User.findById(userId);
  if (!user) return sendErr(res, req, 'User not found.', 404);

  if (!isSuperAdmin(req.user)) {
    const userCollegeId = user.collegeId ? String(user.collegeId) : null;
    if (!userCollegeId || userCollegeId !== String(req.collegeId || req.user.collegeId || '')) {
      return sendErr(res, req, 'You can only modify users in your own college.', 403);
    }
  }
  if (PRIVILEGED_ROLES.has(canonicalRole(user.role)) && !isSuperAdmin(req.user)) {
    return sendErr(res, req, 'Only a super admin can modify admin accounts.', 403);
  }

  const currentlySuspended = user.status === 'suspended' || user.isActive === false;
  const newStatus = currentlySuspended ? 'active' : 'suspended';
  const nextActive = newStatus === 'active';
  await User.findByIdAndUpdate(user._id, { $set: { status: newStatus, isActive: nextActive } });

  await recordSecurityAudit(req, {
    action: 'user.toggle_status',
    targetType: 'user',
    targetId: user._id,
    collegeId: user.collegeId,
    details: { email: user.email, role: canonicalRole(user.role), from: user.status || 'active', to: newStatus },
  });

  res.json({ success: true, ok: true, status: newStatus });
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const userId = oid(req.params.id);
  if (!userId) return sendErr(res, req, 'User not found.', 404);
  const user = await User.findById(userId);
  if (!user) return sendErr(res, req, 'User not found.', 404);

  if (!isSuperAdmin(req.user)) {
    const userCollegeId = user.collegeId ? String(user.collegeId) : null;
    if (!userCollegeId || userCollegeId !== String(req.collegeId || req.user.collegeId || '')) {
      return sendErr(res, req, 'You can only delete users in your own college.', 403);
    }
  }
  if (PRIVILEGED_ROLES.has(canonicalRole(user.role)) && !isSuperAdmin(req.user)) {
    return sendErr(res, req, 'Only a super admin can delete admin accounts.', 403);
  }

  await User.findByIdAndDelete(user._id);
  await recordSecurityAudit(req, {
    action: 'user.delete',
    targetType: 'user',
    targetId: user._id,
    collegeId: user.collegeId,
    details: { email: user.email, role: canonicalRole(user.role), name: user.name },
  });

  if (req.clientDialect === 'android') return res.json({ ok: true });
  return res.json({ success: true, ok: true });
}));

router.post('/bulk-import', asyncHandler(async (req, res) => {
  const csvText = String(req.body?.csv_text || '');
  const MAX_CSV_BYTES = 2 * 1024 * 1024;
  const MAX_ROWS = 2000;
  if (Buffer.byteLength(csvText, 'utf8') > MAX_CSV_BYTES) {
    return sendErr(res, req, 'CSV is too large. Upload at most 2 MB.', 413);
  }
  const rows = parseCsvLines(csvText);
  if (rows.length < 2) return sendErr(res, req, 'CSV must contain a header and at least one row.', 400);
  if (rows.length - 1 > MAX_ROWS) {
    return sendErr(res, req, `Too many rows. Import at most ${MAX_ROWS} accounts at a time.`, 413);
  }

  const assignedCollegeId = await resolveTargetCollegeId(req);
  if (!assignedCollegeId) {
    return sendErr(res, req, 'A college must be selected for the imported accounts.', 400);
  }

  const headers = rows[0].split(',').map((h) => h.trim());
  const existingEmails = new Set(
    (await User.find({}).select('email').lean()).map((u) => String(u.email || '').toLowerCase())
  );

  let created = 0;
  let parentsCreated = 0;
  const skipped = [];
  const temporaryPasswords = [];

  for (let i = 0; i < rows.length - 1; i += 1) {
    const values = rows[i + 1].split(',').map((v) => v.trim());
    const row = headers.reduce((acc, h, idx) => ({ ...acc, [h]: values[idx] || '' }), {});
    const email = String(row.email || '').toLowerCase();
    const canonRole = canonicalRole(row.role);

    if (!row.name || !email || !row.role) {
      skipped.push({ line: i + 2, email: email || 'unknown', reason: 'Missing required columns' });
      continue;
    }
    if (existingEmails.has(email)) {
      skipped.push({ line: i + 2, email, reason: 'Email already exists' });
      continue;
    }
    if (!ALLOWED_ROLES.has(canonRole)) {
      skipped.push({ line: i + 2, email, reason: 'Invalid role' });
      continue;
    }
    if (PRIVILEGED_ROLES.has(canonRole) && !isSuperAdmin(req.user)) {
      skipped.push({ line: i + 2, email, reason: 'Only a super admin can bulk-create admin accounts' });
      continue;
    }

    const rowPassword = resolvePassword(row.password);
    const doc = await User.create({
      name: row.name,
      email,
      password: rowPassword.password,
      mustChangePassword: rowPassword.temporary,
      role: toWebsiteRole(canonRole),
      phone: row.phone || null,
      department: row.department || null,
      studentCode: row.student_id || null,
      year: row.year ? Number(row.year) : null,
      collegeId: assignedCollegeId,
      status: 'active',
      isActive: true,
      tokenVersion: 0,
    });
    existingEmails.add(email);
    created += 1;
    if (rowPassword.temporary) temporaryPasswords.push({ email, password: rowPassword.password });

    if (row.parent_email) {
      const parentEmail = row.parent_email.toLowerCase();
      if (!existingEmails.has(parentEmail)) {
        const parentPassword = resolvePassword(row.parent_password);
        const parentDoc = await User.create({
          name: row.parent_name || `${row.name} Parent`,
          email: parentEmail,
          password: parentPassword.password,
          mustChangePassword: parentPassword.temporary,
          role: 'parent',
          phone: row.parent_phone || null,
          collegeId: assignedCollegeId,
          status: 'active',
          isActive: true,
          children: [doc._id],
          tokenVersion: 0,
        });
        await User.findByIdAndUpdate(doc._id, { parentId: parentDoc._id });
        existingEmails.add(parentEmail);
        parentsCreated += 1;
        if (parentPassword.temporary) temporaryPasswords.push({ email: parentEmail, password: parentPassword.password });
      }
    }
  }

  await recordSecurityAudit(req, {
    action: 'user.bulk_import',
    targetType: 'user',
    collegeId: assignedCollegeId,
    details: { created, parents_created: parentsCreated, skipped: skipped.length },
  });

  return res.json({
    success: true,
    created,
    parents_created: parentsCreated,
    skipped,
    temporary_passwords: temporaryPasswords,
  });
}));

module.exports = router;
