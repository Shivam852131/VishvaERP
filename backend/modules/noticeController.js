const asyncHandler = require('../middleware/asyncHandler');
const Notice = require('../models/Notice');
const { emitDataChange } = require('../utils/realtime');
const { logAudit } = require('../services/auditService');
const { regexFilter } = require('../utils/parseHelpers');
const { isCollegeAdmin, toWebsiteRole } = require('../middleware/rbac');

const typeMap = {
  academic: 'exam',
  exam: 'exam',
  urgent: 'urgent',
  event: 'event',
  holiday: 'holiday',
  general: 'general',
};

const targetRoleMap = {
  all: ['all'],
  'students only': ['student'],
  'faculty only': ['faculty'],
  'parents only': ['parent'],
  'college admins only': ['collegeAdmin'],
};

/**
 * Roles a notice may be addressed to.
 *
 * The list is server-controlled: a college administrator must not be able to
 * target the platform `superadmin` room (or any other unknown role) with a
 * campus notice.
 */
const NOTICE_TARGET_ROLES = new Set(['all', 'student', 'faculty', 'parent', 'collegeAdmin']);

const normalizeTargetRoles = (value) => {
  if (!value) return ['all'];
  if (Array.isArray(value)) {
    const filtered = value.map((role) => String(role).trim().toLowerCase()).filter((role) => NOTICE_TARGET_ROLES.has(role));
    return filtered.length ? filtered : ['all'];
  }

  const normalized = String(value).trim().toLowerCase();
  return targetRoleMap[normalized] || ['all'];
};

const getNotices = asyncHandler(async (req, res) => {
  const { type, search = '' } = req.query;
  const query = { collegeId: req.user.collegeId, isActive: true };

  if (type && type !== 'all') {
    query.type = typeMap[type] || type;
  }

  if (!isCollegeAdmin(req.user)) {
    const webRole = toWebsiteRole(req.user.role);
    query.$or = [
      { targetRoles: 'all' },
      { targetRoles: req.user.role },
      { targetRoles: webRole },
    ];
  }

  if (search) {
    query.$and = query.$and || [];
    query.$and.push({
      $or: [
        { title: regexFilter(search) },
        { content: regexFilter(search) },
      ],
    });
  }

  const notices = await Notice.find(query)
    .populate('createdBy', 'name role')
    .sort({ isPinned: -1, createdAt: -1 });

  res.json({ success: true, notices });
});

const createNotice = asyncHandler(async (req, res) => {
  const notice = await Notice.create({
    collegeId: req.user.collegeId,
    title: req.body.title,
    content: req.body.content || req.body.body,
    type: typeMap[req.body.type || req.body.category] || 'general',
    targetRoles: normalizeTargetRoles(req.body.targetRoles || req.body.target),
    createdBy: req.user._id,
    expiryDate: req.body.expiryDate || req.body.expiry || null,
    isPinned: Boolean(req.body.isPinned),
    attachments: req.body.attachments || [],
  });

  logAudit(req, 'create', 'notice', { resourceId: notice._id, description: `Created notice: ${notice.title}`, metadata: { type: notice.type } });
  const targetRoles = notice.targetRoles.includes('all')
    ? ['student', 'faculty', 'parent', 'collegeAdmin', 'superadmin']
    : [...notice.targetRoles, 'superadmin'];

  emitDataChange(req, {
    collegeId: String(req.user.collegeId),
    roles: targetRoles,
    resource: 'notices',
    action: 'created',
    notice,
  });

  if (req.io) {
    req.io.to(`college:${req.user.collegeId}`).emit('platform_notice', {
      title: notice.title,
      message: notice.content,
      type: notice.type,
    });
  }

  res.status(201).json({ success: true, notice });
});

const updateNotice = asyncHandler(async (req, res) => {
  const update = {};

  if (req.body.title !== undefined) update.title = req.body.title;
  if (req.body.content !== undefined || req.body.body !== undefined) update.content = req.body.content || req.body.body;
  if (req.body.type !== undefined || req.body.category !== undefined) update.type = typeMap[req.body.type || req.body.category] || 'general';
  if (req.body.targetRoles !== undefined || req.body.target !== undefined) update.targetRoles = normalizeTargetRoles(req.body.targetRoles || req.body.target);
  if (req.body.expiryDate !== undefined || req.body.expiry !== undefined) update.expiryDate = req.body.expiryDate || req.body.expiry || null;
  if (req.body.isPinned !== undefined) update.isPinned = req.body.isPinned;
  if (req.body.isActive !== undefined) update.isActive = req.body.isActive;

  const notice = await Notice.findOneAndUpdate(
    { _id: req.params.id, collegeId: req.user.collegeId },
    update,
    { new: true, runValidators: true }
  );

  if (!notice) {
    return res.status(404).json({ success: false, message: 'Notice not found' });
  }

  logAudit(req, 'update', 'notice', { resourceId: notice._id, description: `Updated notice: ${notice.title}`, metadata: { type: notice.type } });
  emitDataChange(req, {
    collegeId: String(req.user.collegeId),
    roles: ['superadmin'],
    resource: 'notices',
    action: 'updated',
  });

  res.json({ success: true, notice });
});

const deleteNotice = asyncHandler(async (req, res) => {
  const notice = await Notice.findOneAndDelete({ _id: req.params.id, collegeId: req.user.collegeId });
  if (!notice) {
    return res.status(404).json({ success: false, message: 'Notice not found' });
  }

  logAudit(req, 'delete', 'notice', { resourceId: notice._id, description: `Deleted notice: ${notice.title}`, metadata: { type: notice.type } });
  emitDataChange(req, {
    collegeId: String(req.user.collegeId),
    roles: ['superadmin'],
    resource: 'notices',
    action: 'deleted',
  });

  res.json({ success: true, message: 'Notice deleted' });
});

module.exports = {
  getNotices,
  createNotice,
  updateNotice,
  deleteNotice,
};
