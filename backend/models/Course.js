const mongoose = require('mongoose');

const courseSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true },
  name: { type: String, required: true },
  code: { type: String, required: true },
  department: { type: String, required: true },
  duration: { type: Number, default: 4 }, // years
  totalSemesters: { type: Number, default: 8 },
  description: { type: String },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

courseSchema.index({ collegeId: 1, code: 1 }, { unique: true });

// Cross-Platform Sync: mirror to programs collection for mobile app compatibility
courseSchema.post('save', async function (doc) {
  try {
    const { syncProgramToMobile } = require('../services/crossPlatformSync');
    await syncProgramToMobile(doc);
  } catch {}
});

courseSchema.add({
  programId: { type: mongoose.Schema.Types.ObjectId, ref: 'Program', default: null },
  branchId: { type: mongoose.Schema.Types.ObjectId, ref: 'Branch', default: null },
  year: { type: Number, default: null },
  semester: { type: Number, default: null },
  credits: { type: Number, default: 3 },
  subjectType: { type: String, enum: ['theory', 'practical', 'lab', 'elective'], default: 'theory' },
  facultyId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  sessionIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'AcademicSession' }],
  active: { type: Boolean, default: true },
});

module.exports = mongoose.model('Course', courseSchema);
