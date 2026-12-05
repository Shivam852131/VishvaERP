/**
 * Zod request validation middleware (imported pattern from Android backend).
 * Validates req.body, req.query, or req.params without breaking existing
 * express-validator routes.
 */
function zodValidate(schema, source = 'body') {
  return (req, res, next) => {
    const parsed = schema.safeParse(req[source] || {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        issue: issue.message,
      }));
      const message = details.map((d) => (d.field ? `${d.field}: ${d.issue}` : d.issue)).join('; ') || 'Validation failed';

      if (req.clientDialect === 'canonical') {
        return res.status(400).json({
          success: false,
          error: { code: 'VALIDATION_FAILED', message, details },
          meta: { requestId: req.requestId || req.correlationId || null },
        });
      }
      if (req.clientDialect === 'android') {
        return res.status(400).json({ detail: message, error: message, details });
      }
      return res.status(400).json({ success: false, message, details });
    }
    req[source] = parsed.data;
    next();
  };
}

module.exports = { zodValidate };
