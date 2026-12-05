const mongoose = require('mongoose');

const announcementSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  title: { type: String, required: true, trim: true },
  body: { type: String, required: true },
  audience: { type: String, default: 'all' },
  createdById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true, collection: 'announcements' });

announcementSchema.index({ collegeId: 1, createdAt: -1 });

const reminderSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  dueDate: { type: Date },
  priority: { type: Number, default: 2 },
  completed: { type: Boolean, default: false },
  type: { type: String, default: 'general' },
}, { timestamps: true, collection: 'reminders' });

reminderSchema.index({ collegeId: 1, userId: 1, priority: 1 });

module.exports = {
  Announcement: mongoose.models.Announcement || mongoose.model('Announcement', announcementSchema),
  Reminder: mongoose.models.Reminder || mongoose.model('Reminder', reminderSchema),
};
