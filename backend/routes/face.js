const express = require('express');
const asyncHandler = require('../middleware/asyncHandler');
const { protect } = require('../middleware/auth');
const { sameCollege, authorize, collegeFilter } = require('../middleware/rbac');
const {
  registerFace,
  verifyFace: verifyDesktopFace,
  checkFaceRegistered,
  deleteFaceData,
  faceCheckIn,
} = require('../controllers/faceController');
const { FaceProfile } = require('../models/AttendanceFacade');
const { validateSelfieBase64, encodeFace, verifyFace: verifySelfieFace } = require('../services/faceService');
const { oid, bothForms, sendErr } = require('../utils/androidHelpers');

const router = express.Router();
const ALL_FACE_ROLES = ['student', 'faculty', 'college_admin', 'super_admin', 'parent'];

router.use(protect);
router.use(sameCollege);

// Website descriptor routes
router.get('/status', checkFaceRegistered);
router.post('/register', registerFace);
router.post('/checkin', faceCheckIn);
router.delete('/', deleteFaceData);

// Android selfie/liveness routes
router.get('/profile', authorize(...ALL_FACE_ROLES), asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  const profile = await FaceProfile.findOne({ userId: { $in: bothForms([req.user._id]) }, ...cf }).lean();
  if (!profile) return res.json({ enrolled: false });
  return res.json({
    enrolled: true,
    role: profile.role || req.user.role,
    name: profile.name || req.user.name,
    enrolled_at: profile.enrolledAt,
    last_verified: profile.lastVerified,
    verification_count: profile.verificationCount || 0,
  });
}));

router.post('/enroll', authorize(...ALL_FACE_ROLES), asyncHandler(async (req, res) => {
  const selfie = req.body?.selfie_base64;
  if (!selfie) return sendErr(res, req, 'Selfie is required.', 400);
  const guard = validateSelfieBase64(selfie);
  if (!guard.ok) return sendErr(res, req, guard.reason, guard.status);

  const encoded = await encodeFace(guard.base64);
  if (!encoded.ok) {
    return sendErr(res, req, 'Could not detect face. Please ensure your face is clearly visible.', 400);
  }
  if (encoded.liveness && !encoded.liveness.isLive) {
    return sendErr(res, req, `Liveness check failed: ${encoded.liveness.reasons?.join('; ') || 'Motion required'}`, 400);
  }

  const cf = collegeFilter(req);
  const now = new Date();
  const faceDoc = {
    userId: oid(req.user._id),
    collegeId: oid(req.collegeId || req.user.collegeId),
    role: req.user.role,
    name: req.user.name || '',
    email: req.user.email || '',
    encoding: encoded.encoding,
    enrolledAt: now,
    lastVerified: now,
    verificationCount: 0,
    livenessHistory: [],
  };

  await FaceProfile.findOneAndUpdate(
    { userId: { $in: bothForms([req.user._id]) }, ...cf },
    { $set: faceDoc },
    { upsert: true, new: true }
  );

  return res.json({
    ok: true,
    message: 'Face enrolled successfully',
    enrolled_at: now,
    ml_used: encoded.ml,
    role: req.user.role,
  });
}));

router.post('/blink-report', authorize(...ALL_FACE_ROLES), asyncHandler(async (req, res) => {
  const { eyeAspectRatio, frameIndex } = req.body || {};
  if (eyeAspectRatio === undefined) return sendErr(res, req, 'eyeAspectRatio is required.', 400);

  const cf = collegeFilter(req);
  const profile = await FaceProfile.findOne({ userId: { $in: bothForms([req.user._id]) }, ...cf });
  if (!profile) return sendErr(res, req, 'No face profile enrolled.', 400);

  const history = Array.isArray(profile.livenessHistory) ? [...profile.livenessHistory] : [];
  history.push({ ear: Number(eyeAspectRatio), ts: Date.now(), fi: frameIndex || 0 });
  if (history.length > 60) history.splice(0, history.length - 60);

  profile.livenessHistory = history;
  await profile.save();
  return res.json({ ok: true, history_length: history.length });
}));

// Dual-mode verify: Android sends selfie_base64; Website sends 128-d descriptor
router.post('/verify', asyncHandler(async (req, res, next) => {
  if (!req.body?.selfie_base64) {
    return verifyDesktopFace(req, res, next);
  }
  const guard = validateSelfieBase64(req.body.selfie_base64);
  if (!guard.ok) return sendErr(res, req, guard.reason, guard.status);

  const cf = collegeFilter(req);
  const profile = await FaceProfile.findOne({ userId: { $in: bothForms([req.user._id]) }, ...cf });
  if (!profile) return sendErr(res, req, 'No face profile enrolled. Please enroll first.', 400);

  const result = await verifySelfieFace(guard.base64, profile);
  if (!result.ok) return sendErr(res, req, result.message, 400);

  profile.lastVerified = new Date();
  profile.verificationCount = (profile.verificationCount || 0) + 1;
  await profile.save();

  return res.json({
    ok: true,
    message: result.message,
    detail: result.detail,
    similarity: result.comparison?.similarity,
  });
}));

router.delete('/profile', authorize(...ALL_FACE_ROLES), asyncHandler(async (req, res) => {
  const cf = collegeFilter(req);
  await FaceProfile.deleteOne({ userId: { $in: bothForms([req.user._id]) }, ...cf });
  return res.json({ ok: true, message: 'Face profile deleted' });
}));

module.exports = router;
