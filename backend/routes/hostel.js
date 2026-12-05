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
} = require('../controllers/logisticsController');

const router = express.Router();

router.use(protect);
router.use(sameCollege);

// Dynamic Mess Menu
router.route('/mess-menu')
  .get(authorize('collegeAdmin', 'superadmin', 'student', 'faculty', 'parent'), getMessMenu)
  .put(authorize('collegeAdmin', 'superadmin'), updateMessMenu);

// Student self-service
router.get('/my-hostel', authorize('student'), getMyHostel);

// Allocation and transfer operations
router.post('/allocate', authorize('collegeAdmin', 'superadmin'), allocateRoom);
router.post('/deallocate', authorize('collegeAdmin', 'superadmin'), deallocateRoom);
router.post('/transfer', authorize('collegeAdmin', 'superadmin'), transferRoom);

// Hostel Admission Applications
router.route('/applications')
  .get(authorize('collegeAdmin', 'superadmin', 'student'), getHostelApplications)
  .post(authorize('student'), applyHostelAdmission);

router.patch('/applications/:id', authorize('collegeAdmin', 'superadmin'), reviewHostelApplication);

// Hostel Outpass & Leave Workflow
router.route('/outpass')
  .get(authorize('collegeAdmin', 'superadmin', 'student', 'faculty'), getHostelOutpasses)
  .post(authorize('student'), requestHostelOutpass);

router.patch('/outpass/:id', authorize('collegeAdmin', 'superadmin', 'faculty'), reviewHostelOutpass);

// Rooms management
router.route('/rooms')
  .get(authorize('collegeAdmin', 'superadmin', 'student', 'faculty'), getRooms)
  .post(authorize('collegeAdmin', 'superadmin'), addRoom);

router.route('/rooms/:id')
  .put(authorize('collegeAdmin', 'superadmin'), updateRoom)
  .delete(authorize('collegeAdmin', 'superadmin'), deleteRoom);

router.post('/rooms/:id/maintenance', authorize('collegeAdmin', 'superadmin', 'faculty'), addRoomMaintenance);

// Hostel collection
router.route('/')
  .get(authorize('collegeAdmin', 'superadmin', 'student', 'faculty', 'parent'), getHostels)
  .post(authorize('collegeAdmin', 'superadmin'), addHostel);

// Mount Android hostel extensions (/allocations, /:id/allocate [admin-only SEC-HOSTEL-01], /stats) BEFORE /:id
router.use('/', require('./campusOpsAndroid').hostelExtRouter);

// Single hostel operations
router.route('/:id')
  .get(authorize('collegeAdmin', 'superadmin', 'faculty'), getHostelById)
  .put(authorize('collegeAdmin', 'superadmin'), updateHostel)
  .delete(authorize('collegeAdmin', 'superadmin'), deleteHostel);

module.exports = router;