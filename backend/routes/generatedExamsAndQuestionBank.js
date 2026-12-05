const express = require('express');
const mongoose = require('mongoose');
const asyncHandler = require('../middleware/asyncHandler');
const { protect } = require('../middleware/auth');
const { authorize, requireCollegeAccess, collegeFilter } = require('../middleware/rbac');
const QuestionBank = require('../models/QuestionBank');
const Result = require('../models/Result');
const User = require('../models/User');
const Course = require('../models/Course');
const { GeneratedExam, GeneratedQuestionPaper } = require('../models/GeneratedExam');
const { oid, bothForms, paginationParams, sendErr, sendList } = require('../utils/androidHelpers');

const generatedExamsRouter = express.Router();
generatedExamsRouter.use(protect, requireCollegeAccess);

generatedExamsRouter.get('/', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const { skip, limit } = paginationParams(req.query, { defaultSize: 500, maxSize: 500 });
  const [generated, total] = await Promise.all([
    GeneratedExam.find(cf).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    GeneratedExam.countDocuments(cf),
  ]);

  const creatorIds = Array.from(new Set(generated.map((g) => g.createdById).filter(Boolean)));
  const creators = creatorIds.length
    ? await User.find({ _id: { $in: creatorIds }, ...cf }).select('name').lean()
    : [];
  const creatorMap = new Map(creators.map((c) => [String(c._id), c]));

  const items = generated.map((g) => ({
    id: String(g._id),
    exam_id: g.examId ? String(g.examId) : null,
    title: g.title,
    type: g.type,
    question_count: g.questionCount,
    total_marks: g.totalMarks,
    created_at: g.createdAt,
    created_by_name: creatorMap.get(String(g.createdById))?.name || '',
  }));

  return sendList(res, req, items, total, 'exams');
}));

const questionBankRouter = express.Router();
questionBankRouter.use(protect, requireCollegeAccess);

async function queryMergedQuestions(cf, filter = {}, skip = 0, limit = 50) {
  const db = mongoose.connection.db;
  const legacyItems = db
    ? await db.collection('question_bank_items').find({ ...cf, ...filter }).toArray().catch(() => [])
    : [];
  const webFilter = { ...cf, isActive: { $ne: false } };
  if (filter.subject) webFilter.unit = filter.subject;
  if (filter.difficulty) webFilter.difficulty = filter.difficulty;

  const webItems = await QuestionBank.find(webFilter)
    .populate('subjectId', 'name code')
    .sort({ createdAt: -1 })
    .limit(500)
    .lean();

  const serializedLegacy = legacyItems.map((q) => ({
    id: String(q._id),
    subject: q.subject || 'General',
    topic: q.topic || '',
    question: q.question,
    options: q.options || [],
    correct_answer: q.correctAnswer || '',
    difficulty: q.difficulty || 'medium',
    marks: q.marks || 1,
    type: q.type || 'mcq',
    source: 'legacy_android',
  }));

  const serializedWeb = webItems.map((q) => ({
    id: String(q._id),
    subject: q.subjectId?.name || q.unit || 'General',
    topic: q.chapter || '',
    question: q.questionText,
    options: (q.options || []).map((o) => (typeof o === 'string' ? o : o.text)),
    correct_answer: q.correctAnswer || (q.options || []).find((o) => o.isCorrect)?.text || '',
    difficulty: q.difficulty || 'medium',
    marks: q.marks || 1,
    type: q.questionType || 'mcq',
  }));

  const combined = [...serializedLegacy, ...serializedWeb];
  return { total: combined.length, pageItems: combined.slice(skip, skip + limit) };
}

questionBankRouter.get('/subjects', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const { pageItems } = await queryMergedQuestions(cf, {}, 0, 1000);
  const subjects = Array.from(new Set(pageItems.map((q) => q.subject).filter(Boolean)));
  if (req.clientDialect === 'android') return res.json(subjects);
  return res.json({ success: true, subjects });
}));

questionBankRouter.get('/stats', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const { pageItems } = await queryMergedQuestions(cf, {}, 0, 2000);
  const subjects = Array.from(new Set(pageItems.map((q) => q.subject).filter(Boolean)));
  const easy = pageItems.filter((q) => q.difficulty === 'easy').length;
  const medium = pageItems.filter((q) => q.difficulty === 'medium').length;
  const hard = pageItems.filter((q) => q.difficulty === 'hard' || q.difficulty === 'very_hard').length;
  const stats = { total: pageItems.length, subjects, easy, medium, hard };
  if (req.clientDialect === 'android') return res.json(stats);
  return res.json({ success: true, ...stats });
}));

questionBankRouter.get('/', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const { skip, limit } = paginationParams(req.query, { defaultSize: 50, maxSize: 200 });
  const filter = {};
  if (req.query.subject) filter.subject = String(req.query.subject);
  const { total, pageItems } = await queryMergedQuestions(cf, filter, skip, limit);
  return sendList(res, req, pageItems, total, 'questions');
}));

questionBankRouter.post('/', authorize('faculty', 'college_admin', 'super_admin'), asyncHandler(async (req, res) => {
  const { subject, topic, question, options, correctAnswer, difficulty, marks, type } = req.body || {};
  if (!question) return sendErr(res, req, 'question is required.', 400);
  const db = mongoose.connection.db;
  const doc = {
    subject: subject || 'General',
    topic: topic || '',
    question: String(question),
    options: Array.isArray(options) ? options : [],
    correctAnswer: correctAnswer || '',
    difficulty: difficulty || 'medium',
    marks: Number(marks || 1),
    type: type || 'mcq',
    collegeId: oid(req.collegeId || req.user.collegeId),
    createdById: req.user._id,
    createdAt: new Date().toISOString(),
  };
  const result = await db.collection('question_bank_items').insertOne(doc);
  const out = {
    id: String(result.insertedId),
    subject: doc.subject,
    topic: doc.topic,
    question: doc.question,
    options: doc.options,
    correct_answer: doc.correctAnswer,
    difficulty: doc.difficulty,
    marks: doc.marks,
    type: doc.type,
  };
  return res.status(201).json(req.clientDialect === 'android' ? out : { success: true, question: out });
}));

questionBankRouter.post('/generate', authorize('faculty', 'college_admin', 'super_admin'), asyncHandler(async (req, res) => {
  const { subject, difficulty, questionCount, totalMarks, types } = req.body || {};
  if (!subject) return sendErr(res, req, 'subject is required.', 400);

  const cf = collegeFilter(req);
  const normalizedDifficulty = String(difficulty || '').toLowerCase();
  const filter = { subject };
  if (normalizedDifficulty && normalizedDifficulty !== 'mixed') filter.difficulty = normalizedDifficulty;
  const { pageItems } = await queryMergedQuestions(cf, filter, 0, Math.min(100, Math.max(1, Number(questionCount || 20))));

  const filteredByType = Array.isArray(types) && types.length
    ? pageItems.filter((q) => types.includes(q.type))
    : pageItems;

  const marksPerQuestion = Math.max(1, Math.round(Number(totalMarks || 100) / Math.max(filteredByType.length || 1, 1)));
  const questions = filteredByType.map((q, index) => ({
    id: index + 1,
    q: q.question,
    options: q.options || [],
    type: q.type || 'short',
    marks: q.marks || marksPerQuestion,
    difficulty: q.difficulty || 'medium',
  }));

  const paper = await GeneratedQuestionPaper.create({
    collegeId: req.collegeId || req.user.collegeId,
    subject,
    difficulty: difficulty || 'Mixed',
    totalMarks: Number(totalMarks || 100),
    questionCount: questions.length,
    types: Array.isArray(types) ? types : [],
    questions,
    createdById: req.user._id,
  });

  const out = {
    id: String(paper._id),
    ...paper.toObject(),
    collegeId: String(paper.collegeId),
    createdById: String(paper.createdById),
  };
  return res.json(req.clientDialect === 'android' ? out : { success: true, paper: out });
}));

questionBankRouter.delete('/:id', authorize('faculty', 'college_admin', 'super_admin'), asyncHandler(async (req, res) => {
  const id = oid(req.params.id);
  if (!id) return sendErr(res, req, 'Invalid question id.', 404);
  const cf = collegeFilter(req);

  const webDel = await QuestionBank.deleteOne({ _id: id, ...cf });
  if (webDel.deletedCount > 0) return res.json({ success: true, ok: true });

  const db = mongoose.connection.db;
  const legacyDel = db ? await db.collection('question_bank_items').deleteOne({ _id: id, ...cf }) : { deletedCount: 0 };
  if (!legacyDel.deletedCount) return sendErr(res, req, 'Question not found.', 404);
  return res.json({ success: true, ok: true });
}));

const resultsRouter = express.Router();
resultsRouter.use(protect, requireCollegeAccess);

resultsRouter.get('/me', authorize('student'), asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const sidForms = bothForms([req.user._id]);
  const { skip, limit } = paginationParams(req.query, { defaultSize: 500, maxSize: 500 });

  const db = mongoose.connection.db;
  const [webResults, mobResults] = await Promise.all([
    Result.find({ studentId: { $in: sidForms }, ...cf }).populate('subjectId', 'name code').lean(),
    db ? db.collection('exam_results').find({ studentId: { $in: sidForms }, ...cf }).toArray().catch(() => []) : [],
  ]);

  const mobCourseIds = bothForms(mobResults.map((r) => r.courseId).filter(Boolean));
  const courses = mobCourseIds.length ? await Course.find({ _id: { $in: mobCourseIds }, ...cf }).select('name code').lean() : [];
  const courseMap = new Map(courses.map((c) => [String(c._id), c]));

  const combined = [
    ...webResults.map((r) => ({
      id: String(r._id),
      course_id: r.subjectId ? String(r.subjectId._id || r.subjectId) : undefined,
      course_name: r.subjectId?.name || undefined,
      course_code: r.subjectId?.code || undefined,
      marks: r.marksObtained,
      total_marks: r.totalMarks,
      percentage: r.percentage,
      grade: r.grade,
      semester: r.semester,
    })),
    ...mobResults.map((r) => {
      const c = courseMap.get(String(r.courseId));
      return {
        id: String(r._id),
        course_id: r.courseId ? String(r.courseId) : undefined,
        course_name: c?.name || undefined,
        course_code: c?.code || undefined,
        marks: r.marks,
        grade: r.grade,
        semester: r.semester,
      };
    }),
  ];

  return sendList(res, req, combined.slice(skip, skip + limit), combined.length, 'results');
}));

module.exports = { generatedExamsRouter, questionBankRouter, resultsRouter };
