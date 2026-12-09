const asyncHandler = require('../middleware/asyncHandler');
const mongoose = require('mongoose');
const Subscription = require('../models/Subscription');
const Payment = require('../models/Payment');
const College = require('../models/College');
const { generateSubscriptionReceipt } = require('../services/pdfService');
const { emitDataChange } = require('../utils/realtime');
const {
  confirmRazorpayPayment,
  getSafePlatformGatewayStatus,
} = require('../services/razorpayService');
const {
  getSubscriptionPlans,
  resolveSubscriptionTarget,
  serializeSubscription,
  createSubscriptionOrderForUser,
  activateSubscriptionRecord,
  markSubscriptionPaymentFailed,
  verifyAndActivateSubscriptionPurchase,
} = require('../services/subscriptionService');

async function getFallbackCollegeSubscription(collegeId) {
  if (!collegeId) return null;
  const college = await College.findById(collegeId).select('plan planExpiry').lean();
  if (!college?.planExpiry || college.planExpiry <= new Date()) {
    return null;
  }

  return {
    id: null,
    collegeId,
    plan: college.plan || 'basic',
    status: 'active',
    startDate: null,
    endDate: college.planExpiry,
    billingCycle: 'monthly',
    amount: 0,
    ownerGateway: true,
    isActive: true,
  };
}

// @desc    Get available plans, pricing & safe Owner Razorpay availability
const getPlans = asyncHandler(async (req, res) => {
  const [plans, gateway] = await Promise.all([
    getSubscriptionPlans({ includeInactive: false }),
    getSafePlatformGatewayStatus(),
  ]);

  res.json({
    success: true,
    plans,
    ownerGateway: {
      configured: gateway.configured,
      enabled: gateway.enabled,
      status: gateway.status,
      mode: gateway.mode,
      accountLabel: gateway.accountLabel,
      ownerName: gateway.ownerName,
    },
  });
});

// @desc    Public/authenticated Owner Subscription Razorpay status (never leaks secrets)
const getGatewayStatus = asyncHandler(async (req, res) => {
  const gateway = await getSafePlatformGatewayStatus();
  res.json({
    success: true,
    gateway: {
      configured: gateway.configured,
      enabled: gateway.enabled,
      status: gateway.status,
      mode: gateway.mode,
      accountLabel: gateway.accountLabel,
      ownerName: gateway.ownerName,
    },
  });
});

// @desc    Create Razorpay order using Super Admin Owner Razorpay account
const createOrder = asyncHandler(async (req, res) => {
  const { plan, billingCycle = 'monthly', collegeId } = req.body || {};
  const result = await createSubscriptionOrderForUser(req, {
    planId: plan,
    billingCycle,
    collegeId,
  });

  res.status(201).json({
    success: true,
    message: 'Order created via Owner Razorpay account',
    order: {
      id: result.order.id,
      amount: result.amountInPaise,
      currency: 'INR',
    },
    orderId: result.order.id,
    amount: result.amountInPaise,
    amountInr: result.amount,
    currency: 'INR',
    subscriptionId: result.subscription._id,
    plan: result.plan.id,
    billingCycle: result.billingCycle,
    key: result.config.keyId,
    keyId: result.config.keyId,
    mode: result.config.mode,
    ownerAccount: {
      label: result.config.accountLabel,
      name: result.config.ownerName,
    },
    prefill: {
      name: req.user?.name || '',
      email: req.user?.email || '',
      contact: req.user?.phone || '',
    },
  });
});

// @desc    Verify payment against Owner Razorpay secret and activate subscription
const verifyPayment = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const razorpayOrderId = body.razorpayOrderId || body.razorpay_order_id;
  const razorpayPaymentId = body.razorpayPaymentId || body.razorpay_payment_id;
  const razorpaySignature = body.razorpaySignature || body.razorpay_signature;

  const result = await verifyAndActivateSubscriptionPurchase(req, {
    subscriptionId: body.subscriptionId,
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
    plan: body.plan,
    billingCycle: body.billingCycle,
  });

  res.json({
    success: true,
    alreadyProcessed: Boolean(result.alreadyProcessed),
    message: result.alreadyProcessed ? 'Subscription already activated' : 'Subscription activated',
    subscription: result.subscription,
  });
});

// @desc    Get live Razorpay payment status for a subscription order
const getSubscriptionPaymentStatus = asyncHandler(async (req, res) => {
  const target = resolveSubscriptionTarget(req);
  const subscription = await Subscription.findOne({
    _id: req.params.subscriptionId,
    ...target.ownerFilter,
  });

  if (!subscription) {
    return res.status(404).json({ success: false, message: 'Subscription not found' });
  }

  let payment = subscription.razorpayPaymentId
    ? await Payment.findOne({
      ...target.ownerFilter,
      type: 'subscription',
      referenceId: subscription._id,
      razorpayPaymentId: subscription.razorpayPaymentId,
    })
    : await Payment.findOne({
      ...target.ownerFilter,
      type: 'subscription',
      referenceId: subscription._id,
      razorpayOrderId: subscription.razorpayOrderId,
    });

  let razorpayOrder = null;
  let razorpayPayment = null;

  try {
    const lookupPaymentId = payment?.razorpayPaymentId || req.query.razorpayPaymentId;
    if (subscription.razorpayOrderId && lookupPaymentId && payment?.status !== 'captured') {
      const confirmation = await confirmRazorpayPayment({
        orderId: subscription.razorpayOrderId,
        paymentId: lookupPaymentId,
        expectedAmount: subscription.amount,
        currency: subscription.currency,
        usePlatformGateway: true,
      });
      razorpayOrder = confirmation.order;
      razorpayPayment = confirmation.payment;

      if (confirmation.localStatus === 'captured') {
        const gwStatus = await getSafePlatformGatewayStatus();
        await activateSubscriptionRecord(req, subscription, {
          razorpayPaymentId: razorpayPayment.id,
          razorpaySignature: subscription.razorpaySignature,
          receiptNo: payment?.receiptNo || `PAY-SUB-${Date.now()}`,
          gatewayKeyId: gwStatus.keyId || subscription.gatewayKeyId,
          ownerAccountLabel: gwStatus.accountLabel,
          mode: gwStatus.mode || subscription.mode,
          orderStatus: razorpayOrder?.status,
          paymentStatus: razorpayPayment.status,
          paymentMethod: razorpayPayment.method,
          email: razorpayPayment.email,
          contact: razorpayPayment.contact,
        });
      } else if (confirmation.localStatus === 'failed') {
        await markSubscriptionPaymentFailed(req, subscription, 'Razorpay marked the payment as failed', {
          razorpayPaymentId: razorpayPayment.id,
        });
      }

      payment = await Payment.findOne({
        ...target.ownerFilter,
        type: 'subscription',
        razorpayOrderId: subscription.razorpayOrderId,
      });
    }
  } catch (error) {
    if (error.statusCode && error.statusCode < 500) {
      throw error;
    }
  }

  res.json({
    success: true,
    subscription: serializeSubscription(subscription),
    payment: payment
      ? {
        id: String(payment._id),
        status: payment.status,
        paymentId: payment.razorpayPaymentId,
        orderId: payment.razorpayOrderId,
        receiptNo: payment.receiptNo,
        amount: payment.amount,
      }
      : null,
    razorpay: {
      orderStatus: razorpayOrder?.status || null,
      paymentStatus: razorpayPayment?.status || null,
    },
  });
});

// @desc    Get current active subscription for college or user
const getSubscription = asyncHandler(async (req, res) => {
  const target = resolveSubscriptionTarget(req);
  const subscription = await Subscription.findOne({
    ...target.ownerFilter,
    status: { $in: ['active', 'created'] },
  }).sort({ status: 1, createdAt: -1 });

  if (!subscription) {
    const fallbackSubscription = await getFallbackCollegeSubscription(target.collegeId);
    return res.json({
      success: true,
      subscription: fallbackSubscription,
      isActive: Boolean(fallbackSubscription?.isActive),
    });
  }

  res.json({
    success: true,
    subscription: serializeSubscription(subscription),
  });
});

// @desc    Get payment history for current college or user
const getPaymentHistory = asyncHandler(async (req, res) => {
  const target = resolveSubscriptionTarget(req);
  const payments = await Payment.find({
    ...target.ownerFilter,
    type: 'subscription',
  }).sort({ createdAt: -1 }).lean();

  const subscriptionIds = payments.map((payment) => payment.referenceId).filter(Boolean);
  const subscriptions = await Subscription.find({ _id: { $in: subscriptionIds } })
    .select('plan billingCycle startDate endDate')
    .lean();
  const subscriptionById = new Map(subscriptions.map((subscription) => [String(subscription._id), subscription]));

  const normalizedPayments = payments.map((payment) => {
    const subscription = payment.referenceId ? subscriptionById.get(String(payment.referenceId)) : null;
    const status = payment.status === 'captured' ? 'success' : payment.status;

    return {
      id: String(payment._id),
      date: payment.createdAt,
      plan: payment.metadata?.plan || subscription?.plan || 'subscription',
      billingCycle: payment.metadata?.billingCycle || subscription?.billingCycle || '',
      amount: payment.amount,
      currency: payment.currency,
      paymentId: payment.razorpayPaymentId || payment.receiptNo || String(payment._id),
      receiptNo: payment.receiptNo,
      status,
      ownerGateway: payment.ownerGateway !== false,
      ownerAccountLabel: payment.metadata?.ownerAccountLabel || 'Vishva ERP Owner Account',
      description: payment.description,
    };
  });

  res.json({ success: true, payments: normalizedPayments });
});

// @desc    Download subscription receipt
const getSubscriptionReceipt = asyncHandler(async (req, res) => {
  const target = resolveSubscriptionTarget(req);
  const { paymentId } = req.params;
  const paymentLookup = [{ razorpayPaymentId: paymentId }, { receiptNo: paymentId }];
  if (mongoose.Types.ObjectId.isValid(paymentId)) {
    paymentLookup.push({ _id: paymentId });
  }

  const payment = await Payment.findOne({
    ...target.ownerFilter,
    type: 'subscription',
    $or: paymentLookup,
  }).lean();

  if (!payment) {
    return res.status(404).json({ success: false, message: 'Receipt not found' });
  }

  const [college, subscription] = await Promise.all([
    payment.collegeId ? College.findById(payment.collegeId).lean() : null,
    payment.referenceId ? Subscription.findById(payment.referenceId).lean() : null,
  ]);

  const pdfBuffer = await generateSubscriptionReceipt(payment, req.user, college, subscription);
  const fileName = `subscription-receipt-${payment.receiptNo || payment._id}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename=${fileName}`);
  res.send(pdfBuffer);
});

// @desc    Quick subscription status check
const getSubscriptionStatus = asyncHandler(async (req, res) => {
  const target = resolveSubscriptionTarget(req);
  const subscription = await Subscription.findOne({
    ...target.ownerFilter,
    status: 'active',
    endDate: { $gt: new Date() },
  }).select('plan endDate billingCycle status');

  const isActive = Boolean(subscription);
  const fallbackSubscription = !isActive ? await getFallbackCollegeSubscription(target.collegeId) : null;

  res.json({
    success: true,
    isActive: isActive || Boolean(fallbackSubscription?.isActive),
    subscription: isActive
      ? { plan: subscription.plan, endDate: subscription.endDate, billingCycle: subscription.billingCycle }
      : fallbackSubscription
        ? { plan: fallbackSubscription.plan, endDate: fallbackSubscription.endDate, billingCycle: fallbackSubscription.billingCycle }
        : null,
  });
});

// @desc    Cancel current active subscription for college or user
const cancelOwnSubscription = asyncHandler(async (req, res) => {
  const target = resolveSubscriptionTarget(req);
  const subscription = await Subscription.findOne({
    ...target.ownerFilter,
    status: 'active',
  }).sort({ endDate: -1 });

  if (!subscription) {
    return res.status(404).json({ success: false, message: 'No active subscription found' });
  }

  subscription.status = 'cancelled';
  await subscription.save();

  emitDataChange(req, {
    collegeId: subscription.collegeId ? String(subscription.collegeId) : undefined,
    userIds: subscription.userId ? [String(subscription.userId)] : [],
    roles: ['superadmin', 'super_admin', 'collegeAdmin', 'college_admin'],
    resource: 'subscriptions',
    action: 'cancelled',
    subscriptionId: String(subscription._id),
  });

  res.json({
    success: true,
    message: 'Subscription cancelled',
    subscription: serializeSubscription(subscription),
  });
});

module.exports = {
  getPlans,
  getGatewayStatus,
  createOrder,
  verifyPayment,
  getSubscriptionPaymentStatus,
  getSubscription,
  getPaymentHistory,
  getSubscriptionStatus,
  getSubscriptionReceipt,
  cancelOwnSubscription,
};
