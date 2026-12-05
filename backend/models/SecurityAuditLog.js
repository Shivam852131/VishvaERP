const mongoose = require('mongoose');
const { canonicalRole } = require('../middleware/rbac');

// SEC-020: Append-only security audit trail compatible with Android security_audit_log.
const securityAuditLogSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, default: null, index: true },
  actorId: { type: mongoose.Schema.Types.Mixed, default: null, index: true },
  actorName: { type: String, default: '' },
  actorRole: { type: String, default: '' },
  action: { type: String, required: true, index: true },
  targetType: { type: String, default: null },
  targetId: { type: String, default: null },
  ip: { type: String, default: '' },
  details: { type: mongoose.Schema.Types.Mixed, default: {} },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'security_audit_log', versionKey: false });

securityAuditLogSchema.index({ collegeId: 1, createdAt: -1 });
securityAuditLogSchema.index({ actorId: 1, createdAt: -1 });

// Enforce immutability (SEC-020): updates and deletes are rejected.
for (const hook of [
  'updateOne', 'updateMany', 'findOneAndUpdate',
  'deleteOne', 'deleteMany', 'findOneAndDelete', 'replaceOne',
]) {
  securityAuditLogSchema.pre(hook, function () {
    throw new Error('security_audit_log is append-only (SEC-020): updates and deletes are prohibited');
  });
}

const SecurityAuditLog = mongoose.models.SecurityAuditLog
  || mongoose.model('SecurityAuditLog', securityAuditLogSchema);

async function recordSecurityAudit(req, { action, targetType = null, targetId = null, collegeId = null, details = {} }) {
  return SecurityAuditLog.create({
    collegeId: collegeId || req?.collegeId || req?.user?.collegeId || null,
    actorId: req?.user?._id || null,
    actorName: req?.user?.name || '',
    actorRole: req?.user ? canonicalRole(req.user.role) : '',
    action,
    targetType,
    targetId: targetId ? String(targetId) : null,
    ip: req?.ip || '',
    details: details || {},
    createdAt: new Date().toISOString(),
  });
}

module.exports = { SecurityAuditLog, recordSecurityAudit };
