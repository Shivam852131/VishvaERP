const jwt = require('jsonwebtoken');
const crypto = require('crypto');

/**
 * A signing secret must be long and unpredictable. A short or well-known
 * secret lets anybody forge a valid JWT (including a superadmin token).
 */
const assertStrongSecret = (secret, name) => {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error(`FATAL: ${name} must be at least 32 characters long in production!`);
  }
  if (/^(change|replace|your|secret|password|example|test|default)/i.test(secret)) {
    throw new Error(`FATAL: ${name} still looks like a placeholder value!`);
  }
};

const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'FATAL: JWT_SECRET environment variable is missing in production! '
        + 'Generate one with:  node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))" '
        + 'and add it to your deployment environment.'
      );
    }
    return 'fallback_dev_jwt_secret_change_in_production_2024';
  }
  if (process.env.NODE_ENV === 'production') {
    assertStrongSecret(secret, 'JWT_SECRET');
  }
  return secret;
};

const getRefreshSecret = () => {
  const configured = process.env.JWT_REFRESH_SECRET;
  if (!configured) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'FATAL: JWT_REFRESH_SECRET environment variable is missing in production! '
        + 'It must be different from JWT_SECRET - otherwise compromising the access '
        + 'secret also compromises every refresh token. '
        + 'Generate one with:  node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"'
      );
    }
    return `${getJwtSecret()}-refresh`;
  }
  if (process.env.NODE_ENV === 'production') {
    assertStrongSecret(configured, 'JWT_REFRESH_SECRET');
    if (configured === getJwtSecret()) {
      throw new Error('FATAL: JWT_REFRESH_SECRET must be distinct from JWT_SECRET in production!');
    }
  }
  return configured;
};

const getDownloadTicketSecret = () => {
  return crypto
    .createHmac('sha256', getJwtSecret())
    .update('vishva-erp-download-ticket-v1')
    .digest('hex');
};

/**
 * Dual-claim token builder: emits both `id` (website convention) and
 * `sub` (Android / RFC 7519 convention) so both clients and verifiers work.
 */
const buildTokenClaims = (payload = {}) => {
  const idStr = payload.id ? String(payload.id) : (payload.sub ? String(payload.sub) : undefined);
  return {
    ...payload,
    ...(idStr ? { id: idStr, sub: idStr } : {}),
    tokenVersion: Number(payload.tokenVersion) || 0,
  };
};

const generateToken = (payload) => {
  return jwt.sign(buildTokenClaims(payload), getJwtSecret(), {
    expiresIn: process.env.JWT_EXPIRE || process.env.JWT_EXPIRES_IN || '7d',
  });
};

const generateRefreshToken = (payload) => {
  return jwt.sign(buildTokenClaims(payload), getRefreshSecret(), {
    expiresIn: '30d',
  });
};

const verifyToken = (token) => {
  try {
    return jwt.verify(token, getJwtSecret());
  } catch (primaryErr) {
    const legacySecret = process.env.LEGACY_ANDROID_JWT_SECRET;
    if (legacySecret && primaryErr && primaryErr.name === 'JsonWebTokenError') {
      return jwt.verify(token, legacySecret);
    }
    throw primaryErr;
  }
};

const verifyRefreshToken = (token) => {
  return jwt.verify(token, getRefreshSecret());
};

const normalizeTicketPath = (rawUrl) => {
  const str = String(rawUrl || '').split('?')[0].split('#')[0].trim();
  const stripped = str.replace(/^\/api\/v1(?=\/)/, '/api');
  return stripped || '/';
};

const generateDownloadTicket = ({ userId, collegeId = null, path, ttlSeconds = 300 }) => {
  if (!userId || !path) {
    throw new Error('userId and path are required for download ticket');
  }
  const boundedTtl = Math.min(Math.max(Number(ttlSeconds) || 300, 30), 300);
  const normalizedPath = normalizeTicketPath(path);
  return jwt.sign(
    {
      purpose: 'download',
      sub: String(userId),
      id: String(userId),
      collegeId: collegeId ? String(collegeId) : null,
      path: normalizedPath,
      jti: crypto.randomBytes(16).toString('hex'),
    },
    getDownloadTicketSecret(),
    { expiresIn: boundedTtl }
  );
};

const verifyDownloadTicket = (ticket, requestPath) => {
  const decoded = jwt.verify(ticket, getDownloadTicketSecret());
  if (!decoded || decoded.purpose !== 'download' || !decoded.sub) {
    throw new Error('Invalid download ticket purpose');
  }
  if (requestPath) {
    const expected = normalizeTicketPath(requestPath);
    if (decoded.path !== expected) {
      throw new Error('Download ticket does not match requested resource');
    }
  }
  return decoded;
};

const generateResetToken = () => {
  return crypto.randomBytes(32).toString('hex');
};

const hashResetToken = (token) => {
  if (!token) return '';
  return crypto.createHash('sha256').update(String(token)).digest('hex');
};

module.exports = {
  generateToken,
  generateRefreshToken,
  verifyToken,
  verifyRefreshToken,
  generateDownloadTicket,
  verifyDownloadTicket,
  normalizeTicketPath,
  generateResetToken,
  hashResetToken,
  getJwtSecret,
  getRefreshSecret,
};
