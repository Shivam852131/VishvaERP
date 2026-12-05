const mongoose = require('mongoose');

const mentorAndroidSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  userId: { type: mongoose.Schema.Types.Mixed, default: null },
  name: { type: String, required: true },
  headline: { type: String, default: '' },
  company: { type: String, default: '' },
  bio: { type: String, default: '' },
  expertise: [String],
  careerTracks: [String],
  experienceYears: { type: Number, default: 5 },
  languages: { type: [String], default: ['English'] },
  availability: { type: [String], default: ['Weekends'] },
  rating: { type: Number, default: 4.8 },
  sessionsCompleted: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
}, { collection: 'mentors', timestamps: true });

const mentorshipConnectionSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  mentorId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  mentorName: { type: String, default: '' },
  mentorHeadline: { type: String, default: '' },
  studentId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentName: { type: String, default: '' },
  status: { type: String, enum: ['pending', 'active', 'accepted', 'declined', 'rejected', 'ended'], default: 'pending' },
  goal: { type: String, default: '' },
  focusSkills: [String],
  message: { type: String, default: null },
  declineReason: { type: String, default: null },
  requestedAt: { type: String, default: () => new Date().toISOString() },
  respondedAt: { type: String, default: null },
  sessionsCount: { type: Number, default: 0 },
}, { collection: 'mentorship_connections', timestamps: true });

const mentorshipGoalSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  connectionId: { type: mongoose.Schema.Types.Mixed, default: null },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  skillKey: { type: String, default: null },
  targetDate: { type: String, default: null },
  status: { type: String, enum: ['active', 'completed'], default: 'active' },
  progress: { type: Number, default: 0, min: 0, max: 100 },
  milestones: [mongoose.Schema.Types.Mixed],
  completedAt: { type: String, default: null },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'mentorship_goals', timestamps: true });

const studentSkillSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  skillKey: { type: String, required: true, index: true },
  score: { type: Number, default: 40, min: 0, max: 100 },
  verified: { type: Boolean, default: false },
  endorsementCount: { type: Number, default: 0 },
  source: { type: String, default: 'self' },
}, { collection: 'student_skills', timestamps: true });

const skillEndorsementSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  skillKey: { type: String, required: true },
  endorsedBy: { type: mongoose.Schema.Types.Mixed, required: true },
  endorsedByName: { type: String, default: '' },
  endorsedByRole: { type: String, default: '' },
  note: { type: String, default: '' },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'skill_endorsements', timestamps: true });

const studentCertificationSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  title: { type: String, required: true },
  issuer: { type: String, default: '' },
  skillKey: { type: String, default: null },
  credentialId: { type: String, default: null },
  credentialUrl: { type: String, default: null },
  issuedAt: { type: String, default: () => new Date().toISOString() },
  expiresAt: { type: String, default: null },
  source: { type: String, default: 'external' },
}, { collection: 'student_certifications', timestamps: true });

const studentProjectSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  skills: [String],
  repoUrl: { type: String, default: null },
  demoUrl: { type: String, default: null },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'student_projects', timestamps: true });

module.exports = {
  MentorAndroid: mongoose.models.MentorAndroid || mongoose.model('MentorAndroid', mentorAndroidSchema),
  MentorshipConnection: mongoose.models.MentorshipConnection || mongoose.model('MentorshipConnection', mentorshipConnectionSchema),
  MentorshipGoal: mongoose.models.MentorshipGoal || mongoose.model('MentorshipGoal', mentorshipGoalSchema),
  StudentSkill: mongoose.models.StudentSkill || mongoose.model('StudentSkill', studentSkillSchema),
  SkillEndorsement: mongoose.models.SkillEndorsement || mongoose.model('SkillEndorsement', skillEndorsementSchema),
  StudentCertification: mongoose.models.StudentCertification || mongoose.model('StudentCertification', studentCertificationSchema),
  StudentProject: mongoose.models.StudentProject || mongoose.model('StudentProject', studentProjectSchema),
};
