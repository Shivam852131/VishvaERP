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
const GRIEVANCE_STAFF = ['collegeAdmin', 'superadmin', 'warden', 'accountant', 'librarian', 'transport'];
router.use(protect, sameCollege, requireSubscription);

router.route('/')
  .post(authorize('student', 'parent', 'faculty', 'warden', 'accountant', 'librarian', 'transport'), createGrievance)
  .get(getGrievances);

router.get('/stats', authorize(...GRIEVANCE_STAFF), getGrievanceStats);
router.get('/:id', getGrievanceById);
router.put('/:id', authorize(...GRIEVANCE_STAFF, 'student', 'parent', 'faculty'), updateGrievance);
router.post('/:id/escalate', authorize(...GRIEVANCE_STAFF, 'student', 'parent'), escalateGrievance);
router.post('/:id/respond', authorize(...GRIEVANCE_STAFF, 'faculty', 'student', 'parent'), addResponse);
router.post('/:id/responses', authorize(...GRIEVANCE_STAFF, 'faculty', 'student', 'parent'), addResponse);
router.post('/:id/feedback', authorize('student', 'parent'), addFeedback);

module.exports = router;
