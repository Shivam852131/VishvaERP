const express = require('express');
const { protect } = require('../middleware/auth');
const { authorize, sameCollege } = require('../middleware/rbac');
const {
  addHostel,
  getHostels,
  getHostelById,
  updateHostel,
  deleteHostel,
  addRoom,
  getRooms,
  updateRoom,
  deleteRoom,
  allocateRoom,
  deallocateRoom,
  transferRoom,
  addRoomMaintenance,
  getMyHostel,
  applyHostelAdmission,
  getHostelApplications,
  reviewHostelApplication,
  requestHostelOutpass,
  getHostelOutpasses,
  reviewHostelOutpass,
  getMessMenu,
  updateMessMenu,
  getResidentDirectory,
  getHostelRollCall,
  submitHostelRollCall,
} = require('../controllers/logisticsController');

const router = express.Router();
const HOSTEL_MANAGERS = ['collegeAdmin', 'superadmin', 'warden'];

router.use(protect);
router.use(sameCollege);

// Resident directory & Night Roll Call
router.get('/residents-directory', authorize(...HOSTEL_MANAGERS), getResidentDirectory);
router.route('/roll-call')
  .get(authorize(...HOSTEL_MANAGERS), getHostelRollCall)
  .post(authorize(...HOSTEL_MANAGERS), submitHostelRollCall);

// Dynamic Mess Menu
router.route('/mess-menu')
  .get(authorize(...HOSTEL_MANAGERS, 'student', 'faculty', 'parent'), getMessMenu)
  .put(authorize(...HOSTEL_MANAGERS), updateMessMenu);

// Student self-service
router.get('/my-hostel', authorize('student'), getMyHostel);

// Allocation and transfer operations
router.post('/allocate', authorize(...HOSTEL_MANAGERS), allocateRoom);
router.post('/deallocate', authorize(...HOSTEL_MANAGERS), deallocateRoom);
router.post('/transfer', authorize(...HOSTEL_MANAGERS), transferRoom);

// Hostel Admission Applications
router.route('/applications')
  .get(authorize(...HOSTEL_MANAGERS, 'student'), getHostelApplications)
  .post(authorize('student'), applyHostelAdmission);

router.patch('/applications/:id', authorize(...HOSTEL_MANAGERS), reviewHostelApplication);

// Hostel Outpass & Leave Workflow
router.route('/outpass')
  .get(authorize(...HOSTEL_MANAGERS, 'student', 'faculty'), getHostelOutpasses)
  .post(authorize('student'), requestHostelOutpass);

router.patch('/outpass/:id', authorize(...HOSTEL_MANAGERS, 'faculty'), reviewHostelOutpass);

// Rooms management
router.route('/rooms')
  .get(authorize(...HOSTEL_MANAGERS, 'student', 'faculty'), getRooms)
  .post(authorize(...HOSTEL_MANAGERS), addRoom);

router.route('/rooms/:id')
  .put(authorize(...HOSTEL_MANAGERS), updateRoom)
  .delete(authorize(...HOSTEL_MANAGERS), deleteRoom);

router.post('/rooms/:id/maintenance', authorize(...HOSTEL_MANAGERS, 'faculty'), addRoomMaintenance);

// Hostel collection
router.route('/')
  .get(authorize(...HOSTEL_MANAGERS, 'student', 'faculty', 'parent'), getHostels)
  .post(authorize(...HOSTEL_MANAGERS), addHostel);

// Mount Android hostel extensions (/allocations, /:id/allocate [admin-only SEC-HOSTEL-01], /stats) BEFORE /:id
router.use('/', require('./campusOpsAndroid').hostelExtRouter);

// Single hostel operations
router.route('/:id')
  .get(authorize(...HOSTEL_MANAGERS, 'faculty'), getHostelById)
  .put(authorize(...HOSTEL_MANAGERS), updateHostel)
  .delete(authorize(...HOSTEL_MANAGERS), deleteHostel);

module.exports = router;