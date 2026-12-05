const mongoose = require('mongoose');

const feePaymentSchema = new mongoose.Schema({
  feePaymentId: { type: String, index: true },
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  studentId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  feeId: { type: mongoose.Schema.Types.Mixed, default: null },
  amount: { type: Number, required: true },
  amountSource: { type: String, default: 'fee_record' },
  currency: { type: String, default: 'INR' },
  feeType: { type: String, default: 'general' },
  academicYear: { type: String, default: '' },
  semester: { type: mongoose.Schema.Types.Mixed, default: '' },
  orderId: { type: String, index: true },
  razorpayOrderId: { type: String, index: true },
  razorpayPaymentId: { type: String, index: true },
  status: { type: String, default: 'captured', index: true },
  receipt: { type: String },
  paidAt: { type: String },
  refundId: { type: String, default: null },
  refundAmount: { type: Number, default: null },
  refundStatus: { type: String, default: null },
  refundReason: { type: String, default: null },
  refundedAt: { type: String, default: null },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { timestamps: true, collection: 'fee_payments' });

feePaymentSchema.index({ collegeId: 1, createdAt: -1 });

const paymentReceiptSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  feeId: { type: mongoose.Schema.Types.Mixed, required: true },
  userId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  amount: { type: Number, required: true },
  razorpayPaymentId: { type: String, index: true },
  receiptNo: { type: String },
  date: { type: String, default: () => new Date().toISOString() },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { timestamps: true, collection: 'payment_receipts' });

const processedPaymentSchema = new mongoose.Schema({
  paymentId: { type: String, required: true, unique: true },
  collegeId: { type: mongoose.Schema.Types.Mixed, default: null },
  source: { type: String, default: 'verify' },
  claimedAt: { type: Date, default: Date.now },
}, { collection: 'processed_payments' });

const webhookLogSchema = new mongoose.Schema({
  event: { type: String, default: 'unknown' },
  eventId: { type: String, index: true },
  razorpayPaymentId: { type: String, index: true },
  razorpayOrderId: { type: String },
  collegeId: { type: mongoose.Schema.Types.Mixed, default: null },
  status: { type: String, default: 'received' },
  signatureVerified: { type: Boolean, default: false },
  payloadSummary: { type: mongoose.Schema.Types.Mixed, default: {} },
  error: { type: String, default: null },
  createdAt: { type: String, default: () => new Date().toISOString() },
}, { collection: 'webhook_logs' });

const walletTransactionSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  type: { type: String, enum: ['credit', 'debit'], required: true },
  amount: { type: Number, required: true, min: 0 },
  balanceAfter: { type: Number, default: 0 },
  referenceId: { type: String },
  description: { type: String },
}, { timestamps: true, collection: 'wallet_transactions' });

const walletTopupOrderSchema = new mongoose.Schema({
  collegeId: { type: mongoose.Schema.Types.Mixed, required: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  razorpayOrderId: { type: String, required: true, unique: true },
  amount: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ['created', 'paid', 'failed'], default: 'created' },
  razorpayPaymentId: { type: String },
}, { timestamps: true, collection: 'wallet_topup_orders' });

module.exports = {
  FeePayment: mongoose.models.FeePayment || mongoose.model('FeePayment', feePaymentSchema),
  PaymentReceipt: mongoose.models.PaymentReceipt || mongoose.model('PaymentReceipt', paymentReceiptSchema),
  ProcessedPayment: mongoose.models.ProcessedPayment || mongoose.model('ProcessedPayment', processedPaymentSchema),
  WebhookLog: mongoose.models.WebhookLog || mongoose.model('WebhookLog', webhookLogSchema),
  WalletTransaction: mongoose.models.WalletTransaction || mongoose.model('WalletTransaction', walletTransactionSchema),
  WalletTopupOrder: mongoose.models.WalletTopupOrder || mongoose.model('WalletTopupOrder', walletTopupOrderSchema),
};
