const express = require('express');
const { protect } = require('../middleware/auth');
const { sameCollege, authorize } = require('../middleware/rbac');
const { requireSubscription } = require('../middleware/subscription');
const {
  createVisitor,
  preRegisterVisitor,
  checkInPreRegistered,
  getVisitors,
  getVisitorById,
  getGatePass,
  verifyGatePass,
  checkOutVisitor,
  cancelVisitor,
  approveVisitor,
  declineVisitor,
  blacklistVisitor,
  getVisitorStats,
  exportVisitors,
  deleteVisitor,
} = require('../controllers/visitorController');

const router = express.Router();

router.use(protect);
router.use(sameCollege);
router.use(requireSubscription);

// Core endpoints
// The visitor register contains personal identifying information (names,
// phone numbers, e-mail addresses, vehicle numbers, security notes) and
// represents physical access to the campus - it is staff-only.
const VISITOR_STAFF = ['collegeAdmin', 'superadmin', 'faculty', 'warden'];
router.route('/')
  .get(authorize(...VISITOR_STAFF), getVisitors)
  .post(authorize(...VISITOR_STAFF), createVisitor);

router.post('/pre-register', preRegisterVisitor);
router.get('/stats', authorize(...VISITOR_STAFF), getVisitorStats);
router.get('/export', authorize('collegeAdmin', 'superadmin', 'warden'), exportVisitors);
router.post('/verify', verifyGatePass);
router.get('/verify/:gatePass', verifyGatePass);
router.post('/blacklist', authorize('collegeAdmin', 'superadmin', 'warden'), blacklistVisitor);

// Pass endpoints
router.get('/pass/:gatePass', getGatePass);
router.get('/:id/gate-pass', getGatePass);

// Specific visitor actions
router.route('/:id')
  .get(authorize(...VISITOR_STAFF), getVisitorById)
  .delete(authorize('collegeAdmin', 'superadmin'), deleteVisitor);

router.post('/:id/checkin', authorize(...VISITOR_STAFF), checkInPreRegistered);
router.post('/:id/checkout', authorize(...VISITOR_STAFF), checkOutVisitor);
router.post('/:id/cancel', authorize(...VISITOR_STAFF), cancelVisitor);
router.post('/:id/approve', authorize(...VISITOR_STAFF), approveVisitor);
router.post('/:id/decline', authorize(...VISITOR_STAFF), declineVisitor);

module.exports = router;
