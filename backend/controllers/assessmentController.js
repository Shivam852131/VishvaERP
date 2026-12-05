const asyncHandler = require('../middleware/asyncHandler');
const { SkillAssessment, AssessmentAttempt } = require('../models/SkillAssessment');
const StudentProfile = require('../models/StudentProfile');
const { emitDataChange } = require('../utils/realtime');
const { logAudit } = require('../services/auditService');
const { regexFilter } = require('../utils/parseHelpers');
const { isStaffUser } = require('../middleware/rbac');

const getAssessments = asyncHandler(async (req, res) => {
  const { category, skillTag, difficulty, search, page = 1, limit = 20 } = req.query;
  const query = { collegeId: req.user.collegeId, isPublished: true, isActive: true };
  if (category) query.category = category;
  if (skillTag) query.skillTags = { $in: Array.isArray(skillTag) ? skillTag : [skillTag] };
  if (difficulty) query.difficulty = difficulty;
  if (search) query.$or = [{ title: regexFilter(search) }, { description: regexFilter(search) }];

  const skip = (Number(page) - 1) * Number(limit);
  const [assessments, total] = await Promise.all([
    SkillAssessment.find(query).select('-questions').populate('createdBy', 'name').sort({ createdAt: -1 }).skip(skip).limit(Number(limit)),
    SkillAssessment.countDocuments(query),
  ]);

  const attempts = await AssessmentAttempt.find({ collegeId: req.user.collegeId, studentId: req.user._id }).select('assessmentId score percentage passed completedAt');
  const attemptMap = {};
  attempts.forEach(a => { attemptMap[a.assessmentId.toString()] = a; });

  const enriched = assessments.map(a => ({
    ...a.toObject(),
    myAttempts: attemptMap[a._id.toString()] ? [attemptMap[a._id.toString()]] : [],
    hasPassed: attemptMap[a._id.toString()]?.passed || false,
  }));

  if (req.clientDialect === 'android') {
    res.setHeader('X-Total-Count', String(total));
    return res.json(enriched.map((a) => ({
      id: String(a._id),
      key: a.key || a.skillTags?.[0] || 'general',
      title: a.title,
      description: a.description || '',
      skill_key: a.skillTags?.[0] || 'general',
      skill_name: a.skillTags?.[0] || a.category || 'general',
      category: a.category || 'general',
      duration_minutes: a.duration || 30,
      total_questions: a.questionCount || 10,
      pass_score: a.passingPercentage || 60,
      difficulty: a.difficulty || 'medium',
      attempts: a.myAttempts?.length || 0,
      my_attempts: a.myAttempts?.length || 0,
      best_score: a.myAttempts?.[0]?.percentage ?? null,
      passed: a.hasPassed,
      in_progress_attempt_id: null,
    })));
  }

  res.json({ success: true, assessments: enriched, data: enriched, pagination: { page: Number(page), limit: Number(limit), total, pages: Math.ceil(total / Number(limit)) } });
});

const getAssessmentById = asyncHandler(async (req, res) => {
  const assessment = await SkillAssessment.findOne({ _id: req.params.id, collegeId: req.user.collegeId, isPublished: true })
    .populate('createdBy', 'name');
  if (!assessment) return res.status(404).json({ success: false, message: 'Assessment not found' });

  const attemptCount = await AssessmentAttempt.countDocuments({ assessmentId: assessment._id, studentId: req.user._id });
  const bestAttempt = await AssessmentAttempt.findOne({ assessmentId: assessment._id, studentId: req.user._id, status: 'completed' })
    .sort({ percentage: -1 }).select('score percentage passed completedAt');

  // Never leak answers to students/parents before (or after) an attempt.
  const payload = assessment.toObject();
  const isStaff = isStaffUser(req.user);
  if (!isStaff) {
    payload.questions = (payload.questions || []).map(q => ({
      _id: q._id, text: q.text, type: q.type, points: q.points, difficulty: q.difficulty, skillTag: q.skillTag,
      options: (q.options || []).map(o => ({ _id: o._id, text: o.text })),
    }));
  }

  res.json({ success: true, assessment: payload, attemptCount, bestAttempt, canAttempt: attemptCount < assessment.maxAttempts });
});

const createAssessment = asyncHandler(async (req, res) => {
  const { title, description, category, skillTags, difficulty, questions, timeLimit, passingScore, maxAttempts, isPublic, isPublished, tags } = req.body;
  if (!title || !category || !questions || !questions.length) {
    return res.status(400).json({ success: false, message: 'title, category, and questions are required' });
  }

  const normalizedQuestions = questions.map(q => ({
    ...q,
    text: q.text || q.questionText || '',
  }));

  const totalPoints = normalizedQuestions.reduce((sum, q) => sum + (q.points || 1), 0);
  const assessment = await SkillAssessment.create({
    collegeId: req.user.collegeId, createdBy: req.user._id,
    title, description, category, skillTags: skillTags || [], difficulty: difficulty || 'medium',
    questions: normalizedQuestions, timeLimit: timeLimit || 30, totalPoints, passingScore: passingScore || 60,
    maxAttempts: maxAttempts || 3, isPublished: isPublished !== undefined ? isPublished : true, isPublic: isPublic !== false, tags: tags || [],
  });

  logAudit(req, 'create', 'skill-assessment', { resourceId: assessment._id, description: `Created: ${title}` });
  res.status(201).json({ success: true, assessment, data: assessment });
});

function formatAndroidAssessmentAttempt(assessment, attempt) {
  const limitMs = (assessment.timeLimit || 30) * 60000;
  const elapsedMs = Date.now() - new Date(attempt.startedAt).getTime();
  return {
    id: String(attempt._id),
    attempt_id: String(attempt._id),
    assessment_id: String(assessment._id),
    assessment: {
      id: String(assessment._id),
      title: assessment.title,
      pass_score: assessment.passingScore || 60,
      skill_key: assessment.skillTags?.[0] || assessment.category || 'general',
    },
    questions: (assessment.questions || []).map((q, index) => ({
      index,
      id: String(q._id),
      question: q.text,
      options: (q.options || []).map((o) => o.text),
      difficulty: q.difficulty || 'medium',
    })),
    answers: attempt.answerMap || {},
    seconds_remaining: Math.max(0, Math.round((limitMs - elapsedMs) / 1000)),
    expires_at: new Date(new Date(attempt.startedAt).getTime() + limitMs).toISOString(),
  };
}

function formatAndroidAssessmentResult(assessment, attempt) {
  const qs = assessment.questions || [];
  const answerMap = attempt.answerMap || {};
  const byDiff = ['easy', 'medium', 'hard'].map((level) => {
    const subset = qs.map((q, i) => ({ q, i })).filter(({ q }) => (q.difficulty || 'medium') === level);
    const correct = subset.filter(({ q, i }) => {
      const a = (attempt.answers || []).find((row) => String(row.questionId) === String(q._id));
      if (a) return Boolean(a.isCorrect);
      const sel = answerMap[i] ?? answerMap[String(i)];
      return sel !== undefined && q.options?.[Number(sel)]?.isCorrect;
    }).length;
    return {
      difficulty: level,
      total: subset.length,
      correct,
      percent: subset.length ? Math.round((correct / subset.length) * 100) : 0,
    };
  }).filter((d) => d.total > 0);

  const breakdown = qs.map((q, i) => {
    const opts = (q.options || []).map((o) => o.text);
    const correctIndex = (q.options || []).findIndex((o) => o.isCorrect);
    let selectedIndex = answerMap[i] ?? answerMap[String(i)] ?? null;
    if (selectedIndex === null) {
      const a = (attempt.answers || []).find((row) => String(row.questionId) === String(q._id));
      if (a && a.selectedOption) {
        const idx = opts.findIndex((t) => t === a.selectedOption);
        if (idx >= 0) selectedIndex = idx;
      }
    } else {
      selectedIndex = Number(selectedIndex);
    }
    return {
      index: i,
      question: q.text,
      options: opts,
      difficulty: q.difficulty || 'medium',
      correct_index: correctIndex,
      selected_index: selectedIndex,
      correct: selectedIndex !== null && selectedIndex === correctIndex,
    };
  });

  const correctCount = breakdown.filter((b) => b.correct).length;
  return {
    attempt_id: String(attempt._id),
    assessment: {
      id: String(assessment._id),
      title: assessment.title,
      skill_key: assessment.skillTags?.[0] || assessment.category || 'general',
    },
    score_percent: attempt.percentage || 0,
    correct: correctCount,
    total: qs.length,
    passed: Boolean(attempt.passed),
    time_taken_seconds: (attempt.timeTaken || 0) * 60,
    submitted_at: attempt.completedAt,
    certificate_id: attempt.certificateId || null,
    breakdown,
    by_difficulty: byDiff,
  };
}

const startAttempt = asyncHandler(async (req, res) => {
  const assessment = await SkillAssessment.findOne({ _id: req.params.id, collegeId: req.user.collegeId, isPublished: true });
  if (!assessment) return res.status(404).json({ success: false, message: 'Assessment not found' });

  const existingAttempts = await AssessmentAttempt.countDocuments({ assessmentId: assessment._id, studentId: req.user._id });
  if (existingAttempts >= assessment.maxAttempts) {
    return res.status(400).json({ success: false, message: `Maximum attempts (${assessment.maxAttempts}) reached` });
  }

  const inProgress = await AssessmentAttempt.findOne({ assessmentId: assessment._id, studentId: req.user._id, status: 'in_progress' });
  if (inProgress) {
    const elapsed = (Date.now() - inProgress.startedAt.getTime()) / 60000;
    if (elapsed <= assessment.timeLimit) {
      if (req.clientDialect === 'android') {
        return res.json(formatAndroidAssessmentAttempt(assessment, inProgress));
      }
      return res.json({ success: true, attempt: inProgress, timeRemaining: Math.round(assessment.timeLimit - elapsed) });
    }
    inProgress.status = 'timed_out';
    await inProgress.save();
  }

  const attempt = await AssessmentAttempt.create({
    collegeId: req.user.collegeId, assessmentId: assessment._id, studentId: req.user._id,
    totalPoints: assessment.totalPoints, startedAt: new Date(),
  });

  await SkillAssessment.findByIdAndUpdate(assessment._id, { $inc: { attemptCount: 1 } });
  logAudit(req, 'create', 'assessment-attempt', { resourceId: attempt._id, description: `Started: ${assessment.title}` });

  if (req.clientDialect === 'android') {
    return res.status(201).json(formatAndroidAssessmentAttempt(assessment, attempt));
  }
  res.status(201).json({ success: true, attempt, timeRemaining: assessment.timeLimit });
});

const getAttemptById = asyncHandler(async (req, res) => {
  const attempt = await AssessmentAttempt.findOne({
    _id: req.params.attemptId,
    collegeId: req.user.collegeId,
    studentId: req.user._id,
  });
  if (!attempt) return res.status(404).json({ success: false, message: 'Attempt not found' });

  const assessment = await SkillAssessment.findById(attempt.assessmentId);
  if (!assessment) return res.status(404).json({ success: false, message: 'Assessment not found' });

  if (attempt.status === 'completed' || attempt.status === 'timed_out') {
    return res.json(formatAndroidAssessmentResult(assessment, attempt));
  }
  return res.json(formatAndroidAssessmentAttempt(assessment, attempt));
});

const saveAttemptAnswer = asyncHandler(async (req, res) => {
  const attempt = await AssessmentAttempt.findOne({
    _id: req.params.attemptId,
    collegeId: req.user.collegeId,
    studentId: req.user._id,
  });
  if (!attempt) return res.status(404).json({ success: false, message: 'Attempt not found' });
  if (attempt.status !== 'in_progress') return res.status(409).json({ success: false, message: 'This attempt is already closed' });

  const index = Number(req.body?.index);
  const optionIndex = Number(req.body?.optionIndex);
  const assessment = await SkillAssessment.findById(attempt.assessmentId);
  if (!assessment) return res.status(404).json({ success: false, message: 'Assessment not found' });
  if (!Number.isInteger(index) || index < 0 || index >= assessment.questions.length) {
    return res.status(400).json({ success: false, message: 'Invalid question index' });
  }
  const q = assessment.questions[index];
  if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= (q.options || []).length) {
    return res.status(400).json({ success: false, message: 'Invalid option index' });
  }

  attempt.answerMap = { ...(attempt.answerMap || {}), [index]: optionIndex };
  attempt.markModified('answerMap');
  const existingIdx = (attempt.answers || []).findIndex((a) => String(a.questionId) === String(q._id));
  const selectedText = q.options[optionIndex]?.text || '';
  if (existingIdx >= 0) {
    attempt.answers[existingIdx].selectedOption = selectedText;
  } else {
    attempt.answers.push({ questionId: q._id, selectedOption: selectedText });
  }
  await attempt.save();
  return res.json({ success: true, index, optionIndex });
});

const submitAttempt = asyncHandler(async (req, res) => {
  const mongoose = require('mongoose');
  const paramId = req.params.attemptId || req.params.id;

  // The frontend submits against the ASSESSMENT id; Android submits against ATTEMPT id.
  let attempt = null;
  if (mongoose.Types.ObjectId.isValid(paramId)) {
    attempt = await AssessmentAttempt.findOne({ _id: paramId, studentId: req.user._id, status: 'in_progress' });
    if (!attempt) {
      attempt = await AssessmentAttempt.findOne({ assessmentId: paramId, studentId: req.user._id, status: 'in_progress' });
    }
  }
  if (!attempt) {
    const alreadyDone = mongoose.Types.ObjectId.isValid(paramId)
      ? await AssessmentAttempt.findOne({ _id: paramId, studentId: req.user._id, status: { $in: ['completed', 'timed_out'] } })
      : null;
    if (alreadyDone) {
      const doneAssessment = await SkillAssessment.findById(alreadyDone.assessmentId);
      if (doneAssessment && req.clientDialect === 'android') {
        return res.json(formatAndroidAssessmentResult(doneAssessment, alreadyDone));
      }
    }
    return res.status(404).json({ success: false, message: 'No active attempt found' });
  }

  const assessment = await SkillAssessment.findById(attempt.assessmentId);
  if (!assessment) return res.status(404).json({ success: false, message: 'Assessment not found' });

  // Timer enforcement (1-minute grace): past the deadline we still grade, but mark timed_out.
  const elapsedMs = Date.now() - attempt.startedAt.getTime();
  const deadlineExceeded = elapsedMs > (assessment.timeLimit + 1) * 60000;

  // Merge any autosaved answers with just-submitted ones; support both Website array and Android index->optionIndex map.
  const mergedByQ = {};
  (attempt.answers || []).forEach(a => { if (a && a.questionId) mergedByQ[String(a.questionId)] = a.toObject ? a.toObject() : a; });
  const answerMap = { ...(attempt.answerMap || {}) };
  if (Array.isArray(req.body.answers)) {
    req.body.answers.forEach(a => { if (a && a.questionId) mergedByQ[String(a.questionId)] = { ...mergedByQ[String(a.questionId)], ...a }; });
  } else if (req.body?.answers && typeof req.body.answers === 'object') {
    for (const [k, v] of Object.entries(req.body.answers)) {
      const idx = Number(k);
      const optIdx = Number(v);
      const q = Number.isInteger(idx) ? assessment.questions[idx] : null;
      if (q && Number.isInteger(optIdx) && q.options?.[optIdx]) {
        answerMap[idx] = optIdx;
        mergedByQ[String(q._id)] = { questionId: q._id, selectedOption: q.options[optIdx].text };
      }
    }
  }
  const answersToGrade = Object.values(mergedByQ);

  let score = 0;
  let needsManualGrading = false;

  const gradedAnswers = answersToGrade.map(a => {
    const question = assessment.questions.id(a.questionId);
    if (!question) return { ...a, isCorrect: false, pointsEarned: 0 };

    let isCorrect = false;
    if (question.type === 'mcq') {
      isCorrect = question.options.some(o => o.text === a.selectedOption && o.isCorrect);
    } else if (question.type === 'true_false') {
      isCorrect = String(a.selectedOption).toLowerCase() === String(question.correctAnswer).toLowerCase();
    } else if (question.type === 'fill_blank') {
      isCorrect = String(a.textAnswer || a.selectedOption || '').trim().toLowerCase() === String(question.correctAnswer || '').trim().toLowerCase();
    } else if (question.type === 'short_answer' || question.type === 'long_answer') {
      const given = String(a.textAnswer || '').trim().toLowerCase();
      const expected = String(question.correctAnswer || '').trim().toLowerCase();
      if (expected && given === expected) { isCorrect = true; }
      else { needsManualGrading = true; } // free-text: auto-grade only exact matches
    }

    const pointsEarned = isCorrect ? (question.points || 1) : 0;
    score += pointsEarned;
    return { ...a, isCorrect, pointsEarned };
  });

  const percentage = attempt.totalPoints > 0 ? Math.round((score / attempt.totalPoints) * 100) : 0;
  const passed = percentage >= assessment.passingScore;
  const timeTaken = Math.round(elapsedMs / 60000);

  attempt.answers = gradedAnswers;
  attempt.answerMap = answerMap;
  attempt.markModified('answerMap');
  attempt.score = score;
  attempt.percentage = percentage;
  attempt.passed = passed;
  attempt.timeTaken = timeTaken;
  attempt.completedAt = new Date();
  attempt.status = deadlineExceeded ? 'timed_out' : 'completed';
  if (passed && !attempt.certificateId) {
    attempt.certificateId = `VSA-${String(attempt._id).slice(-8).toUpperCase()}`;
  }
  await attempt.save();

  if (passed) {
    let profile = await StudentProfile.findOne({ collegeId: req.user.collegeId, studentId: req.user._id });
    if (!profile) {
      profile = await StudentProfile.create({
        collegeId: req.user.collegeId,
        studentId: req.user._id,
        skills: [],
      });
    }

    const level = percentage >= 80 ? 'advanced' : percentage >= 60 ? 'intermediate' : 'beginner';
    (assessment.skillTags || []).forEach(tag => {
      const existing = (profile.skills || []).find(s => s.name.toLowerCase() === tag.toLowerCase());
      if (existing) {
        existing.verified = true;
        if (level === 'advanced' || (level === 'intermediate' && existing.level === 'beginner')) {
          existing.level = level;
        }
      } else {
        profile.skills.push({
          name: tag,
          category: 'technical',
          level,
          verified: true,
        });
      }
    });

    const techSkills = profile.skills.filter(s => s.category === 'technical' || s.category === 'tool');
    profile.skillAssessmentScore = Math.min(100, techSkills.length * 8 + profile.skills.length * 3);
    await profile.save();
  }

  const totalAttempts = await AssessmentAttempt.countDocuments({ assessmentId: assessment._id, status: 'completed' });
  const avgScore = await AssessmentAttempt.aggregate([
    { $match: { assessmentId: assessment._id, status: 'completed' } },
    { $group: { _id: null, avg: { $avg: '$percentage' } } },
  ]);
  await SkillAssessment.findByIdAndUpdate(assessment._id, { avgScore: Math.round(avgScore[0]?.avg || 0) });

  logAudit(req, 'submit', 'assessment-attempt', { resourceId: attempt._id, description: `Score: ${percentage}%` });
  if (req.clientDialect === 'android') {
    return res.json(formatAndroidAssessmentResult(assessment, attempt));
  }
  const resultPayload = { score, totalPoints: attempt.totalPoints, percentage, passed, timeTaken, status: attempt.status, needsManualGrading, answers: gradedAnswers, attemptId: attempt._id, questions: assessment.questions };
  res.json({ success: true, attempt: resultPayload, data: resultPayload });
});

const getLeaderboard = asyncHandler(async (req, res) => {
  const { assessmentId } = req.query;
  const match = { collegeId: req.user.collegeId, status: 'completed' };
  const mongoose = require('mongoose');
  if (assessmentId && mongoose.Types.ObjectId.isValid(assessmentId)) {
    match.assessmentId = new mongoose.Types.ObjectId(assessmentId);
  }

  const leaderboard = await AssessmentAttempt.aggregate([
    { $match: match },
    { $sort: { percentage: -1, timeTaken: 1 } },
    { $group: {
      _id: '$studentId',
      bestScore: { $max: '$percentage' },
      bestTime: { $min: '$timeTaken' },
      totalAttempts: { $sum: 1 },
      passedAttempts: { $sum: { $cond: ['$passed', 1, 0] } },
    }},
    { $sort: { bestScore: -1, bestTime: 1 } },
    { $limit: 50 },
    { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'student' } },
    { $unwind: { path: '$student', preserveNullAndEmptyArrays: true } },
    { $project: { studentId: '$_id', name: '$student.name', avatar: '$student.avatar', department: '$student.department', bestScore: 1, bestTime: 1, totalAttempts: 1, passedAttempts: 1 } },
  ]);

  res.json({ success: true, leaderboard, data: leaderboard });
});

const getMyStats = asyncHandler(async (req, res) => {
  const attempts = await AssessmentAttempt.find({ collegeId: req.user.collegeId, studentId: req.user._id, status: 'completed' })
    .populate('assessmentId', 'title category skillTags');

  const totalAttempts = attempts.length;
  const passedAttempts = attempts.filter(a => a.passed).length;
  const avgScore = totalAttempts > 0 ? Math.round(attempts.reduce((s, a) => s + a.percentage, 0) / totalAttempts) : 0;
  const bestScore = totalAttempts > 0 ? Math.max(...attempts.map(a => a.percentage)) : 0;
  const recentAttempts = attempts.slice(-10).reverse();

  const categoryStats = {};
  attempts.forEach(a => {
    const cat = a.assessmentId?.category || 'other';
    if (!categoryStats[cat]) categoryStats[cat] = { attempts: 0, passed: 0, avgScore: 0, totalScore: 0 };
    categoryStats[cat].attempts++;
    if (a.passed) categoryStats[cat].passed++;
    categoryStats[cat].totalScore += a.percentage;
  });
  Object.keys(categoryStats).forEach(k => {
    categoryStats[k].avgScore = Math.round(categoryStats[k].totalScore / categoryStats[k].attempts);
    delete categoryStats[k].totalScore;
  });

  const profile = await StudentProfile.findOne({ collegeId: req.user.collegeId, studentId: req.user._id });

  res.json({
    success: true,
    stats: { totalAttempts, passedAttempts, passRate: totalAttempts > 0 ? Math.round((passedAttempts / totalAttempts) * 100) : 0, avgScore, bestScore, categoryStats, recentAttempts },
    assessmentScore: profile?.skillAssessmentScore || 0,
  });
});

const deleteAssessment = asyncHandler(async (req, res) => {
  const assessment = await SkillAssessment.findOneAndDelete({
    _id: req.params.id,
    collegeId: req.user.collegeId,
  });
  if (!assessment) return res.status(404).json({ success: false, message: 'Assessment not found' });
  await AssessmentAttempt.deleteMany({ assessmentId: assessment._id, collegeId: req.user.collegeId });
  return res.json({ success: true, ok: true });
});

const getAssessmentHistory = asyncHandler(async (req, res) => {
  const attempts = await AssessmentAttempt.find({
    collegeId: req.user.collegeId,
    studentId: req.user._id,
    status: 'completed',
  }).populate('assessmentId', 'title category skillTags').sort({ completedAt: -1 }).limit(50).lean();

  if (req.clientDialect === 'android') {
    res.setHeader('X-Total-Count', String(attempts.length));
    return res.json(attempts.map((a) => ({
      id: String(a._id),
      assessment_id: String(a.assessmentId?._id || a.assessmentId),
      assessment_title: a.assessmentId?.title || '',
      skill_key: a.assessmentId?.skillTags?.[0] || '',
      score_percent: a.percentage || 0,
      correct: a.correctAnswers || 0,
      total: a.totalQuestions || 0,
      passed: Boolean(a.passed),
      time_taken_seconds: a.timeTaken || 0,
      submitted_at: a.completedAt,
    })));
  }
  return res.json({ success: true, history: attempts, data: attempts });
});

const abandonAttempt = asyncHandler(async (req, res) => {
  const attempt = await AssessmentAttempt.findOneAndUpdate(
    { _id: req.params.attemptId, collegeId: req.user.collegeId, studentId: req.user._id, status: { $ne: 'completed' } },
    { $set: { status: 'abandoned', completedAt: new Date() } },
    { new: true }
  );
  if (!attempt) return res.status(404).json({ success: false, message: 'Attempt not found' });
  return res.json({ success: true });
});

module.exports = {
  getAssessments,
  getAssessmentById,
  createAssessment,
  deleteAssessment,
  getAssessmentHistory,
  getAttemptById,
  saveAttemptAnswer,
  abandonAttempt,
  startAttempt,
  submitAttempt,
  getLeaderboard,
  getMyStats,
};
