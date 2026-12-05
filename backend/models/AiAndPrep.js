const mongoose = require('mongoose');

const aiSessionSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  userId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  type: { type: String, default: 'general' },
  title: { type: String, default: 'AI Conversation' },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'ai_sessions', timestamps: true });

const aiMessageSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  sessionId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  role: { type: String, enum: ['user', 'assistant', 'system'], required: true },
  content: { type: String, required: true },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'ai_messages', timestamps: true });

const studyPlanSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  userId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  title: { type: String, required: true },
  startDate: { type: String },
  endDate: { type: String },
  tasks: [{ subject: String, topic: String, date: String, duration: String, completed: Boolean }],
  aiGenerated: { type: Boolean, default: false },
  aiSource: { type: String, default: 'local' },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'study_plans', timestamps: true });

const aiAssignmentCheckSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  userId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  subject: { type: String, default: '' },
  topic: { type: String, default: '' },
  prompt: { type: String, default: '' },
  submission: { type: String, default: '' },
  feedback: { type: String, default: '' },
  score: { type: Number, default: 0 },
  result: { type: mongoose.Schema.Types.Mixed, default: null },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'ai_assignment_checks', timestamps: true });

const examPrepQuestionSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  createdBy: { type: mongoose.Schema.Types.Mixed, required: true },
  question: { type: String, required: true },
  options: { type: [String], required: true },
  correctIndex: { type: Number, required: true, min: 0 },
  explanation: { type: String, default: '' },
  subject: { type: String, default: 'General', index: true },
  topic: { type: String, default: 'Core' },
  difficulty: { type: String, enum: ['easy', 'medium', 'hard'], default: 'medium' },
  tags: [String],
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'exam_prep_questions', timestamps: true });

const examPrepQuizSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  createdBy: { type: mongoose.Schema.Types.Mixed, required: true },
  createdByName: { type: String, default: '' },
  title: { type: String, required: true },
  description: { type: String, default: '' },
  subject: { type: String, default: 'General' },
  topic: { type: String, default: '' },
  educationLevel: { type: String, enum: ['school', 'college', 'competitive'], default: 'college' },
  difficulty: { type: String, default: 'mixed' },
  questionIds: [mongoose.Schema.Types.ObjectId],
  durationMinutes: { type: Number, default: 30 },
  passScore: { type: Number, default: 60 },
  totalMarks: { type: Number, default: 10 },
  maxAttempts: { type: Number, default: 3 },
  isPublished: { type: Boolean, default: false, index: true },
  isPractice: { type: Boolean, default: false },
  shuffleQuestions: { type: Boolean, default: true },
  shuffleOptions: { type: Boolean, default: true },
  status: { type: String, enum: ['draft', 'published', 'scheduled', 'closed'], default: 'published' },
  windowStart: { type: String, default: null },
  windowEnd: { type: String, default: null },
  scheduledStart: { type: String, default: null },
  scheduledEnd: { type: String, default: null },
  startAt: { type: String, default: null },
  endAt: { type: String, default: null },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'exam_prep_quizzes', timestamps: true });

const examPrepAttemptSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  quizId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  userId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentName: { type: String, default: '' },
  mode: { type: String, enum: ['quiz', 'practice'], default: 'quiz' },
  questionOrder: [mongoose.Schema.Types.ObjectId],
  answers: { type: mongoose.Schema.Types.Mixed, default: {} },
  status: { type: String, enum: ['in_progress', 'submitted', 'expired'], default: 'in_progress' },
  score: { type: Number, default: 0 },
  maxScore: { type: Number, default: 0 },
  scorePercent: { type: Number, default: 0 },
  correctCount: { type: Number, default: 0 },
  passed: { type: Boolean, default: false },
  timeTakenSeconds: { type: Number, default: 0 },
  startedAt: { type: String, default: () => new Date().toISOString() },
  expiresAt: { type: String, default: null },
  submittedAt: { type: String, default: null },
}, { collection: 'exam_prep_attempts', timestamps: true });

const examPrepBookmarkSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  userId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  questionId: { type: mongoose.Schema.Types.ObjectId, required: true },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'exam_prep_bookmarks', timestamps: true });

const examPrepPracticeSessionSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentName: { type: String, default: '' },
  subject: { type: String, default: null },
  topic: { type: String, default: null },
  questionIds: [mongoose.Schema.Types.ObjectId],
  totalQuestions: { type: Number, default: 0 },
  answers: { type: mongoose.Schema.Types.Mixed, default: {} },
  status: { type: String, enum: ['in_progress', 'completed'], default: 'in_progress' },
  scorePercent: { type: Number, default: 0 },
  correctCount: { type: Number, default: 0 },
  startedAt: { type: String, default: () => new Date().toISOString() },
  lastAnsweredAt: { type: String, default: null },
  completedAt: { type: String, default: null },
}, { collection: 'exam_prep_practice_sessions', timestamps: true });

module.exports = {
  AiSession: mongoose.models.AiSession || mongoose.model('AiSession', aiSessionSchema),
  AiMessage: mongoose.models.AiMessage || mongoose.model('AiMessage', aiMessageSchema),
  StudyPlan: mongoose.models.StudyPlan || mongoose.model('StudyPlan', studyPlanSchema),
  AiAssignmentCheck: mongoose.models.AiAssignmentCheck || mongoose.model('AiAssignmentCheck', aiAssignmentCheckSchema),
  ExamPrepQuestion: mongoose.models.ExamPrepQuestion || mongoose.model('ExamPrepQuestion', examPrepQuestionSchema),
  ExamPrepQuiz: mongoose.models.ExamPrepQuiz || mongoose.model('ExamPrepQuiz', examPrepQuizSchema),
  ExamPrepAttempt: mongoose.models.ExamPrepAttempt || mongoose.model('ExamPrepAttempt', examPrepAttemptSchema),
  ExamPrepBookmark: mongoose.models.ExamPrepBookmark || mongoose.model('ExamPrepBookmark', examPrepBookmarkSchema),
  ExamPrepPracticeSession: mongoose.models.ExamPrepPracticeSession || mongoose.model('ExamPrepPracticeSession', examPrepPracticeSessionSchema),
};
