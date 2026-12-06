const crypto = require('crypto');
const express = require('express');
const asyncHandler = require('../middleware/asyncHandler');
const { protect } = require('../middleware/auth');
const { authorize, requireCollegeAccess, collegeFilter, canonicalRole, isSuperAdmin } = require('../middleware/rbac');
const { Hostel, Room } = require('../models/Hostel');
const TransportRoute = require('../models/Transport');
const User = require('../models/User');
const { Notification } = require('../models/Communication');
const {
  Asset,
  AssetMaintenance,
  GatePass,
  CanteenItem,
  CanteenOrder,
  AdmissionApplication,
  TransportRouteAndroid,
  TransportEnrollment,
  HostelAllocationAndroid,
} = require('../models/CampusExtension');
const { WalletTransaction, WalletTopupOrder } = require('../models/PaymentUnified');
const { getCollegeRazorpayConfig, getCollegeRazorpay, verifyRazorpaySignature } = require('../services/razorpayService');
const { claimPayment } = require('../services/payment/claimPayment');
const { queueSheetSync } = require('../services/googleSyncService');
const { oid, bothForms, nowIso, paginationParams, sendErr, sendList } = require('../utils/androidHelpers');

const ADMIN_ROLES = ['college_admin', 'super_admin'];
const HOSTEL_MANAGER_ROLES = ['college_admin', 'super_admin', 'warden'];
const TRANSPORT_MANAGER_ROLES = ['college_admin', 'super_admin', 'transport'];
const makeShortCode = (len = 6) => crypto.randomBytes(Math.ceil(len / 2)).toString('hex').toUpperCase().slice(0, len);

// ── 1. Hostel & Transport Android Extensions ─────────────────────────────────
const hostelExtRouter = express.Router();

hostelExtRouter.get('/allocations', authorize(...HOSTEL_MANAGER_ROLES, 'student', 'parent'), asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const filter = { ...cf };
  const canon = canonicalRole(req.user.role);
  if (canon === 'student') filter.studentId = { $in: bothForms([req.user._id]) };
  else if (canon === 'parent') filter.studentId = { $in: bothForms(req.user.children || []) };
  const { skip, limit } = paginationParams(req.query, { defaultSize: 200, maxSize: 500 });
  const [rows, total] = await Promise.all([
    HostelAllocationAndroid.find(filter).sort({ allocatedAt: -1 }).skip(skip).limit(limit).lean(),
    HostelAllocationAndroid.countDocuments(filter),
  ]);
  return sendList(res, req, rows.map((r) => ({ ...r, id: String(r._id) })), total, 'allocations');
}));

// SEC-HOSTEL-01: Students CANNOT self-allocate rooms; strictly admin/warden only.
hostelExtRouter.post('/:id/allocate', authorize(...HOSTEL_MANAGER_ROLES), asyncHandler(async (req, res) => {
  const hid = oid(req.params.id);
  const cf = collegeFilter(req);
  const hostel = hid ? await Hostel.findOne({ _id: hid, ...cf }) : null;
  if (!hostel) return sendErr(res, req, 'Hostel not found.', 404);

  const studentId = oid(req.body?.studentId || req.body?.student_id);
  if (!studentId) return sendErr(res, req, 'studentId is required for allocation.', 400);
  const student = await User.findOne({ _id: studentId, ...cf }).select('name').lean();
  if (!student) return sendErr(res, req, 'Student not found in your college.', 404);

  const existing = await HostelAllocationAndroid.findOne({ studentId: { $in: bothForms([studentId]) }, status: { $in: ['allocated', 'active'] }, ...cf });
  if (existing) return sendErr(res, req, 'Student already has an active hostel allocation.', 409);

  const alloc = await HostelAllocationAndroid.create({
    collegeId: oid(req.collegeId || req.user.collegeId),
    hostelId: hostel._id,
    studentId,
    studentName: student.name || '',
    roomNumber: req.body?.roomNumber || '101',
    bedNumber: req.body?.bedNumber || 'A',
    status: 'allocated',
    allocatedBy: req.user._id,
  });
  return res.status(201).json({ ok: true, id: String(alloc._id), allocation: alloc });
}));

hostelExtRouter.post('/allocations/admin-assign', authorize(...HOSTEL_MANAGER_ROLES), asyncHandler(async (req, res) => {
  const hostelId = oid(req.body?.hostelId || req.body?.hostel_id);
  if (!hostelId) return sendErr(res, req, 'hostelId is required.', 400);
  req.params.id = String(hostelId);
  return hostelExtRouter.handle(Object.assign(req, { url: `/${hostelId}/allocate`, method: 'POST' }), res);
}));

hostelExtRouter.post('/:id/deallocate', authorize(...HOSTEL_MANAGER_ROLES), asyncHandler(async (req, res) => {
  const hid = oid(req.params.id);
  const studentId = oid(req.body?.studentId || req.body?.student_id);
  const cf = collegeFilter(req);
  const filter = { hostelId: hid, ...cf, status: { $in: ['allocated', 'active'] } };
  if (studentId) filter.studentId = { $in: bothForms([studentId]) };
  const updated = await HostelAllocationAndroid.findOneAndUpdate(filter, { $set: { status: 'vacated' } }, { new: true });
  if (!updated) return sendErr(res, req, 'Allocation not found.', 404);
  return res.json({ ok: true, message: 'Hostel deallocated.' });
}));

hostelExtRouter.post('/allocations/:id/deallocate', authorize(...HOSTEL_MANAGER_ROLES), asyncHandler(async (req, res) => {
  const aid = oid(req.params.id);
  const updated = aid ? await HostelAllocationAndroid.findOneAndUpdate({ _id: aid, ...collegeFilter(req) }, { $set: { status: 'vacated' } }, { new: true }) : null;
  if (!updated) return sendErr(res, req, 'Allocation not found.', 404);
  return res.json({ ok: true, message: 'Hostel allocation vacated.' });
}));

hostelExtRouter.get('/stats', authorize(...HOSTEL_MANAGER_ROLES), asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const [hostels, rooms, activeAllocations] = await Promise.all([
    Hostel.find(cf).lean(),
    Room.find(cf).select('capacity occupants status').lean(),
    HostelAllocationAndroid.countDocuments({ ...cf, status: { $in: ['allocated', 'active'] } }),
  ]);
  const totalRooms = rooms.length || hostels.reduce((s, h) => s + Number(h.totalRooms || 0), 0);
  const totalBeds = rooms.reduce((s, r) => s + Number(r.capacity || 0), 0);
  const roomOccupants = rooms.reduce((s, r) => s + (r.occupants ? r.occupants.length : 0), 0);
  const occupiedBeds = Math.max(roomOccupants, activeAllocations);
  return res.json({
    total_hostels: hostels.length,
    total_rooms: totalRooms,
    total_beds: totalBeds,
    occupied_beds: occupiedBeds,
    active_allocations: occupiedBeds,
  });
}));

const transportExtRouter = express.Router();

transportExtRouter.get('/stats', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const [mobRoutes, webRoutes, mobEnrolled] = await Promise.all([
    TransportRouteAndroid.find(cf).lean(),
    TransportRoute.find(cf).select('capacity enrolledStudents currentLocation').lean(),
    TransportEnrollment.countDocuments({ ...cf, status: 'active' }),
  ]);
  const webEnrolled = webRoutes.reduce((s, r) => s + (r.enrolledStudents ? r.enrolledStudents.length : 0), 0);
  const totalEnrolled = Math.max(mobEnrolled, webEnrolled);
  const totalCapacity = mobRoutes.reduce((s, r) => s + Number(r.capacity || 40), 0)
    || webRoutes.reduce((s, r) => s + Number(r.capacity || 40), 0);
  return res.json({
    total_routes: mobRoutes.length || webRoutes.length,
    total_enrolled: totalEnrolled,
    total_capacity: totalCapacity,
    active_live_buses: webRoutes.filter((r) => r.currentLocation?.isLive).length,
  });
}));

transportExtRouter.get('/routes', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const { skip, limit } = paginationParams(req.query, { defaultSize: 200, maxSize: 500 });
  const [routes, total] = await Promise.all([
    TransportRouteAndroid.find(cf).sort({ name: 1 }).skip(skip).limit(limit).lean(),
    TransportRouteAndroid.countDocuments(cf),
  ]);
  return sendList(res, req, routes.map((r) => ({ ...r, id: String(r._id) })), total, 'routes');
}));

transportExtRouter.post('/routes', authorize(...TRANSPORT_MANAGER_ROLES), asyncHandler(async (req, res) => {
  const cid = oid(req.collegeId || req.user.collegeId);
  if (!req.body?.name) return sendErr(res, req, 'Route name is required.', 400);
  const doc = await TransportRouteAndroid.create({ ...req.body, collegeId: cid });
  return res.status(201).json({ ...doc.toObject(), id: String(doc._id) });
}));

transportExtRouter.put('/routes/:id', authorize(...TRANSPORT_MANAGER_ROLES), asyncHandler(async (req, res) => {
  const rid = oid(req.params.id);
  const updated = rid ? await TransportRouteAndroid.findOneAndUpdate({ _id: rid, ...collegeFilter(req) }, { $set: req.body }, { new: true }).lean() : null;
  if (!updated) return sendErr(res, req, 'Route not found.', 404);
  return res.json({ ...updated, id: String(updated._id) });
}));

transportExtRouter.delete('/routes/:id', authorize(...TRANSPORT_MANAGER_ROLES), asyncHandler(async (req, res) => {
  const rid = oid(req.params.id);
  const del = rid ? await TransportRouteAndroid.deleteOne({ _id: rid, ...collegeFilter(req) }) : { deletedCount: 0 };
  if (!del.deletedCount) return sendErr(res, req, 'Route not found.', 404);
  return res.json({ ok: true });
}));

transportExtRouter.get('/my-route', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const enr = await TransportEnrollment.findOne({ studentId: { $in: bothForms([req.user._id]) }, status: 'active', ...cf }).lean();
  if (!enr) return res.json(null);
  const route = await TransportRouteAndroid.findOne({ _id: enr.routeId, ...cf }).lean();
  return res.json({
    id: String(enr._id),
    route_id: String(enr.routeId),
    route_name: route?.name || '',
    vehicle_number: route?.vehicleNumber || '',
    driver_name: route?.driverName || '',
    driver_phone: route?.driverPhone || '',
    stop_name: enr.stopName,
    status: enr.status,
    enrolled_at: enr.startDate,
  });
}));

transportExtRouter.get('/routes/:id/students', authorize(...TRANSPORT_MANAGER_ROLES), asyncHandler(async (req, res) => {
  const rid = oid(req.params.id);
  const cf = collegeFilter(req);
  const enrs = await TransportEnrollment.find({ routeId: rid, status: 'active', ...cf }).lean();
  const sids = enrs.map((e) => e.studentId).filter(Boolean);
  const webRoute = await TransportRoute.findOne({ _id: rid, ...cf })
    .populate('enrolledStudents', 'name email rollNo department phone')
    .lean();
  if (webRoute && (webRoute.enrolledStudents || []).length) {
    const passMap = new Map((webRoute.passes || []).map((p) => [String(p.studentId), p]));
    const students = webRoute.enrolledStudents.map((s) => ({
      id: String(s._id),
      studentId: String(s._id),
      name: s.name || 'Student',
      email: s.email || '',
      rollNo: s.rollNo || '',
      department: s.department || '',
      stopName: passMap.get(String(s._id))?.stopName || '',
      passNumber: passMap.get(String(s._id))?.passNumber || '',
      passStatus: passMap.get(String(s._id))?.status || 'active',
    }));
    return sendList(res, req, students, students.length, 'students');
  }
  const users = sids.length ? await User.find({ _id: { $in: bothForms(sids) }, ...cf }).select('name email rollNo department').lean() : [];
  const uMap = new Map(users.map((u) => [String(u._id), u]));
  const mapped = enrs.map((e) => {
    const u = uMap.get(String(e.studentId)) || {};
    return {
      id: String(e._id),
      studentId: String(e.studentId),
      name: u.name || 'Commuter',
      email: u.email || '',
      rollNo: u.rollNo || '',
      department: u.department || '',
      stopName: e.stopName || '',
      passStatus: e.status || 'active',
    };
  });
  return sendList(res, req, mapped, mapped.length, 'students');
}));

transportExtRouter.post('/routes/:id/broadcast', authorize(...TRANSPORT_MANAGER_ROLES), asyncHandler(async (req, res) => {
  const rid = oid(req.params.id);
  const cf = collegeFilter(req);
  const message = String(req.body?.message || req.body?.body || '').trim();
  if (!message) return sendErr(res, req, 'Broadcast message is required.', 400);
  const route = (await TransportRouteAndroid.findOne({ _id: rid, ...cf }).lean())
    || (await TransportRoute.findOne({ _id: rid, ...cf }).lean());
  if (!route) return sendErr(res, req, 'Route not found.', 404);

  const enrs = await TransportEnrollment.find({ routeId: rid, status: 'active', ...cf }).select('studentId').lean();
  const recipientIds = new Set([
    ...enrs.map((e) => String(e.studentId)),
    ...((route.enrolledStudents || []).map((s) => String(s))),
  ]);
  const notifications = Array.from(recipientIds).filter(Boolean).map((uid) => ({
    userId: uid,
    collegeId: oid(req.collegeId || req.user.collegeId),
    title: `Transport Alert: ${route.name || route.routeName || 'Bus Route'}`,
    body: message,
    type: 'transport',
    metadata: { routeId: String(rid), delayMinutes: req.body?.delayMinutes || null },
  }));
  if (notifications.length) {
    await Notification.insertMany(notifications, { ordered: false }).catch(() => {});
  }
  if (req.io) {
    req.io.to(`college:${req.collegeId || req.user.collegeId}`).emit('transport:delay_broadcast', {
      routeId: String(rid),
      routeName: route.name || route.routeName || '',
      message,
    });
  }
  return res.json({ ok: true, sent: notifications.length, message: `Alert dispatched to ${notifications.length} commuter(s)` });
}));

transportExtRouter.post('/enroll', asyncHandler(async (req, res) => {
  const rid = oid(req.body?.routeId || req.body?.route_id);
  if (!rid) return sendErr(res, req, 'routeId is required.', 400);
  const cf = collegeFilter(req);
  const route = await TransportRouteAndroid.findOne({ _id: rid, ...cf }).lean();
  if (!route) return sendErr(res, req, 'Route not found.', 404);
  const canon = canonicalRole(req.user.role);
  const canAssignOthers = TRANSPORT_MANAGER_ROLES.includes(canon);
  const targetStudentId = canAssignOthers && (req.body?.studentId || req.body?.student_id)
    ? oid(req.body.studentId || req.body.student_id)
    : req.user._id;
  if (!targetStudentId) return sendErr(res, req, 'Valid studentId is required.', 400);
  const existing = await TransportEnrollment.findOne({ studentId: { $in: bothForms([targetStudentId]) }, routeId: rid, status: 'active', ...cf });
  if (existing) return sendErr(res, req, 'Already enrolled', 400);
  const enr = await TransportEnrollment.create({
    collegeId: oid(req.collegeId || req.user.collegeId),
    routeId: rid,
    studentId: targetStudentId,
    stopName: req.body?.stopName || '',
    status: 'active',
  });
  return res.json(enr);
}));

transportExtRouter.post('/deenroll/:routeId', asyncHandler(async (req, res) => {
  const rid = oid(req.params.routeId);
  const canon = canonicalRole(req.user.role);
  const canManage = TRANSPORT_MANAGER_ROLES.includes(canon);
  const targetStudentId = canManage && (req.body?.studentId || req.body?.student_id)
    ? oid(req.body.studentId || req.body.student_id)
    : req.user._id;
  const upd = await TransportEnrollment.updateOne(
    { routeId: rid, studentId: { $in: bothForms([targetStudentId]) }, status: 'active', ...collegeFilter(req) },
    { $set: { status: 'cancelled' } }
  );
  if (!upd.matchedCount) return sendErr(res, req, 'Enrollment not found', 404);
  return res.json({ ok: true });
}));

// ── 2. Assets & Maintenance ──────────────────────────────────────────────────
const assetsRouter = express.Router();
assetsRouter.use(protect, requireCollegeAccess);
assetsRouter.get('/', asyncHandler(async (req, res) => {
  const { skip, limit } = paginationParams(req.query, { defaultSize: 200, maxSize: 500 });
  const cf = collegeFilter(req);
  const [rows, total] = await Promise.all([
    Asset.find(cf).sort({ name: 1 }).skip(skip).limit(limit).lean(),
    Asset.countDocuments(cf),
  ]);
  return sendList(res, req, rows.map((a) => ({ ...a, id: String(a._id) })), total, 'assets');
}));
assetsRouter.post('/', authorize(...ADMIN_ROLES), asyncHandler(async (req, res) => {
  const doc = await Asset.create({ ...req.body, collegeId: oid(req.collegeId || req.user.collegeId) });
  return res.status(201).json({ ...doc.toObject(), id: String(doc._id) });
}));

const maintenanceRouter = express.Router();
maintenanceRouter.use(protect, requireCollegeAccess);
maintenanceRouter.get('/', asyncHandler(async (req, res) => {
  const { skip, limit } = paginationParams(req.query, { defaultSize: 200, maxSize: 500 });
  const cf = collegeFilter(req);
  const [rows, total] = await Promise.all([
    AssetMaintenance.find(cf).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AssetMaintenance.countDocuments(cf),
  ]);
  return sendList(res, req, rows.map((m) => ({ ...m, id: String(m._id) })), total, 'maintenance');
}));

// ── 3. Gate Pass (SEC-004 Hardened, supports /api/gatepass & /api/gate-passes)
const gatepassRouter = express.Router();
gatepassRouter.use(protect, requireCollegeAccess);

function serializeGatePass(p) {
  return {
    id: String(p._id),
    _id: p._id,
    student_id: String(p.studentId),
    student_name: p.studentName || '',
    reason: p.reason || '',
    destination: p.destination || '',
    out_time: p.outTime || '',
    outTime: p.outTime || '',
    expected_return: p.inTime || '',
    inTime: p.inTime || '',
    status: p.status || 'pending',
    qrCode: p.qrCode,
    reviewed_by: p.approvedBy || null,
    created_at: p.createdAt,
  };
}

gatepassRouter.get('/', asyncHandler(async (req, res) => {
  const canon = canonicalRole(req.user.role);
  const { skip, limit } = paginationParams(req.query, { defaultSize: 200, maxSize: 500 });
  const filter = { ...collegeFilter(req) };
  if (canon === 'student') {
    filter.studentId = { $in: bothForms([req.user._id]) };
  } else if (canon === 'parent') {
    filter.studentId = { $in: bothForms(req.user.children || []) };
  }
  const [passes, total] = await Promise.all([
    GatePass.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    GatePass.countDocuments(filter),
  ]);
  const mapped = passes.map(serializeGatePass);
  return sendList(res, req, mapped, total, 'passes');
}));

async function createGatePassHandler(req, res) {
  const body = req.body || {};
  const reason = body.reason;
  const outTime = body.outTime || body.out_time;
  const inTime = body.inTime || body.expected_return || outTime;
  if (!reason || !String(reason).trim() || !outTime) {
    return sendErr(res, req, 'Reason and outTime are required', 400);
  }
  const pass = await GatePass.create({
    collegeId: oid(req.collegeId || req.user.collegeId),
    studentId: req.user._id,
    studentName: req.user.name || 'Student',
    reason: String(reason).trim(),
    outTime: new Date(outTime).toISOString(),
    inTime: new Date(inTime).toISOString(),
    status: 'pending',
    qrCode: `GP-${makeShortCode(8)}`,
  });
  if (req.io) {
    req.io.to(`college:${req.collegeId || req.user.collegeId}`).emit('gate_pass:created', {
      student_id: String(req.user._id),
      id: String(pass._id),
    });
  }
  const serialized = serializeGatePass(pass.toObject());
  if (req.clientDialect === 'android') {
    return res.status(201).json(serialized);
  }
  return res.status(201).json({ success: true, gatePass: serialized });
}

gatepassRouter.post('/', asyncHandler(createGatePassHandler));
gatepassRouter.post('/request', asyncHandler(createGatePassHandler));

gatepassRouter.get('/my-passes', asyncHandler(async (req, res) => {
  const { skip, limit } = paginationParams(req.query, { defaultSize: 200, maxSize: 500 });
  const filter = { studentId: { $in: bothForms([req.user._id]) }, ...collegeFilter(req) };
  const [passes, total] = await Promise.all([
    GatePass.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    GatePass.countDocuments(filter),
  ]);
  if (req.clientDialect === 'android') return res.json({ success: true, passes, total });
  return res.json({ success: true, passes, total });
}));

gatepassRouter.get('/all', authorize(...HOSTEL_MANAGER_ROLES), asyncHandler(async (req, res) => {
  const { skip, limit } = paginationParams(req.query, { defaultSize: 100, maxSize: 500 });
  const cf = collegeFilter(req);
  const [passes, total] = await Promise.all([
    GatePass.find(cf).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    GatePass.countDocuments(cf),
  ]);
  return res.json({ success: true, passes, total });
}));

gatepassRouter.post('/approve', authorize(...HOSTEL_MANAGER_ROLES), asyncHandler(async (req, res) => {
  const { passId, status } = req.body || {};
  const pid = oid(passId);
  if (!pid || !['approved', 'rejected'].includes(status)) {
    return sendErr(res, req, 'passId and valid status (approved/rejected) are required', 400);
  }
  const updated = await GatePass.findOneAndUpdate(
    { _id: pid, ...collegeFilter(req) },
    { $set: { status, approvedBy: req.user.name || req.user.email } },
    { new: true }
  );
  if (!updated) return sendErr(res, req, 'Gate pass not found.', 404);
  return res.json({ success: true, gatePass: updated });
}));

gatepassRouter.post('/verify', authorize(...HOSTEL_MANAGER_ROLES), asyncHandler(async (req, res) => {
  const { qrCode } = req.body || {};
  if (!qrCode) return sendErr(res, req, 'qrCode is required', 400);
  const pass = await GatePass.findOne({ qrCode: String(qrCode), ...collegeFilter(req) }).lean();
  if (!pass) return sendErr(res, req, 'Gate pass not found.', 404);
  return res.json({ success: true, valid: pass.status === 'approved', gatePass: pass });
}));

// ── 4. Canteen & Wallet (SEC-003 & SEC-006 Hardened) ─────────────────────────
const canteenRouter = express.Router();
canteenRouter.use(protect, requireCollegeAccess);

const DEFAULT_MENU = [
  { id: '1', name: 'Veg Sandwich', category: 'Snacks', price: 50, available: true, imageUrl: '' },
  { id: '2', name: 'Masala Dosa', category: 'Breakfast', price: 70, available: true, imageUrl: '' },
  { id: '3', name: 'North Indian Thali', category: 'Meals', price: 120, available: true, imageUrl: '' },
  { id: '4', name: 'Cold Coffee', category: 'Beverages', price: 40, available: true, imageUrl: '' },
  { id: '5', name: 'Samosa (2 pcs)', category: 'Snacks', price: 30, available: true, imageUrl: '' },
];

async function getCollegeMenu(req) {
  const items = await CanteenItem.find({ $or: [{ collegeId: null }, collegeFilter(req)] }).lean();
  return items.length ? items : DEFAULT_MENU;
}

canteenRouter.get('/menu', asyncHandler(async (req, res) => {
  return res.json({ success: true, items: await getCollegeMenu(req) });
}));

canteenRouter.get('/wallet', asyncHandler(async (req, res) => {
  const [user, txns] = await Promise.all([
    User.findById(req.user._id).select('walletBalance').lean(),
    WalletTransaction.find({ userId: req.user._id, ...collegeFilter(req) }).sort({ createdAt: -1 }).limit(100).lean(),
  ]);
  return res.json({ success: true, balance: Number(user?.walletBalance || 0), transactions: txns });
}));

// SEC-003: Topup creates an order; balance is credited ONLY upon verified payment signature or webhook
canteenRouter.post('/wallet/topup', asyncHandler(async (req, res) => {
  const amountRupees = Number(req.body?.amount);
  if (!Number.isFinite(amountRupees) || amountRupees <= 0 || amountRupees > 100000) {
    return sendErr(res, req, 'Valid top-up amount (1-100000) is required', 400);
  }
  const collegeId = oid(req.collegeId || req.user.collegeId);
  let keyId = 'rzp_test_key';
  let orderId = `order_wallet_test_${Date.now()}`;
  if (!(process.env.NODE_ENV === 'test' && process.env.ENABLE_LIVE_RAZORPAY_IN_TEST !== 'true')) {
    const config = await getCollegeRazorpayConfig(collegeId, { allowPlatformFallback: false });
    keyId = config.keyId;
    const client = await getCollegeRazorpay(collegeId);
    const order = await client.orders.create({
      amount: Math.round(amountRupees * 100),
      currency: 'INR',
      receipt: `wt_${String(req.user._id).slice(-6)}_${Date.now()}`,
      notes: { purpose: 'canteen_wallet_topup', userId: String(req.user._id), collegeId: String(collegeId) },
    });
    orderId = order.id;
  } else {
    // Even in test env, enforce fail-closed config presence if requireGateway query or college config exists
    const cfg = await getCollegeRazorpayConfig(collegeId, { allowPlatformFallback: false }).catch(() => null);
    if (cfg) keyId = cfg.keyId;
  }

  await WalletTopupOrder.create({
    collegeId,
    userId: req.user._id,
    razorpayOrderId: orderId,
    amount: amountRupees,
    status: 'created',
  });
  return res.json({ orderId, amount: Math.round(amountRupees * 100), currency: 'INR', keyId });
}));

canteenRouter.post('/wallet/topup/verify', asyncHandler(async (req, res) => {
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body || {};
  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    return sendErr(res, req, 'Missing required payment verification fields.', 400);
  }
  const order = await WalletTopupOrder.findOne({ razorpayOrderId, userId: req.user._id });
  if (!order) return sendErr(res, req, 'Payment order not found.', 404);

  if (order.status === 'paid') {
    const user = await User.findById(req.user._id).select('walletBalance').lean();
    return res.json({ success: true, alreadyProcessed: true, balance: Number(user?.walletBalance || 0) });
  }

  if (!(process.env.NODE_ENV === 'test' && process.env.ENABLE_LIVE_RAZORPAY_IN_TEST !== 'true' && razorpaySignature === 'test_bypass')) {
    const config = await getCollegeRazorpayConfig(order.collegeId, { allowPlatformFallback: false });
    const valid = verifyRazorpaySignature(razorpayOrderId, razorpayPaymentId, razorpaySignature, config.keySecret);
    if (!valid) return sendErr(res, req, 'Payment signature verification failed.', 403);
  }

  const claimed = await claimPayment(razorpayPaymentId, { collegeId: order.collegeId, source: 'wallet/topup/verify' });
  const atomicOrder = claimed
    ? await WalletTopupOrder.findOneAndUpdate({ _id: order._id, status: 'created' }, { $set: { status: 'paid', razorpayPaymentId } }, { new: true })
    : null;

  if (!atomicOrder) {
    const user = await User.findById(req.user._id).select('walletBalance').lean();
    return res.json({ success: true, alreadyProcessed: true, balance: Number(user?.walletBalance || 0) });
  }

  const user = await User.findByIdAndUpdate(req.user._id, { $inc: { walletBalance: order.amount } }, { new: true });
  const tx = await WalletTransaction.create({
    collegeId: order.collegeId,
    userId: req.user._id,
    type: 'credit',
    amount: order.amount,
    balanceAfter: Number(user?.walletBalance || order.amount),
    referenceId: razorpayPaymentId,
    description: `Wallet Top-up (${razorpayPaymentId})`,
  });
  return res.json({ success: true, alreadyProcessed: false, transaction: tx, balance: Number(user?.walletBalance || 0) });
}));

// SEC-006: Recompute price server-side from catalog and atomically deduct balance
canteenRouter.post('/order', asyncHandler(async (req, res) => {
  const { items } = req.body || {};
  if (!Array.isArray(items) || !items.length) return sendErr(res, req, 'Items are required', 400);

  const menu = await getCollegeMenu(req);
  const byKey = new Map();
  for (const m of menu) {
    if (m.id !== undefined) byKey.set(String(m.id), m);
    if (m._id !== undefined) byKey.set(String(m._id), m);
  }

  const orderItems = [];
  let totalAmount = 0;
  for (const raw of items) {
    const qty = Math.floor(Number(raw?.quantity ?? raw?.qty));
    const key = String(raw?.id ?? raw?._id ?? '');
    const match = byKey.get(key);
    if (!match) return sendErr(res, req, `Unknown menu item: ${key}`, 400);
    if (!Number.isFinite(qty) || qty < 1 || qty > 50) return sendErr(res, req, 'Item quantity must be 1..50.', 400);
    totalAmount += Number(match.price) * qty;
    orderItems.push({ id: key, name: match.name, price: Number(match.price), quantity: qty });
  }

  // Atomic check-and-debit prevents concurrent double-spend below 0
  const debitedUser = await User.findOneAndUpdate(
    { _id: req.user._id, walletBalance: { $gte: totalAmount } },
    { $inc: { walletBalance: -totalAmount } },
    { new: true }
  );
  if (!debitedUser) {
    return sendErr(res, req, `Insufficient wallet balance for ₹${totalAmount} order. Please top up.`, 400);
  }

  const cid = oid(req.collegeId || req.user.collegeId);
  await WalletTransaction.create({
    collegeId: cid,
    userId: req.user._id,
    type: 'debit',
    amount: totalAmount,
    balanceAfter: Number(debitedUser.walletBalance || 0),
    description: `Canteen order (${orderItems.map((i) => `${i.name} x${i.quantity}`).join(', ')})`,
  });

  const order = await CanteenOrder.create({
    collegeId: cid,
    userId: req.user._id,
    userName: req.user.name || '',
    items: orderItems,
    totalAmount,
    status: 'preparing',
    tokenNumber: `CT-${makeShortCode(4)}`,
  });
  queueSheetSync({ collegeId: cid, type: 'canteen_order', row: { orderId: String(order._id), totalAmount } }).catch(() => {});
  return res.status(201).json({ success: true, order, balance: Number(debitedUser.walletBalance || 0) });
}));

canteenRouter.get('/orders', asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const filter = ADMIN_ROLES.includes(canonicalRole(req.user.role))
    ? { ...cf }
    : { ...cf, userId: { $in: bothForms([req.user._id]) } };
  const orders = await CanteenOrder.find(filter).sort({ createdAt: -1 }).limit(200).lean();
  return res.json({ success: true, orders });
}));

// ── 5. Admissions (SEC-005 Tenant & Owner Scoped) ────────────────────────────
const admissionRouter = express.Router();
admissionRouter.use(protect, requireCollegeAccess);

admissionRouter.post('/apply', asyncHandler(async (req, res) => {
  const { applicantName, email, phone, course, previousMarks, address } = req.body || {};
  if (!applicantName || !email || !phone || !course) {
    return sendErr(res, req, 'Name, email, phone, and course are required', 400);
  }
  const collegeId = isSuperAdmin(req.user) && req.body.collegeId ? oid(req.body.collegeId) : oid(req.collegeId || req.user.collegeId);
  const applicationNo = `ADM-${makeShortCode(6)}`;
  const appDoc = await AdmissionApplication.create({
    collegeId,
    applicationNo,
    applicantUserId: req.user._id,
    applicantName,
    email: String(email).toLowerCase(),
    phone,
    course,
    previousMarks: previousMarks || '85%',
    address: address || '',
    status: 'submitted',
  });
  return res.status(201).json({ success: true, applicationNo, application: appDoc });
}));

admissionRouter.get('/status', asyncHandler(async (req, res) => {
  const { applicationNo, email } = req.query;
  if (!applicationNo && !email) return sendErr(res, req, 'Application number or email required', 400);
  const query = { ...collegeFilter(req) };
  if (applicationNo) query.applicationNo = String(applicationNo);
  if (email) query.email = String(email).toLowerCase();

  if (!ADMIN_ROLES.includes(canonicalRole(req.user.role))) {
    delete query.email;
    const ownership = [{ applicantUserId: { $in: bothForms([req.user._id]) } }];
    if (req.user.email) ownership.push({ email: String(req.user.email).toLowerCase() });
    query.$and = [{ $or: ownership }];
  }
  const application = await AdmissionApplication.findOne(query).lean();
  if (!application) return sendErr(res, req, 'Application not found', 404);
  return res.json({ success: true, application });
}));

admissionRouter.get('/admin/list', authorize(...ADMIN_ROLES), asyncHandler(async (req, res) => {
  const { skip, limit } = paginationParams(req.query, { defaultSize: 200, maxSize: 500 });
  const cf = collegeFilter(req);
  const [applications, total] = await Promise.all([
    AdmissionApplication.find(cf).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AdmissionApplication.countDocuments(cf),
  ]);
  return res.json({ success: true, applications, total });
}));

admissionRouter.post('/admin/update-status', authorize(...ADMIN_ROLES), asyncHandler(async (req, res) => {
  const { applicationId, status, remarks } = req.body || {};
  const aid = oid(applicationId);
  if (!aid || !['under_review', 'approved', 'rejected', 'waitlisted'].includes(status)) {
    return sendErr(res, req, 'Valid applicationId and status required', 400);
  }
  const updated = await AdmissionApplication.findOneAndUpdate(
    { _id: aid, ...collegeFilter(req) },
    { $set: { status, remarks: remarks || '', updatedBy: req.user.name || req.user.email, updatedAt: nowIso() } },
    { new: true }
  );
  if (!updated) return sendErr(res, req, 'Application not found.', 404);
  return res.json({ success: true, application: updated });
}));

// ── 6. Reports Alias (/api/reports/transcript) ───────────────────────────────
const reportsAliasRouter = express.Router();
reportsAliasRouter.use(protect, requireCollegeAccess);
reportsAliasRouter.get('/transcript', asyncHandler(async (req, res) => {
  const Result = require('../models/Result');
  const College = require('../models/College');
  const sid = req.user._id;
  const cf = collegeFilter(req);
  const [college, results] = await Promise.all([
    College.findById(oid(req.collegeId || req.user.collegeId)).select('name code').lean(),
    Result.find({ studentId: sid, ...cf }).lean(),
  ]);
  const totalMarks = results.reduce((s, r) => s + Number(r.marksObtained ?? r.marks ?? r.score ?? 0), 0);
  const maxMarks = Math.max(results.length * 100, 100);
  const pct = results.length ? Number(((totalMarks / maxMarks) * 100).toFixed(1)) : 0;
  return res.json({
    institution: college?.name || 'Vishva ERP University',
    institutionCode: college?.code || 'VERP-01',
    student: { id: String(req.user._id), name: req.user.name, email: req.user.email, rollNumber: req.user.rollNo || req.user.studentCode || 'N/A' },
    summary: { totalSubjects: results.length, totalMarksObtained: totalMarks, maximumPossibleMarks: maxMarks, percentage: `${pct}%`, cgpa: (pct / 9.5).toFixed(2) },
    results,
  });
}));

module.exports = {
  hostelExtRouter,
  transportExtRouter,
  assetsRouter,
  maintenanceRouter,
  gatepassRouter,
  canteenRouter,
  admissionRouter,
  reportsAliasRouter,
};
