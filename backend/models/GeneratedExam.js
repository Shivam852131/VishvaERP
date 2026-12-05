const mongoose = require('mongoose');

const generatedExamSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  examId: { type: mongoose.Schema.Types.ObjectId, ref: 'Exam', default: null },
  courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', default: null },
  title: { type: String, required: true },
  type: { type: String, default: 'practice' },
  questionCount: { type: Number, default: 20 },
  totalMarks: { type: Number, default: 50 },
  createdById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { timestamps: true, collection: 'generated_exams' });

generatedExamSchema.index({ collegeId: 1, createdAt: -1 });

const generatedQuestionPaperSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.ObjectId, ref: 'College', required: true, index: true },
  subject: { type: String, required: true },
  difficulty: { type: String, default: 'Mixed' },
  totalMarks: { type: Number, default: 100 },
  questionCount: { type: Number, default: 0 },
  types: { type: [String], default: [] },
  questions: { type: [mongoose.Schema.Types.Mixed], default: [] },
  createdById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { timestamps: true, collection: 'generated_question_papers' });

generatedQuestionPaperSchema.index({ collegeId: 1, createdAt: -1 });

module.exports = {
  GeneratedExam: mongoose.models.GeneratedExam || mongoose.model('GeneratedExam', generatedExamSchema),
  GeneratedQuestionPaper: mongoose.models.GeneratedQuestionPaper || mongoose.model('GeneratedQuestionPaper', generatedQuestionPaperSchema),
};
