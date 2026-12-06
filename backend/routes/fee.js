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
  exportFeesCSV,
} = require('../controllers/feeController');
const { downloadFeeReceipt } = require('../controllers/reportController');

const router = express.Router();
const FINANCE_MANAGERS = ['collegeAdmin', 'superadmin', 'accountant'];

router.use(protect);
router.use(sameCollege);
router.use(requireSubscription);

router.route('/structures')
  .post(authorize('collegeAdmin', 'accountant'), createFeeStructure)
  // Fee pricing (components, late fees, caps, default discounts) is
  // configuration - staff only.
  .get(authorize(...FINANCE_MANAGERS, 'faculty'), getFeeStructures);

router.route('/structures/:id')
  .put(authorize('collegeAdmin', 'accountant'), updateFeeStructure)
  .delete(authorize('collegeAdmin', 'accountant'), deleteFeeStructure);

router.post('/structures/assign', authorize('collegeAdmin', 'accountant'), assignFeeStructure);

router.route('/')
  .post(authorize('collegeAdmin', 'accountant'), createFee)
  .get(authorize(...FINANCE_MANAGERS, 'student', 'parent'), getFees);

// Institution-wide revenue totals / collection rate - staff only.
router.get('/summary', authorize(...FINANCE_MANAGERS), getFeeSummary);
router.get('/analytics', authorize(...FINANCE_MANAGERS), getFeeAnalytics);

router.post('/bulk', authorize('collegeAdmin', 'accountant'), createBulkFees);
router.get('/assignable-students', authorize(...FINANCE_MANAGERS), getAssignableStudents);
router.get('/installments', authorize(...FINANCE_MANAGERS, 'student', 'parent'), getInstallments);

router.post('/late-fees/apply', authorize('collegeAdmin', 'accountant'), applyLateFees);
router.get('/export', authorize(...FINANCE_MANAGERS), exportFeesCSV);

// Mount Android static fee/receipt/refund/settlement routes BEFORE /:id catch-all
router.use('/', require('./paymentsAndroid').feesAndroidRouter);

router.get('/:id', getFeeById);
router.get('/:id/receipt', downloadFeeReceipt);
router.post('/:id/pay', authorize('collegeAdmin', 'accountant'), payFee);
router.post('/:id/create-order', authorize('collegeAdmin', 'accountant', 'student', 'parent'), createFeeOrder);
router.get('/:id/payment-status', authorize('collegeAdmin', 'accountant', 'student', 'parent'), getFeePaymentStatus);
router.post('/verify-payment', authorize('collegeAdmin', 'accountant', 'student', 'parent'), verifyFeePayment);

router.put('/:id/installments/:installmentId', authorize('collegeAdmin', 'accountant'), updateInstallment);
router.post('/:id/installments/:installmentId/create-order', authorize('collegeAdmin', 'accountant', 'student', 'parent'), createInstallmentOrder);

router.post('/:id/waive', authorize('collegeAdmin', 'accountant'), waiveFee);
router.post('/:id/discount', authorize('collegeAdmin', 'accountant'), applyDiscount);

module.exports = router;
