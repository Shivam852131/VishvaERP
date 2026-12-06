const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const mongoose = require('mongoose');
const { readWorkbookSheets } = require('../services/importService');
const asyncHandler = require('../middleware/asyncHandler');
const { protect } = require('../middleware/auth');
const { authorize, requireCollegeAccess, collegeFilter, canonicalRole } = require('../middleware/rbac');
const { askAI } = require('../services/aiService');
const { getPerformanceInsights } = require('../services/performancePredictorService');
const Result = require('../models/Result');
const User = require('../models/User');
const { Mentorship, MentorSession } = require('../models/Mentorship');
const { AssessmentAttempt } = require('../models/SkillAssessment');
const PlacementDrive = require('../models/PlacementDrive');
const { PlacementApplication } = require('../models/Placement');
const {
  AiSession,
  AiMessage,
  StudyPlan,
  AiAssignmentCheck,
  ExamPrepQuestion,
  ExamPrepQuiz,
  ExamPrepAttempt,
  ExamPrepBookmark,
  ExamPrepPracticeSession,
} = require('../models/AiAndPrep');
const {
  MentorAndroid,
  MentorshipConnection,
  MentorshipGoal,
  StudentSkill,
  SkillEndorsement,
  StudentCertification,
  StudentProject,
} = require('../models/CareerAndSkills');
const { PlacementDriveAndroid, PlacementAppAndroid } = require('../models/CampusExtension');
const { oid, bothForms, nowIso, escapeRegex, paginationParams, sendErr, sendList } = require('../utils/androidHelpers');

const questionUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const STAFF_ROLES = ['faculty', 'college_admin', 'super_admin'];
const ADMIN_ROLES = ['college_admin', 'super_admin'];

const SKILL_CATALOG = [
  { key: 'javascript', name: 'JavaScript', category: 'programming' },
  { key: 'python', name: 'Python', category: 'programming' },
  { key: 'java', name: 'Java', category: 'programming' },
  { key: 'dsa', name: 'Data Structures & Algorithms', category: 'programming' },
  { key: 'react', name: 'React', category: 'programming' },
  { key: 'nodejs', name: 'Node.js', category: 'programming' },
  { key: 'sql', name: 'SQL & Databases', category: 'data' },
  { key: 'ml', name: 'Machine Learning', category: 'data' },
  { key: 'communication', name: 'Communication', category: 'communication' },
  { key: 'aptitude', name: 'Quantitative Aptitude', category: 'core_engineering' },
  { key: 'os', name: 'Operating Systems', category: 'core_engineering' },
  { key: 'dbms', name: 'DBMS Concepts', category: 'core_engineering' },
];

const CAREER_TRACKS = [
  { key: 'software_engineer', title: 'Software Engineer', category: 'programming', salaryRange: '₹8-25 LPA', coreSkills: ['dsa', 'javascript', 'nodejs', 'sql', 'os'] },
  { key: 'data_scientist', title: 'Data Scientist', category: 'data', salaryRange: '₹10-30 LPA', coreSkills: ['python', 'ml', 'sql'] },
  { key: 'frontend_engineer', title: 'Frontend Engineer', category: 'programming', salaryRange: '₹7-22 LPA', coreSkills: ['javascript', 'react', 'communication'] },
  { key: 'backend_engineer', title: 'Backend Engineer', category: 'programming', salaryRange: '₹8-26 LPA', coreSkills: ['nodejs', 'sql', 'dbms', 'dsa'] },
];

// ── 1. AI Android Extension Router (mounted inside routes/ai.js) ─────────────
const aiAndroidExtRouter = express.Router();

aiAndroidExtRouter.get('/sessions', asyncHandler(async (req, res) => {
  const { skip, limit } = paginationParams(req.query, { defaultSize: 100, maxSize: 500 });
  const filter = { userId: req.user._id, ...collegeFilter(req) };
  const [rows, total] = await Promise.all([
    AiSession.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AiSession.countDocuments(filter),
  ]);
  return sendList(res, req, rows, total, 'sessions');
}));

aiAndroidExtRouter.get('/sessions/:id/messages', asyncHandler(async (req, res) => {
  const sid = oid(req.params.id);
  const session = sid ? await AiSession.findOne({ _id: sid, userId: req.user._id, ...collegeFilter(req) }).lean() : null;
  if (!session) return sendErr(res, req, 'Session not found', 404);
  const msgs = await AiMessage.find({ sessionId: sid, ...collegeFilter(req) }).sort({ createdAt: 1 }).lean();
  return res.json(msgs);
}));

aiAndroidExtRouter.post('/doubt-solver', asyncHandler(async (req, res) => {
  const { question } = req.body || {};
  if (!question || !String(question).trim()) return sendErr(res, req, 'Question is required', 400);
  const answer = await askAI(String(question), 'You are a helpful academic doubt solver.');
  return res.json({ question, answer, response: answer, source: 'ai' });
}));

aiAndroidExtRouter.post('/academic-advisor', asyncHandler(async (req, res) => {
  const { question } = req.body || {};
  if (!question || !String(question).trim()) return sendErr(res, req, 'Question is required', 400);
  const advice = await askAI(String(question), 'You are a concise university academic advisor.');
  return res.json({ question, advice, response: advice, source: 'ai' });
}));

aiAndroidExtRouter.post('/study-plan', asyncHandler(async (req, res) => {
  const { subjects, hoursPerDay = 3, days = 7, examDate } = req.body || {};
  if (!subjects) return sendErr(res, req, 'Subjects are required', 400);
  const list = Array.isArray(subjects) ? subjects : String(subjects).split(',').map((s) => s.trim()).filter(Boolean);
  const totalDays = Math.min(Math.max(parseInt(days, 10) || 7, 1), 60);
  const tasks = [];
  for (let d = 1; d <= totalDays; d++) {
    const dt = new Date(Date.now() + d * 86400000).toISOString().split('T')[0];
    for (const sub of list) {
      tasks.push({ subject: sub, topic: `${sub} Study Session - Day ${d}`, date: dt, duration: `${Math.max(1, Math.floor(hoursPerDay / Math.max(list.length, 1)))}h`, completed: false });
    }
  }
  const plan = await StudyPlan.create({
    collegeId: oid(req.collegeId || req.user.collegeId),
    userId: req.user._id,
    title: `Study Plan - ${list.join(', ')}`,
    startDate: new Date().toISOString().split('T')[0],
    endDate: examDate || new Date(Date.now() + totalDays * 86400000).toISOString().split('T')[0],
    tasks,
    aiGenerated: true,
  });
  return res.status(201).json(plan);
}));

aiAndroidExtRouter.get('/study-plans', asyncHandler(async (req, res) => {
  const { skip, limit } = paginationParams(req.query, { defaultSize: 100, maxSize: 500 });
  const filter = { userId: req.user._id, ...collegeFilter(req) };
  const [rows, total] = await Promise.all([
    StudyPlan.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    StudyPlan.countDocuments(filter),
  ]);
  return sendList(res, req, rows, total, 'plans');
}));

aiAndroidExtRouter.post('/study-plans/:id/toggle', asyncHandler(async (req, res) => {
  const pid = oid(req.params.id);
  const idx = parseInt(req.body?.taskIndex, 10);
  const plan = pid ? await StudyPlan.findOne({ _id: pid, userId: req.user._id, ...collegeFilter(req) }) : null;
  if (!plan) return sendErr(res, req, 'Plan not found', 404);
  if (!Number.isInteger(idx) || idx < 0 || idx >= plan.tasks.length) return sendErr(res, req, 'Invalid task index', 400);
  plan.tasks[idx].completed = !plan.tasks[idx].completed;
  await plan.save();
  return res.json(plan);
}));

aiAndroidExtRouter.delete('/study-plans/:id', asyncHandler(async (req, res) => {
  const pid = oid(req.params.id);
  const del = pid ? await StudyPlan.deleteOne({ _id: pid, userId: req.user._id, ...collegeFilter(req) }) : { deletedCount: 0 };
  if (!del.deletedCount) return sendErr(res, req, 'Plan not found', 404);
  return res.json({ message: 'Plan deleted' });
}));

aiAndroidExtRouter.get('/stats', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const [questions, plans, submissions] = await Promise.all([
    AiMessage.countDocuments({ ...cf, role: 'user' }),
    StudyPlan.find({ userId: req.user._id, ...cf }).lean(),
    AiAssignmentCheck.countDocuments({ userId: req.user._id, ...cf }),
  ]);
  const tasksDone = plans.reduce((s, p) => s + (p.tasks || []).filter((t) => t.completed).length, 0) + submissions;
  return res.json({ questions, studyHours: `${plans.length * 2}h`, tasksDone, streak: 0 });
}));

aiAndroidExtRouter.get('/predict-performance', asyncHandler(async (req, res) => {
  const canon = canonicalRole(req.user.role);
  const targetId = STAFF_ROLES.includes(canon) && req.query.studentId ? req.query.studentId : req.user._id;
  const insights = await getPerformanceInsights(targetId, req.collegeId || req.user.collegeId);
  return res.json(insights);
}));

aiAndroidExtRouter.get('/submissions', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const { skip, limit } = paginationParams(req.query, { defaultSize: 25, maxSize: 100 });
  const filter = { userId: { $in: bothForms([req.user._id]) }, ...cf };
  const [rows, total] = await Promise.all([
    AiAssignmentCheck.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AiAssignmentCheck.countDocuments(filter),
  ]);
  const mapped = rows.map((s) => ({
    id: String(s._id),
    subject: s.subject,
    topic: s.topic || '',
    score: s.result?.score ?? s.score ?? 0,
    created_at: s.createdAt,
  }));
  return sendList(res, req, mapped, total, 'submissions');
}));

aiAndroidExtRouter.post('/check-assignment', asyncHandler(async (req, res) => {
  const { subject, topic = '', content = '' } = req.body || {};
  if (!subject) return sendErr(res, req, 'subject is required.', 400);
  const prompt = `Evaluate this ${subject} assignment${topic ? ` on ${topic}` : ''}. Give concise strengths, issues, and suggestions. Assignment content: ${String(content).slice(0, 4000)}`;
  const feedback = await askAI(prompt, 'You are an experienced university grader.');
  const result = {
    score: 75,
    breakdown: [
      { label: 'Concepts', score: 75, color: '#4F46E5' },
      { label: 'Structure', score: 72, color: '#059669' },
      { label: 'Completeness', score: 78, color: '#F59E0B' },
    ],
    comments: [{ type: 'good', text: feedback || 'Submission reviewed successfully.' }],
    suggestions: feedback ? [feedback] : ['Review feedback and resubmit after improvements.'],
  };
  await AiAssignmentCheck.create({
    collegeId: oid(req.collegeId || req.user.collegeId),
    userId: req.user._id,
    subject: String(subject),
    topic: String(topic || ''),
    submission: String(content || '').slice(0, 8000),
    feedback: feedback || '',
    score: 75,
    result,
  });
  return res.json(result);
}));

aiAndroidExtRouter.get('/interview-questions', asyncHandler(async (req, res) => {
  const type = String(req.query.type || 'technical');
  const aiResp = await askAI(`Create 5 concise ${type} interview questions with practical answer guidance.`, 'You are a technical interview coach.');
  const lines = String(aiResp || '')
    .split(/\n+/)
    .map((l) => l.replace(/^\d+[.)]\s*/, '').trim())
    .filter((l) => l.length > 10)
    .slice(0, 5);
  const questions = (lines.length ? lines : [
    `Explain a challenging ${type} problem you solved and your trade-offs.`,
    `How would you debug a performance regression in production?`,
    `Describe how you validate inputs and handle edge cases.`,
  ]).map((q) => ({
    q,
    tips: ['Answer with a concrete example.', 'Explain complexity and edge cases cleanly.'],
    sampleAnswer: 'Structure your response using Context, Approach, Trade-offs, and Outcome.',
  }));
  return res.json({ questions });
}));

aiAndroidExtRouter.get('/insights', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const sidForms = bothForms([req.user._id]);
  const [webRes, mobRes] = await Promise.all([
    Result.find({ studentId: { $in: sidForms }, ...cf }).sort({ createdAt: -1 }).limit(50).lean(),
    mongoose.connection.db
      ? mongoose.connection.db.collection('exam_results').find({ studentId: { $in: sidForms }, ...cf }).limit(50).toArray().catch(() => [])
      : [],
  ]);
  const combined = [...webRes.map((r) => ({ marks: r.marksObtained ?? r.percentage ?? 0, subject: r.subjectName || 'Subject' })), ...mobRes.map((r) => ({ marks: r.marks ?? r.score ?? 0, subject: r.subject || 'Subject' }))];
  if (!combined.length) return res.json([]);
  const avg = Math.round(combined.reduce((sum, r) => sum + Number(r.marks || 0), 0) / combined.length);
  const best = combined.reduce((a, b) => (Number(a.marks) >= Number(b.marks) ? a : b));
  const worst = combined.reduce((a, b) => (Number(a.marks) <= Number(b.marks) ? a : b));
  return res.json([
    { type: avg >= 75 ? 'strength' : 'improvement', text: `Your current average is ${avg}%. ${avg >= 75 ? 'Maintain this consistency.' : 'Focus on revision and practice tests.'}` },
    { type: 'strength', text: `Strongest area: ${best.subject} (${best.marks}).` },
    { type: 'improvement', text: `Needs focus: ${worst.subject} (${worst.marks}).` },
  ]);
}));

// ── 2. Exam Prep & Practice Router (/api/exam-prep) ──────────────────────────
const examPrepRouter = express.Router();
examPrepRouter.use(protect, requireCollegeAccess);

function hideAnswerKey(q, idx = 0) {
  return {
    id: String(q._id),
    _id: q._id,
    index: idx,
    question_id: String(q._id),
    question: q.question,
    options: q.options || [],
    subject: q.subject || 'General',
    topic: q.topic || 'Core',
    difficulty: q.difficulty || 'medium',
    education_level: q.educationLevel || 'college',
    tags: q.tags || [],
    image_url: q.imageUrl || null,
  };
}

function getCorrectIndex(q) {
  return Number(q?.correctIndex ?? q?.answer ?? 0);
}

function serializeExamQuiz(q) {
  const qIds = (q.questionIds || []).map(String);
  const status = q.status || (q.isPublished ? 'published' : 'draft');
  return {
    ...q,
    id: String(q._id),
    description: q.description || '',
    subject: q.subject || 'General',
    topic: q.topic || '',
    education_level: q.educationLevel || 'college',
    difficulty: q.difficulty || 'mixed',
    total_questions: qIds.length,
    duration_minutes: q.durationMinutes || 30,
    pass_score: q.passScore ?? 60,
    max_attempts: q.maxAttempts ?? 3,
    is_practice: Boolean(q.isPractice),
    shuffle_questions: q.shuffleQuestions !== false,
    shuffle_options: q.shuffleOptions !== false,
    status,
    window_start: q.windowStart || q.scheduledStart || q.startAt || null,
    window_end: q.windowEnd || q.scheduledEnd || q.endAt || null,
    created_by_name: q.createdByName || '',
    created_at: q.createdAt,
    attempt_count: q.attemptCount || 0,
    question_ids: qIds,
  };
}

function parseDelimitedRow(line, sep) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i += 1; }
      else inQuotes = !inQuotes;
    } else if (ch === sep && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function normalizeQuestionCandidate(raw, { subjectFallback = 'General', topicFallback = 'Core', difficultyFallback = 'medium' } = {}) {
  const qText = String(raw?.question || raw?.q || raw?.prompt || '').trim();
  const options = Array.isArray(raw?.options)
    ? raw.options.map((o) => String(o).trim()).filter(Boolean)
    : [raw?.optionA, raw?.optionB, raw?.optionC, raw?.optionD, raw?.a, raw?.b, raw?.c, raw?.d]
      .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
      .map((v) => String(v).trim());
  if (!qText || options.length < 2) return null;
  let idx = Number(raw?.correctIndex ?? raw?.answer ?? raw?.correct ?? 0);
  if (Number.isNaN(idx)) {
    const letter = String(raw?.answer || raw?.correct || 'A').trim().toUpperCase();
    const mapIdx = ['A', 'B', 'C', 'D', 'E'].indexOf(letter);
    idx = mapIdx >= 0 ? mapIdx : 0;
  }
  idx = Math.min(Math.max(Math.trunc(idx), 0), options.length - 1);
  const diff = ['easy', 'medium', 'hard'].includes(String(raw?.difficulty || difficultyFallback).toLowerCase())
    ? String(raw?.difficulty || difficultyFallback).toLowerCase()
    : 'medium';
  return {
    question: qText,
    options,
    correctIndex: idx,
    explanation: String(raw?.explanation || '').trim(),
    subject: String(raw?.subject || subjectFallback || 'General').trim(),
    topic: String(raw?.topic || topicFallback || 'Core').trim(),
    difficulty: diff,
  };
}

function extractQuestionsFromText(text, opts = {}) {
  const cleaned = String(text || '').replace(/```(?:json)?/gi, '').trim();
  const items = [];
  const seen = new Set();
  const pushCandidate = (raw) => {
    const parsed = normalizeQuestionCandidate(raw, opts);
    if (!parsed) return;
    const key = parsed.question.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    items.push(parsed);
  };

  for (const rawLine of cleaned.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^\d+[.)]\s*/, '');
    if (!line.startsWith('{') || !line.endsWith('}')) continue;
    try { pushCandidate(JSON.parse(line)); } catch (_) { /* skip partial line */ }
  }
  if (!items.length && cleaned.startsWith('[')) {
    try {
      const arr = JSON.parse(cleaned);
      if (Array.isArray(arr)) arr.forEach(pushCandidate);
    } catch (_) { /* skip invalid json array */ }
  }
  if (!items.length) {
    for (const match of cleaned.match(/\{[^{}]*"question"[^{}]*\}/g) || []) {
      try { pushCandidate(JSON.parse(match)); } catch (_) { /* skip invalid block */ }
    }
  }
  return items;
}

examPrepRouter.get('/questions', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const filter = { ...cf };
  if (req.query.subject) filter.subject = String(req.query.subject);
  if (req.query.difficulty) filter.difficulty = String(req.query.difficulty);
  const { skip, limit } = paginationParams(req.query, { defaultSize: 100, maxSize: 500 });
  const [rows, total] = await Promise.all([
    ExamPrepQuestion.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    ExamPrepQuestion.countDocuments(filter),
  ]);
  const isStaff = STAFF_ROLES.includes(canonicalRole(req.user.role));
  const items = rows.map((q) => (isStaff ? { ...q, id: String(q._id) } : hideAnswerKey(q)));
  return sendList(res, req, items, total, 'questions');
}));

examPrepRouter.post('/questions/upload', authorize(...STAFF_ROLES), (req, res, next) => {
  questionUpload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return sendErr(res, req, 'File is too large (max 10 MB).', 413);
    return sendErr(res, req, err.message || 'Upload failed.', 400);
  });
}, asyncHandler(async (req, res) => {
  const file = req.file;
  if (!file) return sendErr(res, req, 'No file received. Send multipart field "file".', 400);
  const name = String(file.originalname || '').toLowerCase();
  const mime = String(file.mimetype || '').toLowerCase();
  const subjectFallback = String(req.body?.subject || 'General').trim();
  const rawRows = [];
  const sheets = [];

  if (name.endsWith('.json') || mime.includes('json')) {
    try {
      const parsed = JSON.parse(file.buffer.toString('utf8'));
      if (Array.isArray(parsed)) rawRows.push(...parsed);
    } catch (_) {
      return sendErr(res, req, 'Invalid JSON question file.', 400);
    }
  } else if (name.endsWith('.xlsx') || name.endsWith('.xlsm') || name.endsWith('.xls') || mime.includes('sheet')) {
    try {
      const parsedBook = await readWorkbookSheets(file.buffer, 500);
      for (const sheet of parsedBook.sheets) {
        sheets.push(sheet.name);
        rawRows.push(...sheet.rows);
      }
    } catch (sheetErr) {
      return sendErr(res, req, sheetErr.message || 'Unable to parse spreadsheet file.', 400);
    }
  } else if (name.endsWith('.csv') || name.endsWith('.txt') || mime.includes('csv') || mime.includes('text')) {
    const lines = file.buffer.toString('utf8').split(/\r?\n/).filter((l) => l.trim());
    if (lines.length >= 2 && (lines[0].toLowerCase().includes('question') || lines[0].includes(','))) {
      const sep = lines[0].includes('\t') && !lines[0].includes(',') ? '\t' : ',';
      const headers = parseDelimitedRow(lines[0], sep).map((h) => h.toLowerCase());
      for (let i = 1; i < lines.length && i <= 500; i += 1) {
        const vals = parseDelimitedRow(lines[i], sep);
        const obj = {};
        headers.forEach((h, idx) => { obj[h] = vals[idx] ?? ''; });
        rawRows.push(obj);
      }
    } else {
      rawRows.push(...extractQuestionsFromText(file.buffer.toString('utf8'), { subjectFallback }));
    }
  } else {
    return sendErr(res, req, 'Unsupported file type. Use .xlsx, .csv, .txt or .json.', 400);
  }

  const collegeId = oid(req.collegeId || req.user.collegeId);
  const errors = [];
  const docs = [];
  rawRows.slice(0, 500).forEach((row, idx) => {
    const mapped = normalizeQuestionCandidate({
      question: row.question || row.Question || row.prompt,
      options: Array.isArray(row.options) ? row.options : undefined,
      optionA: row.optionA || row.optiona || row.option_a || row.a || row.A,
      optionB: row.optionB || row.optionb || row.option_b || row.b || row.B,
      optionC: row.optionC || row.optionc || row.option_c || row.c || row.C,
      optionD: row.optionD || row.optiond || row.option_d || row.d || row.D,
      correctIndex: row.correctIndex ?? row.correctindex ?? row.correct_index ?? row.answer ?? row.Answer,
      explanation: row.explanation || row.Explanation || '',
      subject: row.subject || row.Subject || subjectFallback,
      topic: row.topic || row.Topic || 'Core',
      difficulty: row.difficulty || row.Difficulty || 'medium',
    }, { subjectFallback });
    if (!mapped) errors.push({ row: idx + 1, reason: 'Missing question or fewer than 2 options' });
    else docs.push({ ...mapped, collegeId, createdBy: req.user._id, tags: ['import'] });
  });

  if (!docs.length) return sendErr(res, req, 'No valid questions found in uploaded file.', 400);
  const insertedDocs = await ExamPrepQuestion.insertMany(docs);
  return res.status(201).json({
    inserted: insertedDocs.length,
    skipped: errors.length,
    errors,
    sheets,
    unused_sheets: [],
    truncated: rawRows.length > 500,
  });
}));

examPrepRouter.post('/generate-ai', authorize(...STAFF_ROLES), asyncHandler(async (req, res) => {
  const { subject, topic, difficulty = 'medium', save = false, education_level = 'college' } = req.body || {};
  if (!subject) return sendErr(res, req, 'subject is required.', 400);
  const count = Math.min(Math.max(parseInt(req.body?.count, 10) || 5, 1), 20);
  const topicLabel = topic || subject;
  const prompt = `Generate ${count} MCQ questions on ${topicLabel} (${subject}), difficulty ${difficulty}, education_level ${education_level}. Return one JSON object per line: {"question":"...","options":["A","B","C","D"],"answer":0,"explanation":"...","difficulty":"${difficulty}"}`;
  const aiResp = await askAI(prompt, 'You are an expert academic MCQ author. Output valid JSON lines only.');
  let parsed = extractQuestionsFromText(aiResp, { subjectFallback: subject, topicFallback: topicLabel, difficultyFallback: difficulty });
  if (!parsed.length) {
    parsed = Array.from({ length: count }, (_, i) => ({
      question: `${subject} (${topicLabel}) — Practice Question ${i + 1}: Which concept best applies?`,
      options: [
        `Core principle of ${topicLabel}`,
        `Unrelated heuristic ${i + 1}`,
        `Deprecated shortcut ${i + 1}`,
        `None of the listed statements`,
      ],
      correctIndex: 0,
      explanation: `Applies fundamental ${topicLabel} principles in ${subject}.`,
      subject: String(subject),
      topic: String(topicLabel),
      difficulty: ['easy', 'medium', 'hard'].includes(difficulty) ? difficulty : 'medium',
    }));
  }
  const sliced = parsed.slice(0, count);
  let savedIds = [];
  if (save) {
    const collegeId = oid(req.collegeId || req.user.collegeId);
    const created = await ExamPrepQuestion.insertMany(sliced.map((q) => ({
      ...q,
      collegeId,
      createdBy: req.user._id,
      tags: ['ai-generated'],
    })));
    savedIds = created.map((d) => String(d._id));
  }
  return res.json({
    questions: sliced.map((q) => ({
      question: q.question,
      options: q.options,
      answer: q.correctIndex,
      correctIndex: q.correctIndex,
      explanation: q.explanation,
      difficulty: q.difficulty,
      subject: q.subject,
      education_level,
    })),
    saved: Boolean(save),
    saved_ids: savedIds,
    source: aiResp ? 'ai' : 'template',
  });
}));

examPrepRouter.post('/extract-image', authorize(...STAFF_ROLES), asyncHandler(async (req, res) => {
  const { image_base64, ocr_text, subject = 'General' } = req.body || {};
  if (!image_base64 && !ocr_text) return sendErr(res, req, 'image_base64 or ocr_text is required.', 400);
  let extracted = [];
  if (ocr_text) {
    const aiResp = await askAI(
      `Extract MCQ questions from this text as JSON lines {"question":"...","options":["A","B","C","D"],"answer":0,"explanation":"..."}:\n${String(ocr_text).slice(0, 6000)}`,
      'Extract multiple choice questions faithfully.'
    );
    extracted = extractQuestionsFromText(aiResp, { subjectFallback: subject });
    if (!extracted.length) {
      extracted = extractQuestionsFromText(ocr_text, { subjectFallback: subject });
    }
    if (!extracted.length) {
      const blocks = String(ocr_text).split(/\n{2,}/).map((b) => b.trim()).filter(Boolean).slice(0, 10);
      for (const blk of blocks) {
        const lines = blk.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (lines.length >= 3) {
          extracted.push({
            question: lines[0].replace(/^\d+[.)]\s*/, ''),
            options: lines.slice(1, 5).map((o) => o.replace(/^[A-Da-d1-4][.)]\s*/, '')),
            correctIndex: 0,
            explanation: 'Extracted from provided question text.',
            subject,
            topic: 'Extracted',
            difficulty: 'medium',
          });
        }
      }
    }
  }
  if (!extracted.length && image_base64) {
    const aiImgResp = await askAI(
      `Summarize any visible MCQ items for subject ${subject} if decodable from base64 metadata, else return empty.`,
      'Question extractor'
    );
    extracted = extractQuestionsFromText(aiImgResp, { subjectFallback: subject });
    if (!extracted.length) {
      return sendErr(res, req, 'No readable questions found in image payload; supply ocr_text to parse.', 422);
    }
  }
  return res.json({
    questions: extracted.map((q) => ({
      question: q.question,
      options: q.options,
      answer: q.correctIndex,
      correctIndex: q.correctIndex,
      explanation: q.explanation,
      difficulty: q.difficulty,
      subject: q.subject,
    })),
    extracted_count: extracted.length,
    source: ocr_text ? 'ocr_text' : 'vision',
  });
}));

examPrepRouter.get('/questions/stats', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const rows = await ExamPrepQuestion.find(cf).select('subject difficulty').lean();
  const bySubject = {};
  const byDifficulty = { easy: 0, medium: 0, hard: 0 };
  for (const r of rows) {
    bySubject[r.subject || 'General'] = (bySubject[r.subject || 'General'] || 0) + 1;
    if (byDifficulty[r.difficulty] !== undefined) byDifficulty[r.difficulty] += 1;
  }
  return res.json({ total: rows.length, bySubject, byDifficulty });
}));

examPrepRouter.post('/questions', authorize(...STAFF_ROLES), asyncHandler(async (req, res) => {
  const { question, options, correctIndex, explanation, subject, topic, difficulty } = req.body || {};
  if (!question || !Array.isArray(options) || options.length < 2) {
    return sendErr(res, req, 'question and at least 2 options required.', 400);
  }
  const idx = Number(correctIndex ?? 0);
  if (!Number.isInteger(idx) || idx < 0 || idx >= options.length) {
    return sendErr(res, req, 'correctIndex out of options bounds.', 400);
  }
  const doc = await ExamPrepQuestion.create({
    collegeId: oid(req.collegeId || req.user.collegeId),
    createdBy: req.user._id,
    question: String(question).trim(),
    options: options.map(String),
    correctIndex: idx,
    explanation: String(explanation || ''),
    subject: subject || 'General',
    topic: topic || 'Core',
    difficulty: ['easy', 'medium', 'hard'].includes(difficulty) ? difficulty : 'medium',
  });
  return res.status(201).json({ ...doc.toObject(), id: String(doc._id) });
}));

examPrepRouter.post('/questions/bulk', authorize(...STAFF_ROLES), asyncHandler(async (req, res) => {
  const list = Array.isArray(req.body?.questions) ? req.body.questions.slice(0, 500) : [];
  let inserted = 0;
  for (const q of list) {
    if (!q?.question || !Array.isArray(q.options) || q.options.length < 2) continue;
    await ExamPrepQuestion.create({
      collegeId: oid(req.collegeId || req.user.collegeId),
      createdBy: req.user._id,
      question: String(q.question),
      options: q.options.map(String),
      correctIndex: Math.min(Math.max(Number(q.correctIndex ?? q.answer ?? 0), 0), q.options.length - 1),
      explanation: String(q.explanation || ''),
      subject: q.subject || 'General',
      difficulty: ['easy', 'medium', 'hard'].includes(q.difficulty) ? q.difficulty : 'medium',
    });
    inserted += 1;
  }
  return res.status(201).json({ inserted, skipped: list.length - inserted, errors: [] });
}));

examPrepRouter.patch('/questions/:id', authorize(...STAFF_ROLES), asyncHandler(async (req, res) => {
  const qid = oid(req.params.id);
  const q = qid ? await ExamPrepQuestion.findOne({ _id: qid, ...collegeFilter(req) }) : null;
  if (!q) return sendErr(res, req, 'Question not found.', 404);
  const b = req.body || {};
  if (b.question !== undefined) q.question = String(b.question).trim();
  if (Array.isArray(b.options) && b.options.length >= 2) q.options = b.options.map(String);
  if (b.correctIndex !== undefined || b.answer !== undefined) {
    const idx = Number(b.correctIndex ?? b.answer);
    if (!Number.isInteger(idx) || idx < 0 || idx >= q.options.length) {
      return sendErr(res, req, 'correctIndex out of options bounds.', 400);
    }
    q.correctIndex = idx;
  }
  if (b.explanation !== undefined) q.explanation = String(b.explanation);
  if (b.subject !== undefined) q.subject = String(b.subject);
  if (b.topic !== undefined) q.topic = String(b.topic);
  if (['easy', 'medium', 'hard'].includes(b.difficulty)) q.difficulty = b.difficulty;
  await q.save();
  return res.json({ ...q.toObject(), id: String(q._id) });
}));

examPrepRouter.delete('/questions/:id', authorize(...STAFF_ROLES), asyncHandler(async (req, res) => {
  const qid = oid(req.params.id);
  const del = qid ? await ExamPrepQuestion.deleteOne({ _id: qid, ...collegeFilter(req) }) : { deletedCount: 0 };
  if (!del.deletedCount) return sendErr(res, req, 'Question not found.', 404);
  return res.json({ ok: true });
}));

examPrepRouter.get('/recommendations', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const attempts = await ExamPrepAttempt.find({ userId: req.user._id, status: 'submitted', ...cf }).sort({ createdAt: -1 }).limit(20).lean();
  const recommendations = [];
  if (!attempts.length) {
    recommendations.push({ type: 'start', priority: 'high', title: 'Start Your First Practice Session', body: 'Complete a short 10-question practice set to benchmark weak topics.', action: 'practice' });
  } else {
    const avg = Math.round(attempts.reduce((s, a) => s + Number(a.scorePercent || 0), 0) / attempts.length);
    if (avg < 70) {
      recommendations.push({ type: 'improve', priority: 'high', title: 'Focus on Core Concepts', body: `Recent quiz average is ${avg}%. Revise bookmarked explanations and retry practice sets.`, action: 'practice' });
    } else {
      recommendations.push({ type: 'advance', priority: 'medium', title: 'Challenge Hard Difficulty', body: `Strong ${avg}% quiz average. Switch practice difficulty to hard to sharpen speed.`, action: 'quiz' });
    }
  }
  return res.json({ recommendations });
}));

examPrepRouter.post('/quizzes', authorize(...STAFF_ROLES), asyncHandler(async (req, res) => {
  const {
    title, description, subject, topic, questionIds = [], question_ids,
    durationMinutes, duration_minutes, passScore, pass_score, maxAttempts, max_attempts,
    isPublished, isPractice, is_practice, shuffleQuestions, shuffle_questions,
    shuffleOptions, shuffle_options, education_level, difficulty, status,
  } = req.body || {};
  if (!title) return sendErr(res, req, 'Quiz title is required.', 400);
  const rawIds = Array.isArray(question_ids) ? question_ids : questionIds;
  const qOids = (rawIds || []).map(oid).filter(Boolean);
  const resolvedStatus = status || (isPublished === false ? 'draft' : 'published');
  const doc = await ExamPrepQuiz.create({
    collegeId: oid(req.collegeId || req.user.collegeId),
    createdBy: req.user._id,
    createdByName: req.user.name || '',
    title: String(title).trim(),
    description: description || '',
    subject: subject || 'General',
    topic: topic || '',
    educationLevel: ['school', 'college', 'competitive'].includes(education_level) ? education_level : 'college',
    difficulty: difficulty || 'mixed',
    questionIds: qOids,
    durationMinutes: Number(durationMinutes ?? duration_minutes ?? 30),
    passScore: Number(passScore ?? pass_score ?? 60),
    totalMarks: Math.max(qOids.length, 1),
    maxAttempts: Number(maxAttempts ?? max_attempts ?? 3),
    isPublished: resolvedStatus === 'published',
    isPractice: Boolean(isPractice ?? is_practice),
    shuffleQuestions: shuffleQuestions !== undefined ? Boolean(shuffleQuestions) : shuffle_questions !== false,
    shuffleOptions: shuffleOptions !== undefined ? Boolean(shuffleOptions) : shuffle_options !== false,
    status: resolvedStatus,
  });
  return res.status(201).json(serializeExamQuiz(doc.toObject()));
}));

examPrepRouter.get('/quizzes', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const isStaff = STAFF_ROLES.includes(canonicalRole(req.user.role));
  const filter = isStaff ? { ...cf } : { ...cf, isPublished: true };
  const quizzes = await ExamPrepQuiz.find(filter).sort({ createdAt: -1 }).limit(100).lean();
  return res.json(quizzes.map(serializeExamQuiz));
}));

examPrepRouter.get('/quizzes/:id', asyncHandler(async (req, res) => {
  const qid = oid(req.params.id);
  const quiz = qid ? await ExamPrepQuiz.findOne({ _id: qid, ...collegeFilter(req) }).lean() : null;
  if (!quiz) return sendErr(res, req, 'Quiz not found.', 404);
  if (!quiz.isPublished && !STAFF_ROLES.includes(canonicalRole(req.user.role))) {
    return sendErr(res, req, 'Quiz not found.', 404);
  }
  return res.json(serializeExamQuiz(quiz));
}));

const updateExamQuizHandler = asyncHandler(async (req, res) => {
  const qid = oid(req.params.id);
  const quiz = qid ? await ExamPrepQuiz.findOne({ _id: qid, ...collegeFilter(req) }) : null;
  if (!quiz) return sendErr(res, req, 'Quiz not found.', 404);
  const b = req.body || {};
  if (b.title !== undefined) quiz.title = String(b.title).trim();
  if (b.description !== undefined) quiz.description = String(b.description).trim();
  if (b.subject !== undefined) quiz.subject = String(b.subject).trim();
  if (b.topic !== undefined) quiz.topic = String(b.topic).trim();
  if (b.difficulty !== undefined) quiz.difficulty = String(b.difficulty);
  if (b.education_level !== undefined) quiz.educationLevel = b.education_level;
  if (b.durationMinutes !== undefined || b.duration_minutes !== undefined) quiz.durationMinutes = Number(b.durationMinutes ?? b.duration_minutes);
  if (b.passScore !== undefined || b.pass_score !== undefined) quiz.passScore = Number(b.passScore ?? b.pass_score);
  if (b.maxAttempts !== undefined || b.max_attempts !== undefined) quiz.maxAttempts = Number(b.maxAttempts ?? b.max_attempts);
  if (b.isPractice !== undefined || b.is_practice !== undefined) quiz.isPractice = Boolean(b.isPractice ?? b.is_practice);
  if (b.shuffleQuestions !== undefined || b.shuffle_questions !== undefined) quiz.shuffleQuestions = Boolean(b.shuffleQuestions ?? b.shuffle_questions);
  if (b.shuffleOptions !== undefined || b.shuffle_options !== undefined) quiz.shuffleOptions = Boolean(b.shuffleOptions ?? b.shuffle_options);
  if (b.status !== undefined) {
    quiz.status = b.status;
    quiz.isPublished = b.status === 'published' || b.status === 'scheduled';
  }
  if (b.isPublished !== undefined) quiz.isPublished = Boolean(b.isPublished);
  const rawIds = b.question_ids ?? b.questionIds;
  if (Array.isArray(rawIds)) {
    quiz.questionIds = rawIds.map(oid).filter(Boolean);
    quiz.totalMarks = Math.max(quiz.questionIds.length, 1);
  }
  await quiz.save();
  return res.json(serializeExamQuiz(quiz.toObject()));
});

examPrepRouter.patch('/quizzes/:id', authorize(...STAFF_ROLES), updateExamQuizHandler);
examPrepRouter.put('/quizzes/:id', authorize(...STAFF_ROLES), updateExamQuizHandler);

examPrepRouter.delete('/quizzes/:id', authorize(...STAFF_ROLES), asyncHandler(async (req, res) => {
  const qid = oid(req.params.id);
  const del = qid ? await ExamPrepQuiz.deleteOne({ _id: qid, ...collegeFilter(req) }) : { deletedCount: 0 };
  if (!del.deletedCount) return sendErr(res, req, 'Quiz not found.', 404);
  return res.json({ ok: true });
}));

examPrepRouter.post('/quizzes/:id/schedule', authorize(...STAFF_ROLES), asyncHandler(async (req, res) => {
  const qid = oid(req.params.id);
  const quiz = qid ? await ExamPrepQuiz.findOne({ _id: qid, ...collegeFilter(req) }) : null;
  if (!quiz) return sendErr(res, req, 'Quiz not found.', 404);
  const b = req.body || {};
  const start = b.window_start || b.scheduledStart || b.startAt || null;
  const end = b.window_end || b.scheduledEnd || b.endAt || null;
  if (start && end && new Date(end) <= new Date(start)) {
    return sendErr(res, req, 'window_end must be after window_start.', 400);
  }
  if (start) { quiz.windowStart = start; quiz.scheduledStart = start; quiz.startAt = start; }
  if (end) { quiz.windowEnd = end; quiz.scheduledEnd = end; quiz.endAt = end; }
  quiz.status = b.status || 'published';
  quiz.isPublished = quiz.status === 'published' || quiz.status === 'scheduled';
  await quiz.save();
  return res.json(serializeExamQuiz(quiz.toObject()));
}));

examPrepRouter.get('/quizzes/:id/analytics', authorize(...STAFF_ROLES), asyncHandler(async (req, res) => {
  const qid = oid(req.params.id);
  const quiz = qid ? await ExamPrepQuiz.findOne({ _id: qid, ...collegeFilter(req) }).lean() : null;
  if (!quiz) return sendErr(res, req, 'Quiz not found.', 404);
  const attempts = await ExamPrepAttempt.find({ quizId: qid, status: 'submitted', ...collegeFilter(req) }).lean();
  const total = attempts.length;
  const passMark = quiz.passScore ?? 60;
  const isPassed = (a) => (a.passed !== undefined ? Boolean(a.passed) : Number(a.scorePercent || 0) >= passMark);
  const passed = attempts.filter(isPassed).length;
  const scores = attempts.map((a) => Number(a.scorePercent || 0));
  const avg = total ? Math.round(scores.reduce((s, v) => s + v, 0) / total) : 0;
  const buckets = [0, 20, 40, 60, 80, 100];
  const distribution = buckets.slice(0, -1).map((low, i) => ({
    range: `${low}-${buckets[i + 1]}`,
    count: scores.filter((s) => s >= low && (i === buckets.length - 2 ? s <= buckets[i + 1] : s < buckets[i + 1])).length,
  }));
  const ranked = [...attempts].sort((a, b) => Number(b.scorePercent || 0) - Number(a.scorePercent || 0));
  return res.json({
    quiz: serializeExamQuiz(quiz),
    stats: {
      total_attempts: total,
      passed,
      failed: total - passed,
      pass_rate: total ? Math.round((passed / total) * 100) : 0,
      average_score: avg,
      highest_score: total ? Math.max(...scores) : 0,
      lowest_score: total ? Math.min(...scores) : 0,
    },
    distribution,
    top_students: ranked.slice(0, 10).map((a, i) => ({
      rank: i + 1,
      student_name: a.studentName || '',
      student_id: String(a.userId),
      score: a.scorePercent || 0,
      passed: isPassed(a),
      submitted_at: a.submittedAt,
    })),
    attempts: ranked.slice(0, 100).map((a) => ({
      attempt_id: String(a._id),
      student_name: a.studentName || '',
      student_id: String(a.userId),
      score: a.scorePercent || 0,
      correct: a.correctCount ?? a.score ?? 0,
      total: a.maxScore || 0,
      passed: isPassed(a),
      time_taken_seconds: a.timeTakenSeconds || 0,
      submitted_at: a.submittedAt,
    })),
  });
}));

examPrepRouter.post('/quizzes/:id/start', asyncHandler(async (req, res) => {
  const qid = oid(req.params.id);
  const quiz = qid ? await ExamPrepQuiz.findOne({ _id: qid, ...collegeFilter(req) }).lean() : null;
  if (!quiz) return sendErr(res, req, 'Quiz not found.', 404);
  if (!quiz.isPublished && !STAFF_ROLES.includes(canonicalRole(req.user.role))) {
    return sendErr(res, req, 'Quiz is not published.', 403);
  }
  const prevCount = await ExamPrepAttempt.countDocuments({ quizId: qid, userId: req.user._id });
  if (prevCount >= (quiz.maxAttempts || 3)) return sendErr(res, req, 'Maximum attempts reached.', 400);

  const questions = await ExamPrepQuestion.find({ _id: { $in: quiz.questionIds }, ...collegeFilter(req) }).lean();
  const attempt = await ExamPrepAttempt.create({
    collegeId: quiz.collegeId,
    quizId: quiz._id,
    userId: req.user._id,
    studentName: req.user.name || '',
    mode: quiz.isPractice ? 'practice' : 'quiz',
    questionOrder: questions.map((q) => q._id),
    status: 'in_progress',
    maxScore: questions.length,
    expiresAt: new Date(Date.now() + (quiz.durationMinutes || 30) * 60000).toISOString(),
  });
  return res.status(201).json({
    attemptId: String(attempt._id),
    attempt_id: String(attempt._id),
    quizId: String(quiz._id),
    quiz: serializeExamQuiz(quiz),
    started_at: attempt.startedAt,
    expiresAt: attempt.expiresAt,
    expires_at: attempt.expiresAt,
    seconds_remaining: (quiz.durationMinutes || 30) * 60,
    answers: {},
    is_practice: Boolean(quiz.isPractice),
    questions: questions.map((q, i) => hideAnswerKey(q, i)),
  });
}));

examPrepRouter.post('/attempts/:aid/answer', asyncHandler(async (req, res) => {
  const aid = oid(req.params.aid);
  const attempt = aid ? await ExamPrepAttempt.findOne({ _id: aid, userId: req.user._id, ...collegeFilter(req) }) : null;
  if (!attempt) return sendErr(res, req, 'Attempt not found.', 404);
  if (attempt.status !== 'in_progress') return sendErr(res, req, 'Attempt is already closed.', 400);

  const b = req.body || {};
  let resolvedQid = oid(b.questionId || b.question_id);
  const qIdx = b.index !== undefined ? Number(b.index) : null;
  if (!resolvedQid && Number.isInteger(qIdx) && qIdx >= 0 && qIdx < (attempt.questionOrder || []).length) {
    resolvedQid = attempt.questionOrder[qIdx];
  }
  const q = resolvedQid ? await ExamPrepQuestion.findById(resolvedQid).select('options').lean() : null;
  if (!q) return sendErr(res, req, 'Question not found.', 404);
  const idx = Number(b.selectedIndex ?? b.optionIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= (q.options || []).length) {
    return sendErr(res, req, 'Invalid option index.', 400);
  }
  const nextAnswers = { ...(attempt.answers || {}), [String(q._id)]: idx };
  const orderIdx = (attempt.questionOrder || []).findIndex((id) => String(id) === String(q._id));
  if (orderIdx >= 0) nextAnswers[String(orderIdx)] = idx;
  attempt.answers = nextAnswers;
  attempt.markModified('answers');
  await attempt.save();
  return res.json({ ok: true, saved: Object.keys(nextAnswers).length });
}));

examPrepRouter.post('/attempts/:aid/submit', asyncHandler(async (req, res) => {
  const aid = oid(req.params.aid);
  const attempt = aid ? await ExamPrepAttempt.findOne({ _id: aid, userId: req.user._id, ...collegeFilter(req) }) : null;
  if (!attempt) return sendErr(res, req, 'Attempt not found.', 404);
  if (attempt.status !== 'in_progress') {
    return res.json({
      attemptId: String(attempt._id),
      attempt_id: String(attempt._id),
      score: attempt.score,
      correct: attempt.correctCount ?? attempt.score ?? 0,
      maxScore: attempt.maxScore,
      total: attempt.maxScore,
      scorePercent: attempt.scorePercent,
      score_percent: attempt.scorePercent,
      passed: Boolean(attempt.passed),
      status: attempt.status,
    });
  }

  const quiz = attempt.quizId ? await ExamPrepQuiz.findById(attempt.quizId).lean() : null;
  const fetched = await ExamPrepQuestion.find({ _id: { $in: attempt.questionOrder } }).lean();
  const byId = new Map(fetched.map((q) => [String(q._id), q]));
  const questions = (attempt.questionOrder || []).map((id) => byId.get(String(id))).filter(Boolean);
  let score = 0;
  const breakdown = questions.map((q, i) => {
    const selected = attempt.answers?.[String(q._id)] ?? attempt.answers?.[String(i)];
    const expected = getCorrectIndex(q);
    const correct = selected !== undefined && selected !== null && Number(selected) === expected;
    if (correct) score += 1;
    return {
      index: i,
      questionId: String(q._id),
      question: q.question,
      options: q.options || [],
      difficulty: q.difficulty || 'medium',
      selectedIndex: selected ?? null,
      selected_index: selected ?? null,
      correctIndex: expected,
      correct_index: expected,
      isCorrect: correct,
      correct,
      explanation: q.explanation || '',
    };
  });
  const maxScore = Math.max(questions.length, 1);
  const scorePercent = Math.round((score / maxScore) * 100);
  const passScore = quiz?.passScore ?? 60;
  attempt.score = score;
  attempt.correctCount = score;
  attempt.maxScore = maxScore;
  attempt.scorePercent = scorePercent;
  attempt.passed = scorePercent >= passScore;
  attempt.timeTakenSeconds = attempt.startedAt
    ? Math.max(0, Math.round((Date.now() - new Date(attempt.startedAt).getTime()) / 1000))
    : 0;
  attempt.status = 'submitted';
  attempt.submittedAt = nowIso();
  await attempt.save();
  return res.json({
    attemptId: String(attempt._id),
    attempt_id: String(attempt._id),
    quiz: quiz ? serializeExamQuiz(quiz) : null,
    score,
    correct: score,
    maxScore,
    total: maxScore,
    scorePercent,
    score_percent: scorePercent,
    passed: attempt.passed,
    time_taken_seconds: attempt.timeTakenSeconds,
    submitted_at: attempt.submittedAt,
    status: 'submitted',
    breakdown,
  });
}));

examPrepRouter.get('/attempts/:aid', asyncHandler(async (req, res) => {
  const aid = oid(req.params.aid);
  const attempt = aid ? await ExamPrepAttempt.findOne({ _id: aid, userId: req.user._id, ...collegeFilter(req) }).lean() : null;
  if (!attempt) return sendErr(res, req, 'Attempt not found.', 404);
  const quiz = attempt.quizId ? await ExamPrepQuiz.findById(attempt.quizId).lean() : null;
  const fetched = await ExamPrepQuestion.find({ _id: { $in: attempt.questionOrder || [] } }).lean();
  const byId = new Map(fetched.map((q) => [String(q._id), q]));
  const ordered = (attempt.questionOrder || []).map((id) => byId.get(String(id))).filter(Boolean);

  if (attempt.status === 'submitted' || attempt.status === 'expired') {
    const breakdown = ordered.map((q, i) => {
      const selected = attempt.answers?.[String(q._id)] ?? attempt.answers?.[String(i)] ?? null;
      const expected = getCorrectIndex(q);
      return {
        index: i,
        question: q.question,
        options: q.options || [],
        difficulty: q.difficulty || 'medium',
        correct_index: expected,
        selected_index: selected,
        correct: selected !== null && Number(selected) === expected,
        explanation: q.explanation || '',
      };
    });
    return res.json({
      attempt_id: String(attempt._id),
      attemptId: String(attempt._id),
      quiz: quiz ? serializeExamQuiz(quiz) : null,
      score_percent: attempt.scorePercent || 0,
      scorePercent: attempt.scorePercent || 0,
      correct: attempt.correctCount ?? attempt.score ?? 0,
      total: ordered.length,
      passed: Boolean(attempt.passed),
      time_taken_seconds: attempt.timeTakenSeconds || 0,
      submitted_at: attempt.submittedAt,
      expired: attempt.status === 'expired',
      breakdown,
    });
  }

  return res.json({
    attempt_id: String(attempt._id),
    attemptId: String(attempt._id),
    quiz: quiz ? serializeExamQuiz(quiz) : null,
    started_at: attempt.startedAt,
    expires_at: attempt.expiresAt,
    seconds_remaining: attempt.expiresAt
      ? Math.max(0, Math.round((new Date(attempt.expiresAt).getTime() - Date.now()) / 1000))
      : null,
    answers: attempt.answers || {},
    is_practice: attempt.mode === 'practice' || Boolean(quiz?.isPractice),
    questions: ordered.map((q, i) => hideAnswerKey(q, i)),
  });
}));

examPrepRouter.post('/practice/start', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const { subject, topic, difficulty, count = 10 } = req.body || {};
  const filter = { ...cf };
  if (subject) filter.subject = String(subject);
  if (topic) filter.topic = String(topic);
  if (difficulty && difficulty !== 'mixed') filter.difficulty = String(difficulty);
  const take = Math.min(Math.max(parseInt(count, 10) || 10, 1), 50);
  let questions = await ExamPrepQuestion.find(filter).limit(take).lean();
  if (!questions.length && (subject || topic)) {
    questions = await ExamPrepQuestion.find(cf).limit(take).lean();
  }
  if (!questions.length) {
    return sendErr(res, req, 'No questions found for practice. Ask your faculty to add questions.', 404);
  }
  const session = await ExamPrepPracticeSession.create({
    collegeId: oid(req.collegeId || req.user.collegeId),
    studentId: req.user._id,
    studentName: req.user.name || '',
    subject: subject || null,
    topic: topic || null,
    questionIds: questions.map((q) => q._id),
    totalQuestions: questions.length,
    answers: {},
    status: 'in_progress',
  });
  return res.status(201).json({
    session_id: String(session._id),
    total_questions: questions.length,
    questions: questions.map((q, i) => hideAnswerKey(q, i)),
  });
}));

examPrepRouter.get('/practice/:sid', asyncHandler(async (req, res) => {
  const sid = oid(req.params.sid);
  const session = sid ? await ExamPrepPracticeSession.findOne({ _id: sid, studentId: { $in: bothForms([req.user._id]) }, ...collegeFilter(req) }).lean() : null;
  if (!session) return sendErr(res, req, 'Practice session not found.', 404);
  const fetched = await ExamPrepQuestion.find({ _id: { $in: session.questionIds || [] } }).lean();
  const byId = new Map(fetched.map((q) => [String(q._id), q]));
  const questions = (session.questionIds || []).map((id) => byId.get(String(id))).filter(Boolean);
  const answers = session.answers || {};

  if (session.status === 'completed') {
    return res.json({
      session_id: String(session._id),
      status: 'completed',
      score_percent: session.scorePercent ?? 0,
      correct: session.correctCount ?? 0,
      total: questions.length,
      answers,
      completed_at: session.completedAt,
      breakdown: questions.map((q, i) => {
        const expected = getCorrectIndex(q);
        const selected = answers[i] ?? answers[String(i)] ?? null;
        return {
          index: i,
          question: q.question,
          options: q.options || [],
          correct_index: expected,
          selected_index: selected,
          correct: selected !== null && Number(selected) === expected,
          explanation: q.explanation || '',
        };
      }),
    });
  }

  return res.json({
    session_id: String(session._id),
    status: session.status,
    subject: session.subject || null,
    topic: session.topic || null,
    started_at: session.startedAt,
    answers,
    total_questions: questions.length,
    questions: questions.map((q, i) => hideAnswerKey(q, i)),
  });
}));

examPrepRouter.post('/practice/:sid/answer', asyncHandler(async (req, res) => {
  const sid = oid(req.params.sid);
  const session = sid ? await ExamPrepPracticeSession.findOne({ _id: sid, studentId: { $in: bothForms([req.user._id]) }, ...collegeFilter(req) }) : null;
  if (!session) return sendErr(res, req, 'Practice session not found.', 404);
  if (session.status === 'completed') return sendErr(res, req, 'Session already completed.', 409);

  const index = Number(req.body?.index);
  const optionIndex = Number(req.body?.optionIndex);
  if (!Number.isInteger(index) || index < 0 || index >= session.totalQuestions) {
    return sendErr(res, req, 'Invalid question index.', 400);
  }
  if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex > 9) {
    return sendErr(res, req, 'Invalid option index.', 400);
  }
  session.answers = { ...(session.answers || {}), [String(index)]: optionIndex };
  session.lastAnsweredAt = nowIso();
  session.markModified('answers');
  await session.save();

  const q = await ExamPrepQuestion.findById(session.questionIds[index]).lean();
  if (!q) return res.json({ success: true, index, optionIndex });
  const expected = getCorrectIndex(q);
  return res.json({
    success: true,
    index,
    optionIndex,
    correct: optionIndex === expected,
    correct_index: expected,
    correct_option: (q.options || [])[expected] || '',
    explanation: q.explanation || 'No explanation available.',
  });
}));

examPrepRouter.post('/practice/:sid/submit', asyncHandler(async (req, res) => {
  const sid = oid(req.params.sid);
  const session = sid ? await ExamPrepPracticeSession.findOne({ _id: sid, studentId: { $in: bothForms([req.user._id]) }, ...collegeFilter(req) }) : null;
  if (!session) return sendErr(res, req, 'Practice session not found.', 404);
  const fetched = await ExamPrepQuestion.find({ _id: { $in: session.questionIds || [] } }).lean();
  const byId = new Map(fetched.map((q) => [String(q._id), q]));
  const questions = (session.questionIds || []).map((id) => byId.get(String(id))).filter(Boolean);
  const answers = session.answers || {};
  const breakdown = questions.map((q, i) => {
    const expected = getCorrectIndex(q);
    const selected = answers[i] ?? answers[String(i)] ?? null;
    return {
      index: i,
      question: q.question,
      options: q.options || [],
      correct_index: expected,
      selected_index: selected,
      correct: selected !== null && Number(selected) === expected,
      explanation: q.explanation || '',
    };
  });
  const correctCount = breakdown.filter((b) => b.correct).length;
  const scorePercent = questions.length ? Math.round((correctCount / questions.length) * 100) : 0;
  session.status = 'completed';
  session.correctCount = correctCount;
  session.scorePercent = scorePercent;
  session.completedAt = nowIso();
  await session.save();
  return res.json({
    session_id: String(session._id),
    score_percent: scorePercent,
    correct: correctCount,
    total: questions.length,
    breakdown,
  });
}));

examPrepRouter.get('/my-attempts', asyncHandler(async (req, res) => {
  const rows = await ExamPrepAttempt.find({ userId: req.user._id, ...collegeFilter(req) }).sort({ createdAt: -1 }).limit(100).lean();
  return res.json(rows.map((a) => ({ ...a, id: String(a._id) })));
}));

examPrepRouter.get('/bookmarks', asyncHandler(async (req, res) => {
  const rows = await ExamPrepBookmark.find({ userId: req.user._id, ...collegeFilter(req) }).lean();
  const qs = await ExamPrepQuestion.find({ _id: { $in: rows.map((r) => r.questionId) } }).lean();
  return res.json(qs.map(hideAnswerKey));
}));

examPrepRouter.post('/bookmarks', asyncHandler(async (req, res) => {
  const qid = oid(req.body?.questionId);
  if (!qid) return sendErr(res, req, 'questionId required.', 400);
  await ExamPrepBookmark.updateOne(
    { userId: req.user._id, questionId: qid },
    { $setOnInsert: { collegeId: oid(req.collegeId || req.user.collegeId), userId: req.user._id, questionId: qid } },
    { upsert: true }
  );
  return res.status(201).json({ ok: true });
}));

examPrepRouter.delete('/bookmarks/:qid', asyncHandler(async (req, res) => {
  const qid = oid(req.params.qid);
  await ExamPrepBookmark.deleteOne({ userId: req.user._id, questionId: qid });
  return res.json({ ok: true });
}));

examPrepRouter.get('/dashboard', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const [attempts, totalQuestions, totalQuizzes] = await Promise.all([
    ExamPrepAttempt.find({ userId: req.user._id, status: 'submitted', ...cf }).lean(),
    ExamPrepQuestion.countDocuments(cf),
    ExamPrepQuiz.countDocuments({ ...cf, isPublished: true }),
  ]);
  const avgScore = attempts.length ? Math.round(attempts.reduce((s, a) => s + (a.scorePercent || 0), 0) / attempts.length) : 0;
  return res.json({ attempts_count: attempts.length, average_score: avgScore, total_questions: totalQuestions, available_quizzes: totalQuizzes });
}));

// ── 3. Skills & Career Paths Router (/api/skills) ────────────────────────────
const skillsRouter = express.Router();
skillsRouter.use(protect, requireCollegeAccess);

skillsRouter.get('/catalog', (_req, res) => res.json({ skills: SKILL_CATALOG, careers: CAREER_TRACKS }));

skillsRouter.get('/profile', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const targetId = STAFF_ROLES.includes(canonicalRole(req.user.role)) && req.query.studentId ? oid(req.query.studentId) : req.user._id;
  const [skills, certs, projects, endorsements] = await Promise.all([
    StudentSkill.find({ studentId: { $in: bothForms([targetId]) }, ...cf }).lean(),
    StudentCertification.find({ studentId: { $in: bothForms([targetId]) }, ...cf }).lean(),
    StudentProject.find({ studentId: { $in: bothForms([targetId]) }, ...cf }).lean(),
    SkillEndorsement.find({ studentId: { $in: bothForms([targetId]) }, ...cf }).lean(),
  ]);
  return res.json({
    skills,
    summary: {
      total_skills: skills.length,
      verified_skills: skills.filter((s) => s.verified).length,
      certifications: certs.length,
      projects: projects.length,
      endorsements: endorsements.length,
    },
    certifications: certs,
    projects,
  });
}));

skillsRouter.put('/profile/:skillKey', asyncHandler(async (req, res) => {
  const skillKey = String(req.params.skillKey || '').trim().toLowerCase();
  const score = Math.min(Math.max(Number(req.body?.score ?? 50), 0), 100);
  const doc = await StudentSkill.findOneAndUpdate(
    { studentId: req.user._id, skillKey, collegeId: oid(req.collegeId || req.user.collegeId) },
    { $set: { score, source: 'self' } },
    { upsert: true, new: true }
  );
  return res.json(doc);
}));

skillsRouter.delete('/profile/:skillKey', asyncHandler(async (req, res) => {
  await StudentSkill.deleteOne({ studentId: req.user._id, skillKey: String(req.params.skillKey).toLowerCase(), ...collegeFilter(req) });
  return res.json({ ok: true });
}));

skillsRouter.post('/endorse', authorize(...STAFF_ROLES), asyncHandler(async (req, res) => {
  const { studentId, skillKey, note } = req.body || {};
  const sid = oid(studentId);
  if (!sid || !skillKey) return sendErr(res, req, 'studentId and skillKey required.', 400);
  const cf = collegeFilter(req);
  await SkillEndorsement.create({
    collegeId: oid(req.collegeId || req.user.collegeId),
    studentId: sid,
    skillKey: String(skillKey).toLowerCase(),
    endorsedBy: req.user._id,
    endorsedByName: req.user.name || '',
    endorsedByRole: canonicalRole(req.user.role),
    note: note || '',
  });
  await StudentSkill.findOneAndUpdate(
    { studentId: sid, skillKey: String(skillKey).toLowerCase(), ...cf },
    { $set: { verified: true }, $inc: { endorsementCount: 1, score: 5 }, $setOnInsert: { collegeId: oid(req.collegeId || req.user.collegeId) } },
    { upsert: true }
  );
  return res.status(201).json({ ok: true });
}));

skillsRouter.get('/career-matches', asyncHandler(async (req, res) => {
  const skills = await StudentSkill.find({ studentId: { $in: bothForms([req.user._id]) }, ...collegeFilter(req) }).lean();
  const owned = new Set(skills.map((s) => s.skillKey));
  const matches = CAREER_TRACKS.map((track) => {
    const matched = track.coreSkills.filter((k) => owned.has(k));
    const missing = track.coreSkills.filter((k) => !owned.has(k));
    const score = Math.round((matched.length / Math.max(track.coreSkills.length, 1)) * 100);
    return { ...track, matchScore: score, matchedSkills: matched, missingSkills: missing };
  }).sort((a, b) => b.matchScore - a.matchScore);
  return res.json({ matches });
}));

skillsRouter.get('/certifications', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const targetId = STAFF_ROLES.includes(canonicalRole(req.user.role)) && req.query.studentId ? oid(req.query.studentId) : req.user._id;
  const rows = await StudentCertification.find({ studentId: { $in: bothForms([targetId]) }, ...cf }).sort({ createdAt: -1 }).lean();
  return res.json({ certifications: rows.map((c) => ({ ...c, id: String(c._id) })) });
}));

skillsRouter.post('/certifications', asyncHandler(async (req, res) => {
  const { title, issuer, skillKey, credentialId, credentialUrl, issuedAt, expiresAt } = req.body || {};
  if (!title || !issuer) return sendErr(res, req, 'title and issuer are required.', 400);
  const doc = await StudentCertification.create({
    collegeId: oid(req.collegeId || req.user.collegeId),
    studentId: req.user._id,
    title: String(title).trim(),
    issuer: String(issuer).trim(),
    skillKey: skillKey || null,
    credentialId: credentialId || null,
    credentialUrl: credentialUrl || null,
    issuedAt: issuedAt || nowIso(),
    expiresAt: expiresAt || null,
    source: 'external',
  });
  const io = req.app.get('io');
  if (io) io.to(`user:${req.user._id}`).emit('skills:certifications-changed', { action: 'added', id: String(doc._id) });
  return res.status(201).json({ ...doc.toObject(), id: String(doc._id), studentId: String(req.user._id) });
}));

skillsRouter.delete('/certifications/:id', asyncHandler(async (req, res) => {
  const cid = oid(req.params.id);
  const del = cid ? await StudentCertification.deleteOne({ _id: cid, studentId: { $in: bothForms([req.user._id]) }, ...collegeFilter(req) }) : { deletedCount: 0 };
  if (!del.deletedCount) return sendErr(res, req, 'Certification not found.', 404);
  return res.json({ ok: true, success: true });
}));

skillsRouter.get('/projects', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const targetId = STAFF_ROLES.includes(canonicalRole(req.user.role)) && req.query.studentId ? oid(req.query.studentId) : req.user._id;
  const rows = await StudentProject.find({ studentId: { $in: bothForms([targetId]) }, ...cf }).sort({ createdAt: -1 }).lean();
  return res.json({ projects: rows.map((p) => ({ ...p, id: String(p._id) })) });
}));

skillsRouter.post('/projects', asyncHandler(async (req, res) => {
  const { title, description = '', skills = [], repoUrl, demoUrl } = req.body || {};
  if (!title) return sendErr(res, req, 'title is required.', 400);
  const doc = await StudentProject.create({
    collegeId: oid(req.collegeId || req.user.collegeId),
    studentId: req.user._id,
    title: String(title).trim(),
    description: String(description),
    skills: Array.isArray(skills) ? skills : [],
    repoUrl: repoUrl || null,
    demoUrl: demoUrl || null,
  });
  const io = req.app.get('io');
  if (io) io.to(`user:${req.user._id}`).emit('skills:projects-changed', { action: 'added', id: String(doc._id) });
  return res.status(201).json({ ...doc.toObject(), id: String(doc._id), studentId: String(req.user._id) });
}));

skillsRouter.delete('/projects/:id', asyncHandler(async (req, res) => {
  const pid = oid(req.params.id);
  const del = pid ? await StudentProject.deleteOne({ _id: pid, studentId: { $in: bothForms([req.user._id]) }, ...collegeFilter(req) }) : { deletedCount: 0 };
  if (!del.deletedCount) return sendErr(res, req, 'Project not found.', 404);
  return res.json({ ok: true, success: true });
}));

skillsRouter.get('/career-recommendations', asyncHandler(async (req, res) => {
  const skills = await StudentSkill.find({ studentId: { $in: bothForms([req.user._id]) }, ...collegeFilter(req) }).lean();
  const byKey = new Map(skills.map((s) => [s.skillKey, s]));
  const recommendations = CAREER_TRACKS.map((track) => {
    const core = track.coreSkills || [];
    const matched = core.filter((k) => byKey.has(k));
    const missing = core.filter((k) => !byKey.has(k));
    const avg = matched.length ? Math.round(matched.reduce((sum, k) => sum + Number(byKey.get(k)?.score || 50), 0) / core.length) : 0;
    const readiness = Math.round((matched.length / Math.max(core.length, 1)) * 100);
    return {
      key: track.key,
      title: track.title,
      category: track.category,
      salary_range: track.salaryRange,
      match_score: readiness,
      readiness,
      weighted_score: avg,
      matched_skills: matched,
      missing_skills: missing,
      next_step: missing[0] ? `Build proficiency in ${missing[0]}` : `Practice interviews for ${track.title}`,
    };
  }).sort((a, b) => b.match_score - a.match_score);
  return res.json({ recommendations, top_tracks: recommendations.slice(0, 3) });
}));

// ── 4. Mentorship Android Extension (escapeRegex + College Scoped) ───────────
const mentorshipAndroidRouter = express.Router();

mentorshipAndroidRouter.get('/mentors', asyncHandler(async (req, res, next) => {
  if (req.clientDialect === 'website') return next();
  const cf = collegeFilter(req);
  const filter = { ...cf, isActive: true };
  if (req.query.q) {
    const safeRx = new RegExp(escapeRegex(String(req.query.q)), 'i');
    filter.$or = [{ name: safeRx }, { headline: safeRx }, { company: safeRx }];
  }
  const mentors = await MentorAndroid.find(filter).limit(100).lean();
  return res.json(mentors.map((m) => ({ ...m, id: String(m._id) })));
}));

mentorshipAndroidRouter.post('/mentors', authorize(...STAFF_ROLES), asyncHandler(async (req, res) => {
  const { name, headline, company, expertise = [] } = req.body || {};
  if (!name) return sendErr(res, req, 'Mentor name required.', 400);
  const doc = await MentorAndroid.create({
    collegeId: oid(req.collegeId || req.user.collegeId),
    userId: req.user._id,
    name,
    headline: headline || '',
    company: company || '',
    expertise,
  });
  return res.status(201).json({ ...doc.toObject(), id: String(doc._id) });
}));

mentorshipAndroidRouter.get('/connections', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const list = await MentorshipConnection.find({ studentId: req.user._id, ...cf }).sort({ requestedAt: -1 }).lean();
  return res.json(list.map((c) => ({ ...c, id: String(c._id) })));
}));

mentorshipAndroidRouter.post('/connect', asyncHandler(async (req, res) => {
  const mentorId = oid(req.body?.mentorId);
  const cf = collegeFilter(req);
  const mentor = mentorId ? await MentorAndroid.findOne({ _id: mentorId, ...cf }).lean() : null;
  if (!mentor) return sendErr(res, req, 'Mentor not found in your college.', 404);
  const conn = await MentorshipConnection.create({
    collegeId: mentor.collegeId,
    mentorId: mentor._id,
    mentorName: mentor.name,
    mentorHeadline: mentor.headline,
    studentId: req.user._id,
    studentName: req.user.name || '',
    goal: req.body?.goal || 'Career growth',
    message: req.body?.message || '',
  });
  return res.status(201).json({ ...conn.toObject(), id: String(conn._id) });
}));

mentorshipAndroidRouter.get('/goals', asyncHandler(async (req, res) => {
  const goals = await MentorshipGoal.find({ studentId: req.user._id, ...collegeFilter(req) }).sort({ createdAt: -1 }).lean();
  return res.json(goals.map((g) => ({ ...g, id: String(g._id) })));
}));

mentorshipAndroidRouter.post('/goals', asyncHandler(async (req, res) => {
  const { title, description, skillKey, targetDate } = req.body || {};
  if (!title) return sendErr(res, req, 'Goal title is required.', 400);
  const doc = await MentorshipGoal.create({
    collegeId: oid(req.collegeId || req.user.collegeId),
    studentId: req.user._id,
    title,
    description: description || '',
    skillKey: skillKey || null,
    targetDate: targetDate || null,
  });
  return res.status(201).json({ ...doc.toObject(), id: String(doc._id) });
}));

mentorshipAndroidRouter.patch('/goals/:id', asyncHandler(async (req, res) => {
  const gid = oid(req.params.id);
  const upd = gid ? await MentorshipGoal.findOneAndUpdate({ _id: gid, studentId: req.user._id, ...collegeFilter(req) }, { $set: req.body }, { new: true }).lean() : null;
  if (!upd) return sendErr(res, req, 'Goal not found.', 404);
  return res.json({ ...upd, id: String(upd._id) });
}));

mentorshipAndroidRouter.delete('/goals/:id', asyncHandler(async (req, res) => {
  const gid = oid(req.params.id);
  const del = gid ? await MentorshipGoal.deleteOne({ _id: gid, studentId: req.user._id, ...collegeFilter(req) }) : { deletedCount: 0 };
  if (!del.deletedCount) return sendErr(res, req, 'Goal not found.', 404);
  return res.json({ ok: true });
}));

mentorshipAndroidRouter.get('/overview', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const uidForms = bothForms([req.user._id]);
  const [conns, webMs, sessions, goals] = await Promise.all([
    MentorshipConnection.find({ studentId: { $in: uidForms }, ...cf }).sort({ requestedAt: -1 }).lean(),
    Mentorship.find({ $or: [{ menteeId: req.user._id }, { mentorId: req.user._id }], ...cf }).lean(),
    MentorSession.find({ $or: [{ menteeId: req.user._id }, { mentorId: req.user._id }], ...cf }).sort({ scheduledAt: 1 }).lean(),
    MentorshipGoal.find({ studentId: { $in: uidForms }, ...cf }).lean(),
  ]);
  const now = new Date();
  const upcoming = sessions.filter((s) => s.status === 'scheduled' && new Date(s.scheduledAt) >= now);
  const completed = sessions.filter((s) => s.status === 'completed');
  const activeCount = conns.filter((c) => ['active', 'accepted'].includes(c.status)).length + webMs.filter((m) => m.status === 'active').length;
  const pendingCount = conns.filter((c) => c.status === 'pending').length + webMs.filter((m) => m.status === 'pending').length;
  const mapSession = (s) => ({
    id: String(s._id),
    connection_id: String(s.mentorshipId || ''),
    mentor_id: String(s.mentorId || ''),
    mentor_name: s.mentorName || '',
    student_id: String(s.menteeId || ''),
    student_name: s.studentName || '',
    topic: s.topic || 'Mentorship Session',
    agenda: s.notes || '',
    scheduled_at: s.scheduledAt,
    duration_minutes: s.duration || 30,
    meeting_url: s.meetingUrl || null,
    status: s.status || 'scheduled',
    notes: s.notes || null,
    action_items: [],
    rating: s.rating ?? null,
    feedback: s.menteeFeedback || null,
    created_at: s.createdAt,
  });
  return res.json({
    stats: {
      active_mentors: activeCount,
      pending_requests: pendingCount,
      upcoming_sessions: upcoming.length,
      completed_sessions: completed.length,
      total_hours: Math.round(completed.reduce((sum, s) => sum + Number(s.duration || 30), 0) / 60),
      active_goals: goals.filter((g) => g.status === 'active').length,
      completed_goals: goals.filter((g) => g.status === 'completed').length,
    },
    next_session: upcoming[0] ? mapSession(upcoming[0]) : null,
    connections: conns.map((c) => ({ ...c, id: String(c._id) })),
    upcoming_sessions: upcoming.slice(0, 5).map(mapSession),
    goals: goals.map((g) => ({ ...g, id: String(g._id) })),
  });
}));

mentorshipAndroidRouter.post('/mentors/:id/request', asyncHandler(async (req, res) => {
  const mid = oid(req.params.id);
  const cf = collegeFilter(req);
  let mentor = mid ? await MentorAndroid.findOne({ _id: mid, ...cf }).lean() : null;
  if (!mentor && mid) {
    const facultyUser = await User.findOne({ _id: mid, ...cf, role: 'faculty', isActive: true }).select('name designation department collegeId').lean();
    if (facultyUser) {
      mentor = { _id: facultyUser._id, collegeId: facultyUser.collegeId, name: facultyUser.name, headline: facultyUser.designation || facultyUser.department || 'Faculty Mentor' };
    }
  }
  if (!mentor) return sendErr(res, req, 'Mentor not found in your college.', 404);
  const existing = await MentorshipConnection.findOne({ mentorId: mentor._id, studentId: req.user._id, status: { $in: ['pending', 'active', 'accepted'] }, ...cf }).lean();
  if (existing) return sendErr(res, req, 'You already have an active or pending mentorship request with this mentor.', 409);
  const { goal, message, focusSkills = [] } = req.body || {};
  const conn = await MentorshipConnection.create({
    collegeId: mentor.collegeId || oid(req.collegeId || req.user.collegeId),
    mentorId: mentor._id,
    mentorName: mentor.name || '',
    mentorHeadline: mentor.headline || '',
    studentId: req.user._id,
    studentName: req.user.name || '',
    status: 'pending',
    goal: goal || 'Career guidance',
    message: message || null,
    focusSkills: Array.isArray(focusSkills) ? focusSkills : [],
  });
  return res.status(201).json({ ...conn.toObject(), id: String(conn._id), mentor_id: String(mentor._id), mentor_name: conn.mentorName });
}));

const rateSessionHandler = asyncHandler(async (req, res) => {
  const sid = oid(req.params.id);
  const cf = collegeFilter(req);
  const session = sid ? await MentorSession.findOne({ _id: sid, ...cf }) : null;
  if (!session) return sendErr(res, req, 'Session not found.', 404);
  const isParticipant = String(session.menteeId) === String(req.user._id) || STAFF_ROLES.includes(canonicalRole(req.user.role));
  if (!isParticipant) return sendErr(res, req, 'Not authorized to rate this session.', 403);
  const rating = Number(req.body?.rating);
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) return sendErr(res, req, 'Rating must be between 1 and 5.', 400);
  session.rating = rating;
  if (req.body?.feedback !== undefined) session.menteeFeedback = String(req.body.feedback);
  await session.save();
  const rated = await MentorSession.find({ mentorId: session.mentorId, rating: { $ne: null }, ...cf }).select('rating').lean();
  const avg = rated.length ? Number((rated.reduce((s, r) => s + Number(r.rating || 0), 0) / rated.length).toFixed(1)) : rating;
  await MentorAndroid.updateOne({ $or: [{ _id: session.mentorId }, { userId: session.mentorId }], ...cf }, { $set: { rating: avg } }).catch(() => {});
  return res.json({ ok: true, success: true, rating, mentor_rating: avg });
});

mentorshipAndroidRouter.post('/sessions/:id/feedback', rateSessionHandler);
mentorshipAndroidRouter.post('/sessions/:id/rate', rateSessionHandler);

mentorshipAndroidRouter.post('/schedule', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const b = req.body || {};
  const mId = oid(b.mentorshipId);
  const when = b.scheduledAt || b.datetime;
  if (!mId || !when) return sendErr(res, req, 'mentorshipId and scheduledAt/datetime are required.', 400);
  const ms = await Mentorship.findOne({ _id: mId, ...cf });
  if (!ms) return sendErr(res, req, 'Mentorship not found.', 404);
  const isParticipant = String(ms.mentorId) === String(req.user._id) || String(ms.menteeId) === String(req.user._id) || ADMIN_ROLES.includes(canonicalRole(req.user.role));
  if (!isParticipant) return sendErr(res, req, 'Not authorized to schedule a session on this mentorship.', 403);
  const session = await MentorSession.create({
    collegeId: ms.collegeId,
    mentorshipId: ms._id,
    mentorId: ms.mentorId,
    menteeId: ms.menteeId,
    scheduledAt: new Date(when),
    duration: Number(b.duration || 30),
    topic: b.topic || 'Mentorship Session',
    meetingUrl: b.meetingUrl || null,
    location: b.location || null,
    notes: b.notes || null,
  });
  await Mentorship.updateOne({ _id: ms._id }, { $inc: { totalSessions: 1 } });
  return res.status(201).json({ success: true, session });
}));

const mentorshipStatusActionHandler = (targetStatus) => asyncHandler(async (req, res) => {
  const mId = oid(req.params.id);
  const cf = collegeFilter(req);
  const ms = mId ? await Mentorship.findOne({ _id: mId, ...cf }) : null;
  if (ms) {
    const isAllowed = String(ms.mentorId) === String(req.user._id) || String(ms.menteeId) === String(req.user._id) || ADMIN_ROLES.includes(canonicalRole(req.user.role));
    if (!isAllowed) return sendErr(res, req, 'Not authorized.', 403);
    ms.status = targetStatus;
    if (targetStatus === 'active') ms.startDate = new Date();
    if (['completed', 'rejected'].includes(targetStatus)) ms.endDate = new Date();
    await ms.save();
    return res.json({ success: true, mentorship: ms });
  }
  const conn = mId ? await MentorshipConnection.findOne({ _id: mId, ...cf }) : null;
  if (!conn) return sendErr(res, req, 'Mentorship not found.', 404);
  conn.status = targetStatus === 'active' ? 'active' : targetStatus === 'rejected' ? 'declined' : 'ended';
  conn.respondedAt = nowIso();
  await conn.save();
  return res.json({ success: true, connection: conn });
});

mentorshipAndroidRouter.post('/:id/accept', mentorshipStatusActionHandler('active'));
mentorshipAndroidRouter.post('/:id/reject', mentorshipStatusActionHandler('rejected'));
mentorshipAndroidRouter.post('/:id/complete', mentorshipStatusActionHandler('completed'));

// ── 5. Placement Android Extension ───────────────────────────────────────────
const placementAndroidExtRouter = express.Router();

placementAndroidExtRouter.post('/drives/:id/apply', asyncHandler(async (req, res) => {
  const did = oid(req.params.id);
  const cf = collegeFilter(req);
  const drive = did ? await PlacementDriveAndroid.findOne({ _id: did, ...cf }).lean() : null;
  if (!drive) {
    // Also fallback check Website PlacementDrive
    const PlacementDrive = require('../models/PlacementDrive');
    const webDrive = did ? await PlacementDrive.findOne({ _id: did, ...cf }).lean() : null;
    if (!webDrive) return sendErr(res, req, 'Placement drive not found.', 404);
  }
  const existing = await PlacementAppAndroid.findOne({ driveId: did, studentId: req.user._id, ...cf });
  if (existing && existing.status !== 'withdrawn') return sendErr(res, req, 'Already applied to this drive.', 400);
  const appDoc = await PlacementAppAndroid.create({
    collegeId: oid(req.collegeId || req.user.collegeId),
    driveId: did,
    studentId: req.user._id,
    studentName: req.user.name || '',
    studentEmail: req.user.email || '',
    resumeUrl: req.body?.resumeUrl || '',
    coverNote: req.body?.coverNote || '',
  });
  return res.status(201).json({ ...appDoc.toObject(), id: String(appDoc._id) });
}));

placementAndroidExtRouter.post('/applications/:id/withdraw', asyncHandler(async (req, res) => {
  const aid = oid(req.params.id);
  const upd = aid ? await PlacementAppAndroid.findOneAndUpdate(
    { _id: aid, studentId: req.user._id, ...collegeFilter(req) },
    { $set: { status: 'withdrawn' } },
    { new: true }
  ) : null;
  if (!upd) return sendErr(res, req, 'Application not found.', 404);
  return res.json({ ok: true, status: 'withdrawn' });
}));

placementAndroidExtRouter.patch('/applications/:id/status', authorize(...ADMIN_ROLES), asyncHandler(async (req, res) => {
  const aid = oid(req.params.id);
  const { status } = req.body || {};
  const upd = aid ? await PlacementAppAndroid.findOneAndUpdate({ _id: aid, ...collegeFilter(req) }, { $set: { status } }, { new: true }) : null;
  if (!upd) return sendErr(res, req, 'Application not found.', 404);
  return res.json({ ok: true, application: upd });
}));

// ── 6. Career Readiness Dashboard Router (/api/career/dashboard) ─────────────
const careerAndroidExtRouter = express.Router();

careerAndroidExtRouter.get('/dashboard', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const uidForms = bothForms([req.user._id]);
  const [skills, assessments, webApps, mobApps, conns, webMs, sessions, certCount, projCount] = await Promise.all([
    StudentSkill.find({ studentId: { $in: uidForms }, ...cf }).lean(),
    AssessmentAttempt.find({ studentId: { $in: uidForms }, ...cf, status: { $in: ['completed', 'submitted'] } }).sort({ completedAt: -1, createdAt: -1 }).lean(),
    PlacementApplication.find({ studentId: { $in: uidForms }, ...cf }).sort({ createdAt: -1 }).lean(),
    PlacementAppAndroid.find({ studentId: { $in: uidForms }, ...cf }).sort({ appliedAt: -1 }).lean(),
    MentorshipConnection.find({ studentId: { $in: uidForms }, ...cf }).lean(),
    Mentorship.find({ menteeId: { $in: uidForms }, ...cf }).lean(),
    MentorSession.find({ menteeId: { $in: uidForms }, ...cf }).sort({ scheduledAt: 1 }).lean(),
    StudentCertification.countDocuments({ studentId: { $in: uidForms }, ...cf }),
    StudentProject.countDocuments({ studentId: { $in: uidForms }, ...cf }),
  ]);

  const clamp100 = (n) => Math.min(Math.max(Math.round(n), 0), 100);
  const verifiedSkills = skills.filter((s) => s.verified);
  const avgSkill = skills.length ? skills.reduce((sum, s) => sum + Number(s.score || 0), 0) / skills.length : 0;
  const allApps = [...webApps, ...mobApps];
  const activeApps = allApps.filter((a) => !['rejected', 'withdrawn'].includes(a.status));
  const offers = allApps.filter((a) => ['offered', 'selected', 'accepted'].includes(a.status));
  const passedAttempts = assessments.filter((a) => a.passed);
  const activeConnections = [...conns.filter((c) => ['active', 'accepted'].includes(c.status)), ...webMs.filter((m) => m.status === 'active')];
  const completedSessions = sessions.filter((s) => s.status === 'completed');
  const upcomingSessions = sessions.filter((s) => s.status === 'scheduled' && new Date(s.scheduledAt) >= new Date());

  const pillars = [
    { key: 'skills', label: 'Skill Depth', weight: 0.3, score: clamp100(avgSkill), detail: `${skills.length} skills tracked, ${verifiedSkills.length} verified` },
    { key: 'assessments', label: 'Verified Assessments', weight: 0.2, score: clamp100((passedAttempts.length / 5) * 100), detail: `${passedAttempts.length} of 5 recommended assessments passed` },
    { key: 'applications', label: 'Placement Activity', weight: 0.2, score: clamp100((allApps.length / 5) * 100), detail: `${allApps.length} drives applied, ${activeApps.length} active` },
    { key: 'portfolio', label: 'Portfolio Evidence', weight: 0.15, score: clamp100(((certCount + projCount) / 6) * 100), detail: `${projCount} projects, ${certCount} certifications` },
    { key: 'mentorship', label: 'Mentorship', weight: 0.15, score: clamp100((completedSessions.length / 4) * 100), detail: `${activeConnections.length} active mentors, ${completedSessions.length} sessions done` },
  ];

  const readinessScore = Math.round(pillars.reduce((sum, p) => sum + p.score * p.weight, 0));
  const readinessLabel = readinessScore >= 80 ? 'Placement Ready' : readinessScore >= 60 ? 'Nearly Ready' : readinessScore >= 40 ? 'Building Up' : 'Getting Started';

  const skillByKey = new Map(skills.map((s) => [s.skillKey, s]));
  const matches = CAREER_TRACKS.map((track) => {
    const core = track.coreSkills || [];
    const matched = core.filter((k) => skillByKey.has(k));
    const gaps = core.filter((k) => !skillByKey.has(k) || Number(skillByKey.get(k)?.score || 0) < 70)
      .map((k) => ({ skill_key: k, name: k, score: Number(skillByKey.get(k)?.score || 0), gap: 70 - Number(skillByKey.get(k)?.score || 0) }));
    return {
      key: track.key,
      title: track.title,
      category: track.category,
      salary_range: track.salaryRange,
      match: Math.round((matched.length / Math.max(core.length, 1)) * 100),
      gaps,
    };
  }).sort((a, b) => b.match - a.match);

  const recommendations = pillars.filter((p) => p.score < 80).sort((a, b) => a.score - b.score).map((p) => ({
    key: p.key,
    priority: p.score < 35 ? 'high' : 'medium',
    title: `Improve ${p.label}`,
    body: p.detail,
    action: p.key === 'portfolio' ? 'skill-profile' : p.key,
  }));

  const pipeline = ['applied', 'shortlisted', 'in_process', 'offered', 'rejected'].map((stage) => ({
    stage,
    count: allApps.filter((a) => a.status === stage).length,
  }));

  return res.json({
    readiness_score: readinessScore,
    readiness_label: readinessLabel,
    pillars,
    top_matches: matches.slice(0, 4),
    skill_gaps: (matches[0]?.gaps || []).slice(0, 5),
    pipeline,
    stats: {
      applications: allApps.length,
      active_applications: activeApps.length,
      offers: offers.length,
      assessments_passed: passedAttempts.length,
      assessments_taken: assessments.length,
      verified_skills: verifiedSkills.length,
      certifications: certCount,
      projects: projCount,
      active_mentors: activeConnections.length,
      upcoming_sessions: upcomingSessions.length,
    },
    upcoming_sessions: upcomingSessions.slice(0, 3).map((s) => ({
      id: String(s._id),
      topic: s.topic || 'Mentorship Session',
      mentor_name: s.mentorName || '',
      scheduled_at: s.scheduledAt,
      duration_minutes: s.duration || 30,
    })),
    recommendations: recommendations.slice(0, 5),
    recent_activity: assessments.slice(0, 4).map((a) => ({
      type: 'assessment',
      title: `Assessment Score: ${a.percentage ?? a.scorePercent ?? a.score ?? 0}%`,
      at: a.completedAt || a.submittedAt || a.createdAt,
      status: a.passed ? 'passed' : 'failed',
    })),
  });
}));

module.exports = {
  aiAndroidExtRouter,
  examPrepRouter,
  skillsRouter,
  mentorshipAndroidRouter,
  placementAndroidExtRouter,
  careerAndroidExtRouter,
};
