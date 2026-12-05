const express = require('express');
const { protect } = require('../middleware/auth');
const { sameCollege, authorize } = require('../middleware/rbac');
const { requireSubscription } = require('../middleware/subscription');
const {
  getAssessments, getAssessmentById, createAssessment, deleteAssessment, getAssessmentHistory,
  getAttemptById, saveAttemptAnswer, abandonAttempt, startAttempt, submitAttempt, getLeaderboard, getMyStats,
} = require('../controllers/assessmentController');

const router = express.Router();
router.use(protect);
router.use(sameCollege);
router.use(requireSubscription);

router.get('/', getAssessments);
router.get('/stats', getMyStats);
router.get('/history', getAssessmentHistory);
router.get('/leaderboard', getLeaderboard);
router.post('/', authorize('collegeAdmin', 'faculty'), createAssessment);
router.get('/attempts/:attemptId', authorize('student', 'faculty', 'collegeAdmin', 'superadmin'), getAttemptById);
router.post('/attempts/:attemptId/answer', authorize('student'), saveAttemptAnswer);
router.post('/attempts/:attemptId/submit', authorize('student'), submitAttempt);
router.post('/attempts/:attemptId/abandon', authorize('student'), abandonAttempt);
// Skill assessments are taken by students. Attempts are self-scoped to the
// caller, but parents/faculty must not be able to create attempts.
router.get('/:id', authorize('student', 'faculty', 'collegeAdmin'), getAssessmentById);
router.delete('/:id', authorize('faculty', 'collegeAdmin', 'superadmin'), deleteAssessment);
router.post('/:id/start', authorize('student'), startAttempt);
router.post('/:id/submit', authorize('student'), submitAttempt);

module.exports = router;
