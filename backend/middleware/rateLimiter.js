const rateLimit = require('express-rate-limit');

const isDevelopment = process.env.NODE_ENV === 'development';
const isTest = process.env.NODE_ENV === 'test';

const envGeneralMax = parseInt(process.env.RATE_LIMIT_GENERAL || '', 10);
const envAuthMax = parseInt(process.env.RATE_LIMIT_AUTH || '', 10);

const normalizedPhoneKey = (req) => {
  const digits = String((req.body && req.body.phone) || '').replace(/\D/g, '');
  const phone = digits.length > 10 ? digits.slice(-10) : digits;
  return phone || String(req.ip || '');
};

const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number.isFinite(envGeneralMax) && envGeneralMax > 0
    ? envGeneralMax
    : (isDevelopment || isTest ? 1000 : 300),
  message: { success: false, message: 'Too many requests, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number.isFinite(envAuthMax) && envAuthMax > 0
    ? envAuthMax
    : (isDevelopment || isTest ? 100 : 10),
  message: { success: false, message: 'Too many login attempts, please try again in 15 minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isDevelopment || isTest ? 100 : 20,
  message: { success: false, message: 'Too many registration attempts, please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const googleAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isDevelopment || isTest ? 100 : 30,
  message: { success: false, message: 'Too many Google sign-in attempts. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const otpSendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 100 : 5,
  keyGenerator: (req) => `send-otp:${normalizedPhoneKey(req)}`,
  message: { success: false, message: 'Too many OTP requests for this number. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const otpSendIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 200 : 20,
  keyGenerator: (req) => `send-otp-ip:${String(req.ip || '')}`,
  message: { success: false, message: 'Too many OTP requests from this device. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 100 : 30,
  keyGenerator: (req) => `verify-otp:${normalizedPhoneKey(req)}`,
  message: { success: false, message: 'Too many verification attempts. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const whatsappLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: { success: false, message: 'Too many WhatsApp requests. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  message: { success: false, message: 'AI request limit exceeded. Please slow down.' },
  standardHeaders: true,
  legacyHeaders: false,
});

const localshareSessionLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: { success: false, message: 'Too many LocalShare sessions created. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

module.exports = {
  generalLimiter,
  authLimiter,
  loginLimiter: authLimiter,
  registerLimiter,
  googleAuthLimiter,
  otpSendLimiter,
  otpSendIpLimiter,
  otpVerifyLimiter,
  whatsappLimiter,
  aiLimiter,
  localshareSessionLimiter,
  normalizedPhoneKey,
  normalizePhoneKey: normalizedPhoneKey,
};
