const mongoose = require('mongoose');

const classroomSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  name: { type: String, required: true, trim: true },
  building: { type: String, default: '' },
  capacity: { type: Number, default: 40 },
  beacons: { type: [mongoose.Schema.Types.Mixed], default: [] },
  wifiBssids: { type: [String], default: [] },
  latitude: { type: Number, default: 0 },
  longitude: { type: Number, default: 0 },
  radius: { type: Number, default: 25 },
}, { timestamps: true, collection: 'classrooms' });

classroomSchema.index({ collegeId: 1, name: 1 });

const scheduleSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  courseId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  classroomId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  dayOfWeek: { type: String, default: 'monday' },
  startTime: { type: String, default: '09:00' },
  endTime: { type: String, default: '10:00' },
  semester: { type: mongoose.Schema.Types.Mixed, default: 'current' },
}, { timestamps: true, collection: 'schedules' });

scheduleSchema.index({ collegeId: 1, dayOfWeek: 1 });

module.exports = {
  Classroom: mongoose.models.Classroom || mongoose.model('Classroom', classroomSchema),
  Schedule: mongoose.models.Schedule || mongoose.model('Schedule', scheduleSchema),
};
