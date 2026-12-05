const express = require('express');
const asyncHandler = require('../middleware/asyncHandler');
const { protect } = require('../middleware/auth');
const { authorize, requireCollegeAccess, collegeFilter, isSuperAdmin } = require('../middleware/rbac');
const { SecurityAuditLog } = require('../models/SecurityAuditLog');
const { oid, paginationParams, sendErr, sendList } = require('../utils/androidHelpers');

const router = express.Router();

function serializeAuditEntry(a) {
  return {
    id: String(a._id),
    action: a.action,
    target_type: a.targetType || null,
    target_id: a.targetId || null,
    actor_id: a.actorId ? String(a.actorId) : null,
    actor_name: a.actorName || '',
    actor_role: a.actorRole || '',
    ip: a.ip || '',
    details: a.details || {},
    created_at: a.createdAt,
  };
}

// SEC-020: Append-only read-only endpoint — no POST/PUT/PATCH/DELETE allowed.
router.get('/', protect, authorize('college_admin', 'super_admin'), requireCollegeAccess, asyncHandler(async (req, res) => {
  const filter = { ...collegeFilter(req) };
  if (isSuperAdmin(req.user) && (req.query.college_id || req.query.collegeId)) {
    const cid = oid(req.query.college_id || req.query.collegeId);
    if (!cid) return sendErr(res, req, 'Invalid college id.', 400);
    filter.$or = [{ collegeId: cid }, { collegeId: String(cid) }];
  }
  if (req.query.action) filter.action = String(req.query.action);
  if (req.query.target_type) filter.targetType = String(req.query.target_type);
  if (req.query.actor_id) {
    const actorId = oid(req.query.actor_id);
    if (!actorId) return sendErr(res, req, 'Invalid actor id.', 400);
    filter.actorId = { $in: [actorId, String(actorId)] };
  }

  const { skip, limit } = paginationParams(req.query, { defaultSize: 100, maxSize: 500 });
  const [items, total] = await Promise.all([
    SecurityAuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    SecurityAuditLog.countDocuments(filter),
  ]);

  return sendList(res, req, items.map(serializeAuditEntry), total, 'logs');
}));

module.exports = router;
