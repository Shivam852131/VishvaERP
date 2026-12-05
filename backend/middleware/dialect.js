const { toWebsiteRole, toAndroidRole } = require('./rbac');

const VALID_DIALECTS = new Set(['canonical', 'website', 'android']);

function resolveDialect(req, defaultDialect = 'website') {
  const header = String(req.headers['x-client-dialect'] || '').trim().toLowerCase();
  if (VALID_DIALECTS.has(header)) {
    return header;
  }
  return defaultDialect;
}

function dialectMiddleware(defaultDialect = 'website', res, next) {
  if (typeof next === 'function') {
    defaultDialect.clientDialect = resolveDialect(defaultDialect, 'website');
    return next();
  }
  const fallback = typeof defaultDialect === 'string' ? defaultDialect : 'website';
  return (req, _res, nextFn) => {
    req.clientDialect = resolveDialect(req, fallback);
    nextFn();
  };
}

function formatRoleForDialect(role, dialect = 'website') {
  if (!role) return role;
  if (dialect === 'android' || dialect === 'canonical') {
    return toAndroidRole(role);
  }
  return toWebsiteRole(role);
}

function serializeUserForDialect(user, dialect = 'website', extra = {}) {
  if (!user) return null;
  const plain = typeof user.toObject === 'function' ? user.toObject() : { ...user };
  delete plain.password;
  delete plain.passwordHash;
  delete plain.twoFactorSecret;
  delete plain.resetPasswordToken;
  delete plain.resetPasswordExpire;

  const idStr = String(plain._id || plain.id);
  const roleFormatted = formatRoleForDialect(plain.role, dialect);
  const collegeIdStr = plain.collegeId?._id ? String(plain.collegeId._id) : (plain.collegeId ? String(plain.collegeId) : null);

  if (dialect === 'android') {
    return {
      ...plain,
      id: idStr,
      _id: idStr,
      role: roleFormatted,
      collegeId: collegeIdStr,
      student_id: plain.studentCode || plain.rollNo || plain.studentId || null,
      status: plain.status || (plain.isActive === false ? 'suspended' : 'active'),
      ...extra,
    };
  }

  return {
    ...plain,
    id: idStr,
    role: roleFormatted,
    ...extra,
  };
}

function sendSuccess(res, data = {}, options = {}) {
  const status = options.status || 200;
  const req = res.req;
  const dialect = options.dialect || req?.clientDialect || 'website';
  const requestId = req?.requestId || req?.correlationId || null;

  if (dialect === 'canonical') {
    const meta = {
      requestId,
      ...(options.meta || {}),
    };
    return res.status(status).json({
      success: true,
      data,
      meta,
    });
  }

  if (dialect === 'android') {
    if (options.androidRaw !== undefined) {
      return res.status(status).json(options.androidRaw);
    }
    return res.status(status).json(data);
  }

  // Legacy website dialect: hoist flat fields alongside success/message
  const body = (data && typeof data === 'object' && !Array.isArray(data))
    ? { success: true, ...(options.message ? { message: options.message } : {}), ...data }
    : { success: true, ...(options.message ? { message: options.message } : {}), data };
  return res.status(status).json(body);
}

function sendDialectError(res, message, status = 400, options = {}) {
  const req = res.req;
  const dialect = options.dialect || req?.clientDialect || 'website';
  const requestId = req?.requestId || req?.correlationId || null;
  const code = options.code || (status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'FORBIDDEN' : status === 404 ? 'NOT_FOUND' : status === 409 ? 'CONFLICT' : status === 429 ? 'RATE_LIMITED' : status >= 500 ? 'INTERNAL' : 'VALIDATION_FAILED');

  if (dialect === 'canonical') {
    return res.status(status).json({
      success: false,
      error: {
        code,
        message,
        ...(options.details ? { details: options.details } : {}),
      },
      meta: { requestId },
    });
  }

  if (dialect === 'android') {
    return res.status(status).json({
      detail: message,
      error: message,
    });
  }

  return res.status(status).json({
    success: false,
    message,
    ...(options.code ? { code: options.code } : {}),
  });
}

function sendAndroidPaginated(res, items, total, reqQuery = {}) {
  res.setHeader('X-Total-Count', String(total ?? (Array.isArray(items) ? items.length : 0)));
  if (res.req?.clientDialect === 'canonical') {
    const page = Math.max(1, parseInt(reqQuery.page, 10) || 1);
    const limit = Math.max(1, parseInt(reqQuery.limit || reqQuery.pageSize, 10) || 20);
    return res.json({
      success: true,
      data: { items },
      meta: {
        requestId: res.req?.requestId || res.req?.correlationId || null,
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    });
  }
  return res.json(items);
}

module.exports = {
  VALID_DIALECTS,
  resolveDialect,
  dialectMiddleware,
  formatRoleForDialect,
  serializeUserForDialect,
  sendSuccess,
  sendDialectError,
  sendAndroidPaginated,
};
