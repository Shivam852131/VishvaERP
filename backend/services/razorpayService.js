const crypto = require('crypto');
const PaymentConfig = require('../models/PaymentConfig');

let platformRazorpay;
const collegeRazorpayClients = new Map();

function getPlatformRazorpayConfig() {
  const keyId = process.env.PLATFORM_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.PLATFORM_RAZORPAY_KEY_SECRET || process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    const error = new Error('Platform Razorpay payment gateway is not configured');
    error.statusCode = 503;
    throw error;
  }

  return { keyId, keySecret };
}

function getRazorpayConfig() {
  return getPlatformRazorpayConfig();
}

function getRazorpayKeyId() {
  return getPlatformRazorpayConfig().keyId;
}

function getRazorpay() {
  if (!platformRazorpay) {
    const Razorpay = require('razorpay');
    const { keyId, keySecret } = getPlatformRazorpayConfig();
    platformRazorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
  }
  return platformRazorpay;
}

async function hasActiveCollegePaymentConfig(collegeId) {
  if (!collegeId) return false;
  const config = await PaymentConfig.findOne({ collegeId, status: 'active' }).select('keyId').lean();
  return Boolean(config && config.keyId);
}

async function getCollegeRazorpayConfig(collegeId, options = {}) {
  const allowPlatformFallback = options.allowPlatformFallback !== undefined
    ? Boolean(options.allowPlatformFallback)
    : process.env.ALLOW_PLATFORM_FEE_FALLBACK === 'true';

  if (!collegeId) {
    if (!allowPlatformFallback) {
      const err = new Error('College payment gateway not configured. Contact your administrator.');
      err.statusCode = 400;
      throw err;
    }
    return { ...getPlatformRazorpayConfig(), isCollegeSpecific: false };
  }

  const config = await PaymentConfig.findOne({ collegeId, status: 'active' });
  if (config) {
    const secrets = config.getDecryptedSecrets();
    if (secrets.keyId && secrets.keySecret) {
      return {
        keyId: secrets.keyId,
        keySecret: secrets.keySecret,
        webhookSecret: secrets.webhookSecret,
        mode: config.mode || 'test',
        status: config.status || 'active',
        isCollegeSpecific: true,
      };
    }
  }

  if (!allowPlatformFallback) {
    const err = new Error('Payment gateway not configured for your college. Contact your administrator.');
    err.statusCode = 400;
    throw err;
  }

  console.warn(`[Razorpay] WARNING: Falling back to platform Razorpay credentials for college ${collegeId} (ALLOW_PLATFORM_FEE_FALLBACK=true).`);
  return { ...getPlatformRazorpayConfig(), isCollegeSpecific: false };
}

async function getCollegeRazorpayKeyId(collegeId) {
  const config = await getCollegeRazorpayConfig(collegeId);
  return config.keyId;
}

async function getCollegeRazorpay(collegeId) {
  const config = await getCollegeRazorpayConfig(collegeId);
  const cacheKey = `${config.keyId}:${config.keySecret}`;
  
  if (collegeRazorpayClients.has(cacheKey)) {
    return collegeRazorpayClients.get(cacheKey);
  }

  const Razorpay = require('razorpay');
  const client = new Razorpay({ key_id: config.keyId, key_secret: config.keySecret });
  collegeRazorpayClients.set(cacheKey, client);
  return client;
}

function verifyRazorpaySignature(orderId, paymentId, signature, secret) {
  const keySecret = secret || getPlatformRazorpayConfig().keySecret;
  if (!orderId || !paymentId || !signature || !/^[a-f0-9]{64}$/i.test(signature)) {
    return false;
  }

  const expectedSignature = crypto
    .createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');

  const expected = Buffer.from(expectedSignature, 'hex');
  const actual = Buffer.from(signature, 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

async function verifyCollegeRazorpaySignature(orderId, paymentId, signature, collegeId) {
  const config = await getCollegeRazorpayConfig(collegeId);
  return verifyRazorpaySignature(orderId, paymentId, signature, config.keySecret);
}

function getRazorpayWebhookSecret() {
  const secret = process.env.PLATFORM_RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) {
    const error = new Error('Razorpay webhook secret is not configured');
    error.statusCode = 503;
    throw error;
  }
  return secret;
}

function verifyRazorpayWebhookSignature(rawBody, signature, secret) {
  const webhookSecret = secret || getRazorpayWebhookSecret();
  if (!rawBody || !signature || !/^[a-f0-9]{64}$/i.test(signature)) {
    return false;
  }

  const expectedSignature = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');

  const expected = Buffer.from(expectedSignature, 'hex');
  const actual = Buffer.from(signature, 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

async function verifyCollegeWebhookSignature(rawBody, signature, collegeId) {
  if (!collegeId) return false;
  const config = await PaymentConfig.findOne({ collegeId });
  if (!config) return false;
  const secrets = config.getDecryptedSecrets();
  const secret = secrets.webhookSecret || '';
  if (!secret) return false;
  return verifyRazorpayWebhookSignature(rawBody, signature, secret);
}

async function fetchRazorpayOrder(orderId, collegeId = null) {
  if (!orderId) return null;
  const client = collegeId ? await getCollegeRazorpay(collegeId) : getRazorpay();
  return client.orders.fetch(orderId);
}

async function fetchRazorpayPayment(paymentId, collegeId = null) {
  if (!paymentId) return null;
  const client = collegeId ? await getCollegeRazorpay(collegeId) : getRazorpay();
  return client.payments.fetch(paymentId);
}

async function captureRazorpayPayment(paymentId, amountInPaise, currency = 'INR', collegeId = null) {
  if (!paymentId) return null;
  const client = collegeId ? await getCollegeRazorpay(collegeId) : getRazorpay();
  return client.payments.capture(paymentId, amountInPaise, currency);
}

function toLocalPaymentStatus(status) {
  if (status === 'captured') return 'captured';
  if (status === 'failed') return 'failed';
  if (status === 'refunded') return 'refunded';
  return 'created';
}

async function confirmRazorpayPayment(options) {
  const {
    orderId,
    paymentId,
    expectedAmount,
    currency = 'INR',
    collegeId = null,
  } = options || {};

  const [order, fetchedPayment] = await Promise.all([
    fetchRazorpayOrder(orderId, collegeId),
    fetchRazorpayPayment(paymentId, collegeId),
  ]);

  if (!fetchedPayment) {
    const error = new Error('Unable to fetch Razorpay payment');
    error.statusCode = 502;
    throw error;
  }

  if (orderId && fetchedPayment.order_id && fetchedPayment.order_id !== orderId) {
    const error = new Error('Razorpay payment does not match the order');
    error.statusCode = 400;
    throw error;
  }

  const expectedAmountInPaise = Math.round(Number(expectedAmount || 0) * 100);
  if (expectedAmountInPaise > 0) {
    if (order && Number(order.amount || 0) !== expectedAmountInPaise) {
      const error = new Error('Razorpay order amount does not match the expected amount');
      error.statusCode = 400;
      throw error;
    }

    if (Number(fetchedPayment.amount || 0) !== expectedAmountInPaise) {
      const error = new Error('Razorpay payment amount does not match the expected amount');
      error.statusCode = 400;
      throw error;
    }
  }

  let payment = fetchedPayment;
  if (payment.status === 'authorized') {
    payment = await captureRazorpayPayment(paymentId, expectedAmountInPaise || Number(payment.amount || 0), currency, collegeId);
  }

  return {
    order,
    payment,
    localStatus: toLocalPaymentStatus(payment.status),
  };
}

module.exports = {
  captureRazorpayPayment,
  confirmRazorpayPayment,
  fetchRazorpayOrder,
  fetchRazorpayPayment,
  getRazorpay,
  getPlatformRazorpayConfig,
  getRazorpayKeyId,
  getCollegeRazorpay,
  getCollegeRazorpayKeyId,
  getCollegeRazorpayConfig,
  hasActiveCollegePaymentConfig,
  toLocalPaymentStatus,
  verifyRazorpaySignature,
  verifyCollegeRazorpaySignature,
  verifyRazorpayWebhookSignature,
  verifyCollegeWebhookSignature,
};