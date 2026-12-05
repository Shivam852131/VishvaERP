const { logger } = require('./logger');

function normalizeOrigin(origin) {
  return String(origin || '').trim().replace(/\/+$/, '');
}

function parseOriginList(rawValue) {
  return String(rawValue || '')
    .split(',')
    .map(normalizeOrigin)
    .filter(Boolean);
}

function getConfiguredOrigins() {
  const fromFrontend = parseOriginList(process.env.FRONTEND_URL);
  const fromCors = parseOriginList(process.env.CORS_ORIGINS);
  const renderExternalUrl = normalizeOrigin(process.env.RENDER_EXTERNAL_URL);
  return Array.from(new Set([
    ...fromFrontend,
    ...fromCors,
    ...(renderExternalUrl ? [renderExternalUrl] : []),
  ]));
}

function getLocalAllowedOrigins() {
  const port = process.env.PORT || 5000;
  return Array.from(new Set([
    'http://localhost:5000',
    'https://localhost:5000',
    'http://127.0.0.1:5000',
    'https://127.0.0.1:5000',
    `http://localhost:${port}`,
    `https://localhost:${port}`,
    `http://127.0.0.1:${port}`,
    `https://127.0.0.1:${port}`,
  ]));
}

function assertProductionCorsConfigured() {
  if (process.env.NODE_ENV !== 'production') return;
  if (getConfiguredOrigins().length > 0) return;
  throw new Error(
    'CORS origins are empty in production — refusing to start (SEC-06/SEC-014). '
    + 'Set CORS_ORIGINS or FRONTEND_URL to a comma-separated list of allowed origins.'
  );
}

function getTrustProxyHops() {
  const isProduction = process.env.NODE_ENV === 'production';
  const raw = process.env.TRUST_PROXY_HOPS;
  if (raw !== undefined && raw !== '') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      return Math.min(Math.max(Math.trunc(parsed), 0), 3);
    }
  }
  return isProduction ? 2 : 1;
}

function buildCorsOptions() {
  const isProduction = process.env.NODE_ENV === 'production';
  const configuredOrigins = getConfiguredOrigins();
  const effectiveAllowedOrigins = Array.from(new Set([...configuredOrigins, ...getLocalAllowedOrigins()]));

  return {
    origin(origin, callback) {
      if (!origin) {
        callback(null, true);
        return;
      }

      if (!isProduction) {
        if (configuredOrigins.length === 0 || effectiveAllowedOrigins.includes(normalizeOrigin(origin))) {
          callback(null, true);
          return;
        }
        // Allow localhost / 127.0.0.1 / Android emulator 10.0.2.2 any port in non-production for local dev/tests
        if (/^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?$/i.test(normalizeOrigin(origin))) {
          callback(null, true);
          return;
        }
      }

      if (configuredOrigins.length === 0) {
        logger.error('CORS: FRONTEND_URL / CORS_ORIGINS are not configured - rejecting cross-origin requests');
        callback(null, false);
        return;
      }

      if (effectiveAllowedOrigins.includes(normalizeOrigin(origin))) {
        callback(null, true);
        return;
      }

      logger.warn(`CORS: rejected cross-origin request from ${origin}`);
      callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Requested-With',
      'X-Correlation-Id',
      'X-Request-Id',
      'X-Client-Dialect',
      'Idempotency-Key',
    ],
    exposedHeaders: ['X-Request-Id', 'X-Correlation-Id', 'X-Total-Count', 'X-API-Deprecated', 'X-API-Deprecation-Info'],
    maxAge: 600,
  };
}

function getSocketCorsOrigin() {
  const isProduction = process.env.NODE_ENV === 'production';
  const configured = getConfiguredOrigins();
  if (isProduction) {
    return configured.length > 0 ? configured : false;
  }
  return Array.from(new Set([...configured, ...getLocalAllowedOrigins(), 'http://localhost:3000', 'http://localhost:8081']));
}

module.exports = {
  parseOriginList,
  getConfiguredOrigins,
  getLocalAllowedOrigins,
  assertProductionCorsConfigured,
  getTrustProxyHops,
  buildCorsOptions,
  getSocketCorsOrigin,
};
