const mongoose = require('mongoose');

/**
 * Canonical role normalization (snake_case internal canon, Phase 9 I7).
 * Accepts both legacy camelCase (Website) and snake_case (Android) inputs,
 * always normalizing both sides of every authorization check to prevent
 * alias-escalation defects.
 */
const ROLE_ALIASES = {
  college_admin: 'college_admin',
  collegeAdmin: 'college_admin',
  super_admin: 'super_admin',
  superadmin: 'super_admin',
  faculty: 'faculty',
  student: 'student',
  parent: 'parent',
  accountant: 'accountant',
  librarian: 'librarian',
  warden: 'warden',
  transport: 'transport',
};

const WEBSITE_ROLE_MAP = {
  super_admin: 'superadmin',
  superadmin: 'superadmin',
  college_admin: 'collegeAdmin',
  collegeAdmin: 'collegeAdmin',
  faculty: 'faculty',
  student: 'student',
  parent: 'parent',
  accountant: 'accountant',
  librarian: 'librarian',
  warden: 'warden',
  transport: 'transport',
};

const canonicalRole = (role) => {
  const value = String(role == null ? '' : role).trim();
  return ROLE_ALIASES[value] || value;
};

const toWebsiteRole = (role) => {
  const canon = canonicalRole(role);
  return WEBSITE_ROLE_MAP[canon] || canon;
};

const toAndroidRole = (role) => canonicalRole(role);

const isSuperAdmin = (userOrRole) => {
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole?.role;
  return canonicalRole(role) === 'super_admin';
};

const isCollegeAdmin = (userOrRole) => {
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole?.role;
  return canonicalRole(role) === 'college_admin';
};

const isAdminUser = (userOrRole) => {
  const canon = canonicalRole(typeof userOrRole === 'string' ? userOrRole : userOrRole?.role);
  return canon === 'college_admin' || canon === 'super_admin';
};

const isStaffUser = (userOrRole) => {
  const canon = canonicalRole(typeof userOrRole === 'string' ? userOrRole : userOrRole?.role);
  return canon === 'faculty' || canon === 'college_admin' || canon === 'super_admin';
};

const hasAnyRole = (userOrRole, ...roles) => {
  const canon = canonicalRole(typeof userOrRole === 'string' ? userOrRole : userOrRole?.role);
  return roles.some((r) => canonicalRole(r) === canon);
};

const authorize = (...roles) => {
  const allowed = new Set(roles.map(canonicalRole));
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Not authenticated' });
    }
    const userRole = canonicalRole(req.user.role);
    if (!allowed.has(userRole)) {
      return res.status(403).json({
        success: false,
        message: `Role '${req.user.role}' is not authorized to access this resource`,
      });
    }
    next();
  };
};

// Ensure user can only access their own college's data (fail-closed)
const sameCollege = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Not authenticated' });
  }

  if (isSuperAdmin(req.user)) {
    const requested = req.params?.collegeId || req.body?.collegeId || req.query?.collegeId;
    if (requested) req.collegeId = requested;
    return next();
  }

  if (!req.user.collegeId) {
    return res.status(403).json({
      success: false,
      message: 'Access denied: No college assigned to your account',
    });
  }

  const userCollegeIdStr = String(req.user.collegeId);
  const collegeIdParam = req.params?.collegeId || req.body?.collegeId || req.query?.collegeId;

  if (collegeIdParam && String(collegeIdParam) !== userCollegeIdStr) {
    return res.status(403).json({
      success: false,
      message: 'Access denied: college mismatch',
    });
  }

  req.collegeId = req.user.collegeId;
  next();
};

const requireCollegeAccess = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ success: false, message: 'Not authenticated' });
  }
  if (isSuperAdmin(req.user)) return next();
  if (!req.user.collegeId && !req.userCollegeId) {
    return res.status(403).json({
      success: false,
      message: 'No college assigned to your account.',
    });
  }
  req.collegeId = req.collegeId || req.user.collegeId || req.userCollegeId;
  next();
};

const toObjectId = (id) => {
  if (!id) return null;
  if (id instanceof mongoose.Types.ObjectId) return id;
  return mongoose.Types.ObjectId.isValid(String(id)) ? new mongoose.Types.ObjectId(String(id)) : null;
};

/**
 * Fail-closed tenant list filter (imported from Android `collegeFilter` pattern).
 * Matches both ObjectId and legacy string `collegeId` values so collections
 * written by either backend are visible within the tenant.
 */
const collegeFilter = (req) => {
  if (req?.user && isSuperAdmin(req.user)) {
    const requested = req.collegeId || req.query?.collegeId || req.body?.collegeId;
    if (!requested) return {};
    const reqOid = toObjectId(requested);
    return reqOid
      ? { $or: [{ collegeId: reqOid }, { collegeId: String(reqOid) }] }
      : { collegeId: String(requested) };
  }
  const rawCollegeId = req?.collegeId || req?.user?.collegeId || req?.userCollegeId;
  const cid = toObjectId(rawCollegeId);
  if (!cid) {
    return { _id: null };
  }
  return { $or: [{ collegeId: cid }, { collegeId: String(cid) }] };
};

const collegeIdOrThrow = (req) => {
  if (req?.user && isSuperAdmin(req.user)) {
    const requested = req.query?.collegeId || req.body?.collegeId || req.collegeId;
    return requested ? (toObjectId(requested) || requested) : null;
  }
  const cid = req?.collegeId || req?.user?.collegeId || req?.userCollegeId;
  return toObjectId(cid) || null;
};

module.exports = {
  ROLE_ALIASES,
  authorize,
  sameCollege,
  requireCollegeAccess,
  collegeFilter,
  collegeIdOrThrow,
  canonicalRole,
  toWebsiteRole,
  toAndroidRole,
  isSuperAdmin,
  isCollegeAdmin,
  isAdminUser,
  isStaffUser,
  hasAnyRole,
  toObjectId,
};
