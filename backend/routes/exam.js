const express = require('express');
const { protect } = require('../middleware/auth');
const { authorize, sameCollege } = require('../middleware/rbac');
const { requireSubscription } = require('../middleware/subscription');
const {
  createExam,
  getExams,
  updateExam,
  deleteExam,
  getHallTicket,
  generateExamPaper,
  addResults,
  getStudentResults,
  getResultSheet,
  getExamAnalytics,
  exportExamCSVTemplate,
} = require('../controllers/examController');

const router = express.Router();

router.use(protect);
router.use(sameCollege);
router.use(requireSubscription);

// Manage exams and results
router.route('/')
  .post(authorize('collegeAdmin', 'faculty'), createExam)
  .get(getExams);

router.get('/analytics', authorize('faculty', 'collegeAdmin'), getExamAnalytics);
router.get('/template', authorize('faculty', 'collegeAdmin'), exportExamCSVTemplate);
router.post('/generate', authorize('faculty', 'collegeAdmin', 'superadmin'), generateExamPaper);
router.post('/results', authorize('collegeAdmin', 'faculty'), addResults);
router.get('/results-sheet', authorize('faculty', 'collegeAdmin'), getResultSheet);
router.get('/results/me', authorize('student'), (req, res, next) => {
  req.params.studentId = String(req.user._id);
  return getStudentResults(req, res, next);
});

// Student/Parent view results
router.get('/results/:studentId?', authorize('student', 'parent', 'faculty', 'collegeAdmin'), getStudentResults);

// Specific exam routes
router.get('/:id/hall-ticket', authorize('student'), getHallTicket);
router.route('/:id')
  .put(authorize('faculty', 'collegeAdmin', 'superadmin'), updateExam)
  .delete(authorize('faculty', 'collegeAdmin', 'superadmin'), deleteExam);

module.exports = router;
