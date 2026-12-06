const express = require('express');
const { protect } = require('../middleware/auth');
const { authorize, sameCollege } = require('../middleware/rbac');
const { requireSubscription } = require('../middleware/subscription');
const {
  createFeeStructure, getFeeStructures, updateFeeStructure, deleteFeeStructure,
  assignFeeStructure,
  createFee, getFees, getFeeById, payFee, createBulkFees,
  createFeeOrder, verifyFeePayment, getFeePaymentStatus,
  getInstallments, updateInstallment, createInstallmentOrder,
  applyLateFees, waiveFee, applyDiscount,
  getFeeAnalytics, getFeeSummary,
  getAssignableStudents,
  getStudentLedger,
  sendBulkFeeReminders,
  exportFeesCSV,
} = require('../controllers/feeController');
const { downloadFeeReceipt } = require('../controllers/reportController');

const router = express.Router();
const FINANCE_MANAGERS = ['collegeAdmin', 'superadmin', 'accountant'];

router.use(protect);
router.use(sameCollege);
router.use(requireSubscription);

router.route('/structures')
  .post(authorize(...FINANCE_MANAGERS), createFeeStructure)
  // Fee pricing (components, late fees, caps, default discounts) is
  // configuration - staff only.
  .get(authorize(...FINANCE_MANAGERS, 'faculty'), getFeeStructures);

router.route('/structures/:id')
  .put(authorize(...FINANCE_MANAGERS), updateFeeStructure)
  .delete(authorize(...FINANCE_MANAGERS), deleteFeeStructure);

router.post('/structures/assign', authorize(...FINANCE_MANAGERS), assignFeeStructure);

router.route('/')
  .post(authorize(...FINANCE_MANAGERS), createFee)
  .get(authorize(...FINANCE_MANAGERS, 'student', 'parent'), getFees);

// Institution-wide revenue totals / collection rate - staff only.
router.get('/summary', authorize(...FINANCE_MANAGERS), getFeeSummary);
router.get('/analytics', authorize(...FINANCE_MANAGERS), getFeeAnalytics);
router.get('/ledger/:studentId', authorize(...FINANCE_MANAGERS, 'student', 'parent'), getStudentLedger);

router.post('/bulk', authorize(...FINANCE_MANAGERS), createBulkFees);
router.post('/bulk-reminder', authorize(...FINANCE_MANAGERS), sendBulkFeeReminders);
router.get('/assignable-students', authorize(...FINANCE_MANAGERS), getAssignableStudents);
router.get('/installments', authorize(...FINANCE_MANAGERS, 'student', 'parent'), getInstallments);

router.post('/late-fees/apply', authorize(...FINANCE_MANAGERS), applyLateFees);
router.get('/export', authorize(...FINANCE_MANAGERS), exportFeesCSV);

// Mount Android static fee/receipt/refund/settlement routes BEFORE /:id catch-all
router.use('/', require('./paymentsAndroid').feesAndroidRouter);

router.get('/:id', getFeeById);
router.get('/:id/receipt', downloadFeeReceipt);
router.post('/:id/pay', authorize(...FINANCE_MANAGERS), payFee);
router.post('/:id/create-order', authorize(...FINANCE_MANAGERS, 'student', 'parent'), createFeeOrder);
router.get('/:id/payment-status', authorize(...FINANCE_MANAGERS, 'student', 'parent'), getFeePaymentStatus);
router.post('/verify-payment', authorize(...FINANCE_MANAGERS, 'student', 'parent'), verifyFeePayment);

router.put('/:id/installments/:installmentId', authorize(...FINANCE_MANAGERS), updateInstallment);
router.post('/:id/installments/:installmentId/create-order', authorize(...FINANCE_MANAGERS, 'student', 'parent'), createInstallmentOrder);

router.post('/:id/waive', authorize(...FINANCE_MANAGERS), waiveFee);
router.post('/:id/discount', authorize(...FINANCE_MANAGERS), applyDiscount);

module.exports = router;
