const mongoose = require('mongoose');

const noticeSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true },
  title: { type: String, required: true },
  content: { type: String, required: true },
  type: { type: String, enum: ['general', 'exam', 'holiday', 'event', 'urgent'], default: 'general' },
  targetRoles: [{ type: String, enum: ['all', 'student', 'faculty', 'parent', 'collegeAdmin'] }],
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  attachments: [{ type: String }],
  expiryDate: { type: Date },
  isPinned: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

noticeSchema.index({ collegeId: 1, expiryDate: 1 });
noticeSchema.index({ collegeId: 1, isActive: 1 });

// Cross-Platform Sync: mirror to announcements collection for mobile app compatibility
noticeSchema.post('save', async function (doc) {
  try {
    const { syncNoticeToMobile } = require('../services/crossPlatformSync');
    await syncNoticeToMobile(doc);
  } catch {}
});

module.exports = mongoose.model('Notice', noticeSchema);
