const Attendance = require('../models/Attendance');
const { AttendanceRecord } = require('../models/AttendanceFacade');
const { ExamPrepAttempt } = require('../models/AiAndPrep');
const QuizAttempt = require('../models/QuizAttempt');
const { StudentSkill } = require('../models/CareerAndSkills');
const { oid, bothForms } = require('../utils/androidHelpers');

const CATEGORIES = [
  { min: 85, key: 'excellent', label: 'Excellent', color: '#22c55e', risk: 'low' },
  { min: 70, key: 'good', label: 'Good', color: '#3b82f6', risk: 'low' },
  { min: 55, key: 'average', label: 'Average', color: '#f59e0b', risk: 'medium' },
  { min: 40, key: 'below_average', label: 'Below Average', color: '#f97316', risk: 'high' },
  { min: 0, key: 'at_risk', label: 'At Risk', color: '#ef4444', risk: 'critical' },
];

function calculateAssessmentFeatures(attempts = []) {
  if (!attempts.length) {
    return { average: 0, trend: 0, consistency: 0, best: 0, attempts: 0 };
  }
  const scores = attempts.map((a) => Number(a.scorePercent ?? a.percentage ?? 0));
  const avg = scores.reduce((s, v) => s + v, 0) / scores.length;
  const best = Math.max(...scores);
  let trend = 0;
  if (scores.length >= 2) {
    const recent = scores.slice(-3);
    const older = scores.slice(0, -3);
    if (older.length) {
      trend = recent.reduce((s, v) => s + v, 0) / recent.length - older.reduce((s, v) => s + v, 0) / older.length;
    } else {
      trend = (recent[recent.length - 1] - recent[0]) / recent.length;
    }
  }
  const variance = scores.reduce((s, v) => s + (v - avg) ** 2, 0) / scores.length;
  const consistency = Math.max(0, 100 - Math.sqrt(variance));
  return {
    average: Math.round(avg),
    trend: Math.round(trend),
    consistency: Math.round(consistency),
    best: Math.round(best),
    attempts: scores.length,
  };
}

function calculateAttendanceFeatures(records = []) {
  if (!records.length) {
    return { percentage: 0, streak: 0, recentTrend: 0, total: 0 };
  }
  const total = records.length;
  const isPresent = (st) => ['present', 'late', 'P', 'L'].includes(String(st));
  const present = records.filter((r) => isPresent(r.status)).length;
  const percentage = Math.round((present / total) * 100);
  let streak = 0;
  for (let i = total - 1; i >= 0; i--) {
    if (isPresent(records[i].status)) streak += 1;
    else break;
  }
  return { percentage, streak, recentTrend: 0, total };
}

async function getPerformanceInsights(studentId, collegeId = null) {
  const sid = oid(studentId);
  const cid = oid(collegeId);
  const studentForms = bothForms([sid || studentId]);
  const scope = cid ? { collegeId: { $in: bothForms([cid]) } } : {};

  // Unify both Website (`Attendance`, `QuizAttempt`) AND Android (`AttendanceRecord`, `ExamPrepAttempt`)
  const [attFacade, attLegacy, prepAttempts, webAttempts, skills] = await Promise.all([
    AttendanceRecord.find({ studentId: { $in: studentForms }, ...scope }).sort({ date: 1 }).lean(),
    Attendance.find({ studentId: { $in: studentForms }, ...scope }).sort({ date: 1 }).lean(),
    ExamPrepAttempt.find({ userId: { $in: studentForms }, status: 'submitted', ...scope }).sort({ submittedAt: 1 }).lean(),
    QuizAttempt.find({ studentId: sid || studentId, status: { $in: ['submitted', 'graded'] }, ...(cid ? { collegeId: cid } : {}) }).lean(),
    StudentSkill.find({ studentId: { $in: studentForms }, ...scope }).lean(),
  ]);

  const combinedAttendance = [...attLegacy, ...attFacade];
  const combinedAttempts = [
    ...prepAttempts.map((a) => ({ scorePercent: a.scorePercent || 0 })),
    ...webAttempts.map((a) => ({ scorePercent: a.percentage || 0 })),
  ];

  const assessment = calculateAssessmentFeatures(combinedAttempts);
  const attendance = calculateAttendanceFeatures(combinedAttendance);
  const avgSkill = skills.length ? Math.round(skills.reduce((s, sk) => s + Number(sk.score || 0), 0) / skills.length) : 50;

  const predictedScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        assessment.average * 0.45
        + attendance.percentage * 0.3
        + avgSkill * 0.15
        + assessment.consistency * 0.1
      )
    )
  );
  const category = CATEGORIES.find((c) => predictedScore >= c.min) || CATEGORIES[CATEGORIES.length - 1];

  const recommendations = [];
  if (attendance.percentage < 75) {
    recommendations.push('Attendance is below 75%. Prioritize attending upcoming classes to stay exam-eligible.');
  }
  if (assessment.average < 60) {
    recommendations.push('Practice timed quizzes regularly to raise assessment accuracy.');
  }
  if (!recommendations.length) {
    recommendations.push('Great momentum! Continue current study and attendance consistency.');
  }

  return {
    predictedScore,
    category,
    assessment,
    attendance,
    averageSkillScore: avgSkill,
    recommendations,
    dataSources: {
      attendanceRecords: combinedAttendance.length,
      assessmentAttempts: combinedAttempts.length,
      skillsTracked: skills.length,
    },
  };
}

module.exports = {
  calculateAssessmentFeatures,
  calculateAttendanceFeatures,
  getPerformanceInsights,
};
