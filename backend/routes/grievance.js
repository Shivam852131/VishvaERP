const express = require('express');
const { protect } = require('../middleware/auth');
const { authorize, sameCollege } = require('../middleware/rbac');
const { requireSubscription } = require('../middleware/subscription');
const {
  createGrievance,
  getGrievances,
  getGrievanceById,
  updateGrievance,
  escalateGrievance,
  addResponse,
  addFeedback,
  getGrievanceStats,
} = require('../controllers/grievanceController');

const router = express.Router();
router.use(protect, sameCollege, requireSubscription);

router.route('/')
  .post(authorize('student', 'parent', 'faculty'), createGrievance)
  .get(getGrievances);

router.get('/stats', authorize('collegeAdmin', 'superadmin', 'warden'), getGrievanceStats);
router.get('/:id', getGrievanceById);
router.put('/:id', authorize('collegeAdmin', 'superadmin', 'warden', 'student', 'parent', 'faculty'), updateGrievance);
router.post('/:id/escalate', authorize('collegeAdmin', 'superadmin', 'warden', 'student', 'parent'), escalateGrievance);
router.post('/:id/respond', authorize('collegeAdmin', 'superadmin', 'warden', 'faculty', 'student', 'parent'), addResponse);
router.post('/:id/responses', authorize('collegeAdmin', 'superadmin', 'warden', 'faculty', 'student', 'parent'), addResponse);
router.post('/:id/feedback', authorize('student', 'parent'), addFeedback);

module.exports = router;
