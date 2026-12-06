const express = require('express');
const { register, login, logout, refreshToken, forgotPassword, resetPassword, getMe, updateProfile, changePassword, sendOTPHandler, verifyOTPLogin, sendVerificationOTP, verifyEmail, checkDevice, googleLogin, googleStart, googleCallback, googleExchange, googleOriginCheck, sendPhoneOTP, verifyPhoneOTP, downloadTicket } = require('../controllers/authController');
const { protect } = require('../middleware/auth');
const { authLimiter, loginLimiter, registerLimiter, otpSendLimiter, otpSendIpLimiter, otpVerifyLimiter, googleAuthLimiter } = require('../middleware/rateLimiter');
const { body } = require('express-validator');

const router = express.Router();

// Public registration: strictly prohibit 'superadmin' and unapproved 'faculty'
router.post('/register', registerLimiter || authLimiter, [
  body('name', 'Name is required').notEmpty().trim(),
  body('email', 'Please include a valid email').isEmail().normalizeEmail(),
  body('password', 'Password must be 8 or more characters').isLength({ min: 8 }),
  body('role', 'Valid registration role is required (collegeAdmin or student)').optional().isIn(['collegeAdmin', 'college_admin', 'student'])
], register);

router.post('/login', loginLimiter || authLimiter, [
  body('email', 'Please include a valid email').isEmail().normalizeEmail(),
  body('password', 'Password is required').isString().notEmpty()
], login);

router.post('/send-otp', otpSendIpLimiter || authLimiter, otpSendLimiter || authLimiter, sendOTPHandler);
router.post('/verify-otp-login', otpVerifyLimiter || authLimiter, verifyOTPLogin);
router.post('/verify-otp', otpVerifyLimiter || authLimiter, verifyOTPLogin);
router.post('/send-phone-otp', otpSendIpLimiter || authLimiter, otpSendLimiter || authLimiter, sendPhoneOTP);
router.post('/verify-phone-otp', otpVerifyLimiter || authLimiter, verifyPhoneOTP);
router.post('/send-verification-otp', otpSendIpLimiter || authLimiter, otpSendLimiter || authLimiter, sendVerificationOTP);
router.post('/verify-email', otpVerifyLimiter || authLimiter, verifyEmail);
router.post('/check-device', checkDevice);
router.post('/google-login', googleAuthLimiter || authLimiter, googleLogin);
router.post('/google', googleAuthLimiter || authLimiter, googleLogin);
router.get('/google/start', googleAuthLimiter || authLimiter, googleStart);
router.get('/google/callback', googleCallback);
router.post('/google/exchange', googleAuthLimiter || authLimiter, googleExchange);
router.post('/google-origin-check', googleOriginCheck);

router.post('/refresh-token', authLimiter, refreshToken);
router.post('/forgot-password', authLimiter, forgotPassword);
router.post('/reset-password/:token', authLimiter, resetPassword);

router.post('/logout', protect, logout);
router.get('/me', protect, getMe);
router.put('/profile', protect, updateProfile);
router.put('/change-password', protect, changePassword);
router.post('/download-ticket', protect, downloadTicket);

module.exports = router;
