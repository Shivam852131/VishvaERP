const mongoose = require('mongoose');
const { canonicalRole, toWebsiteRole, isSuperAdmin } = require('../middleware/rbac');
const { sendDialectError, sendAndroidPaginated } = require('../middleware/dialect');

function oid(val) {
  if (!val) return null;
  if (val instanceof mongoose.Types.ObjectId) return val;
  const str = String(val).trim();
  return mongoose.Types.ObjectId.isValid(str) ? new mongoose.Types.ObjectId(str) : null;
}

function bothForms(values = []) {
  const out = [];
  const seen = new Set();
  for (const v of values) {
    if (!v) continue;
    const s = String(v);
    if (!seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
    const o = oid(v);
    if (o && !seen.has(`oid:${o}`)) {
      seen.add(`oid:${o}`);
      out.push(o);
    }
  }
  return out;
}

function nowIso() {
  return new Date().toISOString();
}

function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 100);
}

function paginationParams(query = {}, { defaultSize = 50, maxSize = 500 } = {}) {
  const rawPage = parseInt(query.page, 10);
  const rawLimit = parseInt(query.pageSize ?? query.limit, 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const pageSize = Number.isFinite(rawLimit) && rawLimit > 0
    ? Math.min(rawLimit, maxSize)
    : defaultSize;
  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize,
    limit: pageSize,
  };
}

function sendErr(res, req, message, status = 400, code = undefined) {
  const errMsg = message instanceof Error ? message.message : String(message || 'Request failed');
  const httpStatus = message instanceof Error && message.statusCode ? message.statusCode : status;
  if (req && req.clientDialect === 'android') {
    return res.status(httpStatus).json({ detail: errMsg, error: errMsg });
  }
  return sendDialectError(res, errMsg, httpStatus, { dialect: req?.clientDialect || 'website', code });
}

function sendList(res, req, items, total, wrapperKey = 'data', extra = {}) {
  if (req && req.clientDialect === 'android') {
    return sendAndroidPaginated(res, items, total);
  }
  const { page, pageSize } = paginationParams(req?.query || {});
  const resolvedTotal = typeof total === 'number' ? total : items.length;
  return res.json({
    success: true,
    [wrapperKey]: items,
    data: items,
    total: resolvedTotal,
    pagination: {
      page,
      limit: pageSize,
      total: resolvedTotal,
      pages: Math.ceil(resolvedTotal / Math.max(pageSize, 1)),
    },
    ...extra,
  });
}

function normalizeDayShort(d) {
  if (!d) return 'Mon';
  const str = String(d).trim().toLowerCase();
  if (str.startsWith('mon')) return 'Mon';
  if (str.startsWith('tue')) return 'Tue';
  if (str.startsWith('wed')) return 'Wed';
  if (str.startsWith('thu')) return 'Thu';
  if (str.startsWith('fri')) return 'Fri';
  if (str.startsWith('sat')) return 'Sat';
  if (str.startsWith('sun')) return 'Sun';
  return String(d).slice(0, 3);
}

function serializeAndroidUser(user, collegeDoc = null) {
  if (!user) return null;
  const plain = typeof user.toObject === 'function' ? user.toObject() : user;
  const college = collegeDoc || (plain.collegeId && typeof plain.collegeId === 'object' && plain.collegeId.name ? plain.collegeId : null);
  const collegeIdStr = college?._id ? String(college._id) : (plain.collegeId ? String(plain.collegeId) : null);
  return {
    id: String(plain._id || plain.id),
    name: plain.name,
    email: plain.email,
    role: canonicalRole(plain.role),
    phone: plain.phone || null,
    college_id: collegeIdStr,
    college: college?.name || plain.college || '',
    college_name: college?.name || plain.college || '',
    department: plain.department || null,
    student_id: plain.studentCode || plain.rollNo || null,
    year: plain.year || null,
    semester: plain.semester || null,
    cgpa: plain.cgpa ?? null,
    status: plain.isActive === false || plain.status === 'suspended' ? 'suspended' : (plain.status || 'active'),
    is_active: plain.isActive !== false && plain.status !== 'suspended',
    parent_id: plain.parentId ? String(plain.parentId) : null,
    avatar: plain.avatar || null,
    created_at: plain.createdAt || null,
    last_login: plain.lastLogin || null,
  };
}

function roleInDialect(role, dialect = 'website') {
  return dialect === 'android' ? canonicalRole(role) : toWebsiteRole(role);
}

async function resolveScopedCollegeId(req, bodyOrQuery = {}) {
  if (req?.user && isSuperAdmin(req.user)) {
    const requested = bodyOrQuery.collegeId || bodyOrQuery.college_id || req.query?.collegeId || req.query?.college_id || req.collegeId;
    if (requested) return oid(requested) || requested;
  }
  return oid(req?.collegeId || req?.user?.collegeId || req?.userCollegeId);
}

module.exports = {
  oid,
  bothForms,
  nowIso,
  escapeRegex,
  paginationParams,
  sendErr,
  sendList,
  normalizeDayShort,
  serializeAndroidUser,
  roleInDialect,
  resolveScopedCollegeId,
};
