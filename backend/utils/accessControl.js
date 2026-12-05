const User = require('../models/User');
const { canonicalRole, isSuperAdmin, isAdminUser, isStaffUser } = require('../middleware/rbac');

const STAFF_ROLES = new Set(['faculty', 'college_admin', 'super_admin']);
const ADMIN_ROLES = new Set(['college_admin', 'super_admin']);

/**
 * Sentinel used as an "empty" id list.
 */
const NO_MATCH = '000000000000000000000000';

const isStaff = (req) => isStaffUser(req?.user);
const isAdmin = (req) => isAdminUser(req?.user);

/**
 * The student ids a parent is allowed to see (their linked children).
 * @returns {Promise<string[]>}
 */
const getChildStudentIds = async (req) => {
  if (canonicalRole(req?.user?.role) !== 'parent') return [];

  let children = (req.user.children || []).map((child) => String(child?._id || child)).filter(Boolean);
  if (!children.length) {
    const parent = await User.findById(req.user._id).select('children');
    children = (parent?.children || []).map(String).filter(Boolean);
  }
  if (!children.length) {
    const linked = await User.find({
      collegeId: req.user.collegeId,
      role: 'student',
      parentId: req.user._id,
    }).select('_id');
    children = linked.map((student) => String(student._id));
  }

  return children;
};

/**
 * Resolve the single student whose data the caller is allowed to access.
 *
 * - students  -> always themselves
 * - parents   -> one of their linked children (403 otherwise)
 * - staff     -> any student of the caller's college (super_admin: any tenant)
 */
const resolveAuthorizedStudentId = async (req, rawId) => {
  const role = canonicalRole(req?.user?.role);

  if (role === 'student') {
    return String(req.user._id);
  }

  if (role === 'parent') {
    const children = await getChildStudentIds(req);
    const requested = rawId || req.query?.studentId || req.body?.studentId;
    if (requested) {
      if (!children.includes(String(requested))) {
        const error = new Error('Access denied: You are only authorized to view records for your linked child');
        error.statusCode = 403;
        throw error;
      }
      return String(requested);
    }
    return children[0] || null;
  }

  // Staff
  const requested = rawId || req.query?.studentId || req.body?.studentId;
  if (!requested) return null;

  const scope = isSuperAdmin(req.user)
    ? { _id: requested }
    : { _id: requested, collegeId: req.collegeId || req.user.collegeId };

  const student = await User.findOne(scope).select('_id').lean();
  if (!student) {
    const error = new Error('Access denied: student not found in your college');
    error.statusCode = 403;
    throw error;
  }

  return String(student._id);
};

/**
 * Filter a caller-supplied list of student ids down to the ones the caller is
 * allowed to act upon.
 */
const filterAuthorizedStudentIds = async (req, rawIds) => {
  const ids = (rawIds || []).map(String).filter(Boolean);
  if (!ids.length) return [];

  const role = canonicalRole(req?.user?.role);

  if (role === 'student') {
    return ids.includes(String(req.user._id)) ? [String(req.user._id)] : [];
  }

  if (role === 'parent') {
    const children = await getChildStudentIds(req);
    return ids.filter((id) => children.includes(id));
  }

  if (!isSuperAdmin(req?.user)) {
    const collegeId = req?.collegeId || req?.user?.collegeId;
    if (!collegeId) return [];
    const allowed = await User.find({
      _id: { $in: ids },
      collegeId,
    }).select('_id').lean();
    const allowedSet = new Set(allowed.map((u) => String(u._id)));
    return ids.filter((id) => allowedSet.has(id));
  }

  return ids;
};

/**
 * Verify a parent may act for a specific studentId, or a student for themselves.
 */
const canAccessStudentRecord = async (req, studentId) => {
  const role = canonicalRole(req?.user?.role);
  if (role === 'student') {
    return String(studentId) === String(req.user._id);
  }
  if (role === 'parent') {
    const children = await getChildStudentIds(req);
    return children.includes(String(studentId));
  }
  return isStaff(req);
};

module.exports = {
  STAFF_ROLES,
  ADMIN_ROLES,
  NO_MATCH,
  isStaff,
  isAdmin,
  getChildStudentIds,
  resolveAuthorizedStudentId,
  filterAuthorizedStudentIds,
  canAccessStudentRecord,
};
