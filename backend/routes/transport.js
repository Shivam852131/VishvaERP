const express = require('express');
const { protect } = require('../middleware/auth');
const { authorize, sameCollege } = require('../middleware/rbac');
const {
  addRoute,
  getRoutes,
  getRouteById,
  updateRoute,
  deleteRoute,
  enrollStudent,
  unenrollStudent,
  updateGPSLocation,
  getLiveGPS,
  getLiveFleet,
  getMyTransport,
  getMyPass,
  getPassengersDirectory,
  verifyBusPass,
  updateBusPassStatus,
  getTransportLogs,
  addTransportLog,
} = require('../controllers/logisticsController');

const router = express.Router();
const TRANSPORT_MANAGERS = ['collegeAdmin', 'superadmin', 'transport'];

router.use(protect);
router.use(sameCollege);

// Dedicated fleet & pass routes
router.get('/live-fleet', authorize(...TRANSPORT_MANAGERS, 'student', 'faculty', 'parent'), getLiveFleet);
router.get('/passengers-directory', authorize(...TRANSPORT_MANAGERS), getPassengersDirectory);
router.post('/verify-pass', authorize(...TRANSPORT_MANAGERS, 'faculty'), verifyBusPass);
router.get('/logs', authorize(...TRANSPORT_MANAGERS), getTransportLogs);
router.post('/logs', authorize(...TRANSPORT_MANAGERS), addTransportLog);
router.get('/my-pass', authorize('student'), getMyPass);
router.get('/my-transport', authorize('student'), getMyTransport);

// Collection routes
router.route('/')
  .get(authorize(...TRANSPORT_MANAGERS, 'student', 'faculty', 'parent'), getRoutes)
  .post(authorize(...TRANSPORT_MANAGERS), addRoute);

// Mount Android transport extensions (/routes, /stats, /my-route, /enroll, /deenroll/:routeId) BEFORE /:id
router.use('/', require('./campusOpsAndroid').transportExtRouter);

// Single route operations
router.route('/:id')
  .get(authorize(...TRANSPORT_MANAGERS, 'student', 'faculty', 'parent'), getRouteById)
  .put(authorize(...TRANSPORT_MANAGERS), updateRoute)
  .delete(authorize(...TRANSPORT_MANAGERS), deleteRoute);

// Enrollment & Pass management
router.post('/:id/enroll', authorize(...TRANSPORT_MANAGERS, 'student'), enrollStudent);
router.post('/:id/unenroll', authorize(...TRANSPORT_MANAGERS, 'student'), unenrollStudent);
router.patch('/:id/passes/:passId', authorize(...TRANSPORT_MANAGERS), updateBusPassStatus);
router.route('/:id/logs')
  .get(authorize(...TRANSPORT_MANAGERS), getTransportLogs)
  .post(authorize(...TRANSPORT_MANAGERS), addTransportLog);

// Telemetry & GPS tracking
router.post('/:id/gps', authorize(...TRANSPORT_MANAGERS, 'faculty'), updateGPSLocation);
router.get('/:id/live-gps', authorize(...TRANSPORT_MANAGERS, 'student', 'faculty', 'parent'), getLiveGPS);

module.exports = router;
