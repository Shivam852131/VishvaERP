const express = require('express');
const { protect } = require('../middleware/auth');
const {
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
} = require('../controllers/subscriptionController');

const router = express.Router();

// Public endpoints - active plans & safe owner gateway availability
router.get('/plans', getPlans);
router.get('/gateway-status', getGatewayStatus);

// Protected endpoints - open to any authenticated college admin or user.
// Tenant/user ownership isolation is enforced inside resolveSubscriptionTarget().
router.use(protect);

router.post('/create-order', createOrder);
router.post('/verify', verifyPayment);
router.get('/status/:subscriptionId', getSubscriptionPaymentStatus);
router.get('/current', getSubscription);
router.get('/status', getSubscriptionStatus);
router.get('/payments', getPaymentHistory);
router.get('/receipts/:paymentId', getSubscriptionReceipt);
router.post('/cancel', cancelOwnSubscription);

module.exports = router;
