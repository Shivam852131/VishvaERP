const mongoose = require('mongoose');

const timetableSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true },
  courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  subjectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true },
  facultyId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  semester: { type: Number, required: true },
  dayOfWeek: { type: String, enum: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], required: true },
  startTime: { type: String, required: true }, // "09:00"
  endTime: { type: String, required: true },   // "10:00"
  room: { type: String },
  type: { type: String, enum: ['lecture', 'lab', 'tutorial'], default: 'lecture' },
  academicYear: { type: String },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

timetableSchema.index({ collegeId: 1, courseId: 1, semester: 1 });

// Cross-Platform Sync: mirror to timetable_slots collection for mobile app compatibility
timetableSchema.post('save', async function (doc) {
  try {
    const { syncTimetableToMobile } = require('../services/crossPlatformSync');
    await syncTimetableToMobile(doc);
  } catch {}
});

module.exports = mongoose.model('Timetable', timetableSchema);
