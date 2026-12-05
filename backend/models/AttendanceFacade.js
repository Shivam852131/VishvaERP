const mongoose = require('mongoose');

const attendanceSessionSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  courseId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  facultyId: { type: mongoose.Schema.Types.Mixed, required: true },
  date: { type: String, required: true, index: true },
  type: { type: String, default: 'qr' },
  qrCode: { type: String, default: null },
  startTime: { type: Date, default: Date.now },
  endTime: { type: Date, default: null },
  graceMinutes: { type: Number, default: 15 },
  isActive: { type: Boolean, default: true, index: true },
  location: { type: mongoose.Schema.Types.Mixed, default: null },
  radius: { type: Number, default: 150 },
}, { timestamps: true, collection: 'attendance_sessions' });

attendanceSessionSchema.index({ collegeId: 1, isActive: 1, createdAt: -1 });

const attendanceRollEntrySchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  sessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'AttendanceSession', required: true, index: true },
  courseId: { type: mongoose.Schema.Types.Mixed, required: true },
  studentId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  status: { type: String, enum: ['present', 'late', 'absent', 'excused'], default: 'present' },
  method: { type: String, default: 'qr' },
  checkInTime: { type: Date, default: Date.now },
  location: { type: mongoose.Schema.Types.Mixed, default: null },
  distance: { type: Number, default: null },
}, { timestamps: true, collection: 'attendance_roll_entries' });

attendanceRollEntrySchema.index({ sessionId: 1, studentId: 1 });

const attendanceRecordSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  courseId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  sessionId: { type: mongoose.Schema.Types.Mixed, default: null },
  date: { type: String, required: true, index: true },
  status: { type: String, enum: ['present', 'late', 'absent', 'excused'], required: true },
  method: { type: String, default: 'manual' },
  originalStatus: { type: String },
  correctedAt: { type: String },
  correctedBy: { type: mongoose.Schema.Types.Mixed },
  correctedByName: { type: String },
  correctionReason: { type: String },
  revision: { type: Number, default: 0 },
  lastAuditId: { type: mongoose.Schema.Types.ObjectId },
  remarks: { type: String },
}, { timestamps: true, collection: 'attendance_records' });

attendanceRecordSchema.index({ collegeId: 1, courseId: 1, date: 1, studentId: 1 });

const attendanceAuditLogSchema = new mongoose.Schema({
  recordId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  studentId: { type: mongoose.Schema.Types.Mixed, required: true },
  courseId: { type: mongoose.Schema.Types.Mixed, required: true },
  date: { type: String, required: true },
  previous_status: { type: String, required: true },
  new_status: { type: String, required: true },
  reason: { type: String, required: true },
  actorId: { type: mongoose.Schema.Types.Mixed, required: true },
  actorName: { type: String, default: '' },
  actorRole: { type: String, default: '' },
  window_days: { type: Number, default: 0 },
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'attendance_audit_log', versionKey: false });

// Enforce append-only audit log invariant
for (const hook of ['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany', 'findOneAndDelete', 'replaceOne']) {
  attendanceAuditLogSchema.pre(hook, function () {
    throw new Error('attendance_audit_log is append-only: updates and deletes are prohibited');
  });
}

const faceProfileSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  userId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  role: { type: String, default: 'student' },
  name: { type: String, default: '' },
  email: { type: String, default: '' },
  encoding: { type: mongoose.Schema.Types.Mixed, required: true },
  enrolledAt: { type: Date, default: Date.now },
  lastVerified: { type: Date, default: Date.now },
  verificationCount: { type: Number, default: 0 },
  livenessHistory: { type: [mongoose.Schema.Types.Mixed], default: [] },
}, { timestamps: true, collection: 'face_profiles' });

const attendanceLeaveRequestSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentName: { type: String },
  studentEmail: { type: String },
  submittedBy: { type: String, enum: ['student', 'parent'], default: 'student' },
  date: { type: String, required: true },
  reason: { type: String, required: true },
  courseId: { type: mongoose.Schema.Types.Mixed, default: null },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  comment: { type: String },
}, { timestamps: true, collection: 'leave_requests' });

module.exports = {
  AttendanceSession: mongoose.models.AttendanceSession || mongoose.model('AttendanceSession', attendanceSessionSchema),
  AttendanceRollEntry: mongoose.models.AttendanceRollEntry || mongoose.model('AttendanceRollEntry', attendanceRollEntrySchema),
  AttendanceRecord: mongoose.models.AttendanceRecord || mongoose.model('AttendanceRecord', attendanceRecordSchema),
  AttendanceAuditLog: mongoose.models.AttendanceAuditLog || mongoose.model('AttendanceAuditLog', attendanceAuditLogSchema),
  FaceProfile: mongoose.models.FaceProfile || mongoose.model('FaceProfile', faceProfileSchema),
  AttendanceLeaveRequest: mongoose.models.AttendanceLeaveRequest || mongoose.model('AttendanceLeaveRequest', attendanceLeaveRequestSchema),
};
