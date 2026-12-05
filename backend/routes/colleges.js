const express = require('express');
const College = require('../models/College');
const asyncHandler = require('../middleware/asyncHandler');
const { protect } = require('../middleware/auth');
const { authorize } = require('../middleware/rbac');
const { recordSecurityAudit } = require('../models/SecurityAuditLog');
const { oid, paginationParams, sendErr, sendList } = require('../utils/androidHelpers');

const router = express.Router();

function serializeCollege(college) {
  return {
    id: String(college._id),
    _id: college._id,
    name: college.name,
    code: college.code,
    address: college.address || '',
    phone: college.phone || '',
    email: college.email || '',
    logo: college.logo || '',
    plan: college.plan || 'basic',
    isActive: college.isActive !== false,
    created_at: college.createdAt,
  };
}

router.get('/', asyncHandler(async (req, res) => {
  const { skip, limit } = paginationParams(req.query, { defaultSize: 500, maxSize: 500 });
  const [colleges, total] = await Promise.all([
    College.find({}).sort({ name: 1 }).skip(skip).limit(limit).lean(),
    College.countDocuments({}),
  ]);
  return sendList(res, req, colleges.map(serializeCollege), total, 'colleges');
}));

router.post('/', protect, authorize('super_admin'), asyncHandler(async (req, res) => {
  const { name, code, address = '', phone = '', email = '', logo = '' } = req.body || {};
  if (!name || !code) {
    return sendErr(res, req, 'College name and code are required.', 400);
  }
  const college = await College.create({
    name: String(name).trim(),
    code: String(code).trim().toUpperCase(),
    address,
    phone,
    email,
    logo,
  });

  await recordSecurityAudit(req, {
    action: 'college.create',
    targetType: 'college',
    targetId: college._id,
    collegeId: college._id,
    details: { name: college.name, code: college.code },
  });

  const payload = serializeCollege(college);
  if (req.clientDialect === 'android') return res.json(payload);
  return res.status(201).json({ success: true, college: payload });
}));

router.put('/:id', protect, authorize('super_admin'), asyncHandler(async (req, res) => {
  const collegeOid = oid(req.params.id);
  if (!collegeOid) return sendErr(res, req, 'College not found.', 404);
  const college = await College.findById(collegeOid);
  if (!college) return sendErr(res, req, 'College not found.', 404);

  const update = {};
  for (const field of ['name', 'code', 'address', 'phone', 'email', 'logo']) {
    if (req.body[field] !== undefined) {
      update[field] = field === 'code' ? String(req.body[field]).trim().toUpperCase() : req.body[field];
    }
  }

  const changes = {};
  for (const field of ['name', 'code', 'address', 'phone', 'email', 'logo']) {
    if (field in update && String(college[field] ?? '') !== String(update[field] ?? '')) {
      changes[field] = { from: college[field] ?? null, to: update[field] };
      college[field] = update[field];
    }
  }
  await college.save();

  await recordSecurityAudit(req, {
    action: 'college.update',
    targetType: 'college',
    targetId: college._id,
    collegeId: college._id,
    details: { changes },
  });

  const payload = serializeCollege(college);
  if (req.clientDialect === 'android') return res.json(payload);
  return res.json({ success: true, college: payload });
}));

router.delete('/:id', protect, authorize('super_admin'), asyncHandler(async (req, res) => {
  const collegeOid = oid(req.params.id);
  if (!collegeOid) return sendErr(res, req, 'College not found.', 404);
  const college = await College.findByIdAndDelete(collegeOid);
  if (!college) return sendErr(res, req, 'College not found.', 404);

  await recordSecurityAudit(req, {
    action: 'college.delete',
    targetType: 'college',
    targetId: college._id,
    collegeId: college._id,
    details: { name: college.name, code: college.code },
  });

  if (req.clientDialect === 'android') return res.json({ ok: true });
  return res.json({ success: true, ok: true, message: 'College deleted' });
}));

module.exports = router;
