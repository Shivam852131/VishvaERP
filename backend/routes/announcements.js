const express = require('express');
const asyncHandler = require('../middleware/asyncHandler');
const { protect } = require('../middleware/auth');
const { authorize, requireCollegeAccess, collegeFilter, isSuperAdmin } = require('../middleware/rbac');
const { Announcement } = require('../models/Announcement');
const { Notification } = require('../models/Communication');
const User = require('../models/User');
const { oid, paginationParams, sendErr, sendList } = require('../utils/androidHelpers');

const router = express.Router();
router.use(protect, requireCollegeAccess);

router.get('/', asyncHandler(async (req, res) => {
  const filter = { ...collegeFilter(req) };
  const { skip, limit } = paginationParams(req.query, { defaultSize: 50, maxSize: 200 });
  const [items, total] = await Promise.all([
    Announcement.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Announcement.countDocuments(filter),
  ]);
  const serialized = items.map((a) => ({
    ...a,
    id: String(a._id),
    created_at: a.createdAt,
  }));
  return sendList(res, req, serialized, total, 'announcements');
}));

router.post('/', authorize('college_admin', 'super_admin'), asyncHandler(async (req, res) => {
  const { title, body, audience = 'all' } = req.body || {};
  if (!title || !body) return sendErr(res, req, 'Title and body are required.', 400);

  const targetCollegeId = isSuperAdmin(req.user)
    ? (oid(req.body?.collegeId) || oid(req.collegeId || req.user.collegeId))
    : oid(req.collegeId || req.user.collegeId);
  if (!targetCollegeId) return sendErr(res, req, 'College context required.', 400);

  const announcement = await Announcement.create({
    collegeId: targetCollegeId,
    title: String(title).trim(),
    body: String(body).trim(),
    audience,
    createdById: req.user._id,
  });

  const userFilter = { collegeId: targetCollegeId, isActive: true };
  if (audience !== 'all') {
    const audienceRoles = {
      students: ['student'],
      student: ['student'],
      faculty: ['faculty'],
      parents: ['parent'],
      parent: ['parent'],
      admins: ['collegeAdmin', 'college_admin', 'admin'],
    }[String(audience).toLowerCase()];
    if (audienceRoles) userFilter.role = { $in: audienceRoles };
  }

  const recipients = await User.find(userFilter).select('_id').limit(2000).lean();
  if (recipients.length) {
    await Notification.insertMany(recipients.map((u) => ({
      userId: u._id,
      collegeId: targetCollegeId,
      title: announcement.title,
      body: announcement.body,
      type: 'info',
    }))).catch(() => {});
  }

  if (req.io) {
    req.io.to(`college:${String(targetCollegeId)}`).emit('announcement:new', {
      id: String(announcement._id),
      title: announcement.title,
      body: announcement.body,
      audience: announcement.audience,
    });
  }

  const out = { ...announcement.toObject(), id: String(announcement._id) };
  if (req.clientDialect === 'android') return res.status(201).json(out);
  return res.status(201).json({ success: true, announcement: out });
}));

module.exports = router;
