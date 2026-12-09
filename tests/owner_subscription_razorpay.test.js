process.env.DISABLE_AUTO_START = 'true';
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'owner-sub-test-jwt-secret-0123456789abcdef';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'owner-sub-test-refresh-secret-0123456789';
process.env.MASTER_ENCRYPTION_KEY = process.env.MASTER_ENCRYPTION_KEY || 'owner-sub-test-master-key-0123456789abcd';
process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/vishva_erp_owner_sub_test';

// Ensure no .env Razorpay credentials leak into fail-closed test #1
delete process.env.PLATFORM_RAZORPAY_KEY_ID;
delete process.env.PLATFORM_RAZORPAY_KEY_SECRET;
delete process.env.PLATFORM_RAZORPAY_WEBHOOK_SECRET;
delete process.env.RAZORPAY_KEY_ID;
delete process.env.RAZORPAY_KEY_SECRET;
delete process.env.RAZORPAY_WEBHOOK_SECRET;

const assert = require('assert');
const crypto = require('crypto');
const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../backend/server');

// Clear .env Razorpay fallback vars loaded by dotenv inside server.js so fail-closed test #1 verifies unconfigured state
delete process.env.PLATFORM_RAZORPAY_KEY_ID;
delete process.env.PLATFORM_RAZORPAY_KEY_SECRET;
delete process.env.PLATFORM_RAZORPAY_WEBHOOK_SECRET;
delete process.env.RAZORPAY_KEY_ID;
delete process.env.RAZORPAY_KEY_SECRET;
delete process.env.RAZORPAY_WEBHOOK_SECRET;
const User = require('../backend/models/User');
const College = require('../backend/models/College');
const PaymentConfig = require('../backend/models/PaymentConfig');
const PlatformSetting = require('../backend/models/PlatformSetting');
const Subscription = require('../backend/models/Subscription');
const Payment = require('../backend/models/Payment');

let passed = 0;
let total = 0;

async function test(name, fn) {
  total++;
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${name}: ${err.stack || err.message}`);
  }
}

function signPayment(orderId, paymentId, secret) {
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

function signWebhook(payload, secret) {
  const raw = Buffer.isBuffer(payload) ? payload : Buffer.from(JSON.stringify(payload));
  return crypto.createHmac('sha256', secret).update(raw).digest('hex');
}

async function runSuite() {
  console.log('\n===============================================================');
  console.log(' VISHVA ERP - OWNER RAZORPAY & SUBSCRIPTION E2E TEST SUITE');
  console.log('===============================================================\n');

  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.db.dropDatabase();

  const state = {
    ownerKeyId: 'rzp_test_owner123456',
    ownerKeySecret: 'owner_secret_super_987654',
    ownerWhSecret: 'owner_wh_secret_12345',
    collegeAKeySecret: 'collegeA_fee_secret_abcdef',
    collegeAWhSecret: 'collegeA_wh_secret_abcdef',
  };

  try {
    await test('Bootstrap Super Admin, College Admin A/B, and individual User without college', async () => {
      await User.create({
        name: 'Platform Owner SA',
        email: 'sa@vishvaowner.edu',
        password: 'Password@123',
        role: 'superadmin',
        status: 'active',
        isActive: true,
      });

      const saLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'sa@vishvaowner.edu', password: 'Password@123' });
      assert.strictEqual(saLogin.status, 200, saLogin.text);
      state.saToken = saLogin.body.token;

      const regA = await request(app)
        .post('/api/auth/register')
        .set('X-Client-Dialect', 'android')
        .send({
          name: 'Admin Alpha',
          email: 'admina@ownersub.edu',
          password: 'Password@123',
          role: 'college_admin',
          collegeName: 'Alpha Institute',
        });
      assert.strictEqual(regA.status, 201, regA.text);
      state.adminAToken = regA.body.token;
      state.collegeAId = String(regA.body.user.collegeId || regA.body.user.college_id);

      const regB = await request(app)
        .post('/api/auth/register')
        .set('X-Client-Dialect', 'website')
        .send({
          name: 'Admin Beta',
          email: 'adminb@ownersub.edu',
          password: 'Password@123',
          role: 'collegeAdmin',
          collegeName: 'Beta Institute',
        });
      assert.strictEqual(regB.status, 201, regB.text);
      state.adminBToken = regB.body.token;
      state.collegeBId = String(regB.body.user.collegeId || regB.body.user.college_id);

      // College A configures its own per-college Razorpay (distinct from Owner Razorpay)
      await PaymentConfig.create({
        collegeId: state.collegeAId,
        keyId: 'rzp_test_colA_fees',
        keySecret: state.collegeAKeySecret,
        webhookSecret: state.collegeAWhSecret,
        mode: 'test',
        status: 'active',
      });

      // Individual User (without collegeId)
      const soloUser = await User.create({
        name: 'Solo Learner',
        email: 'solo@ownersub.edu',
        password: 'Password@123',
        role: 'student',
        collegeId: null,
        status: 'active',
        isActive: true,
      });
      state.soloUserId = String(soloUser._id);

      const soloLogin = await request(app)
        .post('/api/auth/login')
        .set('X-Client-Dialect', 'android')
        .send({ email: 'solo@ownersub.edu', password: 'Password@123' });
      assert.strictEqual(soloLogin.status, 200, soloLogin.text);
      state.soloToken = soloLogin.body.token;
    });

    await test('Fail closed before Owner Razorpay is configured by Super Admin', async () => {
      const orderAttempt = await request(app)
        .post('/api/subscription/create-order')
        .set('Authorization', `Bearer ${state.adminAToken}`)
        .send({ plan: 'basic', billingCycle: 'monthly' });
      assert.strictEqual(orderAttempt.status, 503, orderAttempt.text);
    });

    await test('Non-superadmin cannot configure Owner Subscription Razorpay', async () => {
      const forbidden = await request(app)
        .post('/api/super-admin/subscription-gateway')
        .set('Authorization', `Bearer ${state.adminAToken}`)
        .send({ keyId: state.ownerKeyId, keySecret: state.ownerKeySecret });
      assert.strictEqual(forbidden.status, 403);
    });

    await test('Super Admin saves encrypted Owner Razorpay, verifies & tests pause/resume toggle', async () => {
      const saveRes = await request(app)
        .post('/api/super-admin/subscription-gateway')
        .set('Authorization', `Bearer ${state.saToken}`)
        .send({
          accountLabel: 'Vishva Owner Account',
          ownerName: 'Shivam Owner',
          ownerEmail: 'owner@vishvaerp.com',
          mode: 'test',
          keyId: state.ownerKeyId,
          keySecret: state.ownerKeySecret,
          webhookSecret: state.ownerWhSecret,
        });
      assert.strictEqual(saveRes.status, 200, saveRes.text);
      assert.strictEqual(saveRes.body.gateway.configured, true);
      assert.strictEqual(saveRes.body.gateway.keyId, state.ownerKeyId);
      assert.strictEqual(saveRes.body.gateway.source, 'superadmin_db');
      assert(!saveRes.body.gateway.keySecret, 'raw keySecret must never leak in API response');

      // Raw DB record must encrypt secrets (never store plaintext)
      const rawSetting = await PlatformSetting.findOne({ key: 'platform' }).lean();
      assert.notStrictEqual(rawSetting.subscriptionGateway.keySecret, state.ownerKeySecret);
      assert.notStrictEqual(rawSetting.subscriptionGateway.webhookSecret, state.ownerWhSecret);

      const verifyRes = await request(app)
        .post('/api/super-admin/subscription-gateway/verify')
        .set('Authorization', `Bearer ${state.saToken}`)
        .send({});
      assert.strictEqual(verifyRes.status, 200, verifyRes.text);

      // Pause blocks new checkouts cleanly with 503
      const pauseRes = await request(app)
        .post('/api/super-admin/subscription-gateway/toggle')
        .set('Authorization', `Bearer ${state.saToken}`)
        .send({ enabled: false });
      assert.strictEqual(pauseRes.status, 200);
      assert.strictEqual(pauseRes.body.gateway.enabled, false);

      const blockedOrder = await request(app)
        .post('/api/subscription/create-order')
        .set('Authorization', `Bearer ${state.adminAToken}`)
        .send({ plan: 'basic' });
      assert.strictEqual(blockedOrder.status, 503);

      // Re-enable
      const enableRes = await request(app)
        .post('/api/super-admin/subscription-gateway/toggle')
        .set('Authorization', `Bearer ${state.saToken}`)
        .send({ enabled: true });
      assert.strictEqual(enableRes.status, 200);
      assert.strictEqual(enableRes.body.gateway.enabled, true);
    });

    await test('Super Admin updates plan pricing & clients receive live prices + owner gateway status', async () => {
      const updatePlans = await request(app)
        .put('/api/super-admin/subscription-plans')
        .set('Authorization', `Bearer ${state.saToken}`)
        .send({
          plans: [
            { id: 'basic', name: 'Basic', monthlyPrice: 1299, quarterlyPrice: 3499, halfYearlyPrice: 6499, yearlyPrice: 11999, studentLimit: 500, active: true },
            { id: 'pro', name: 'Professional', monthlyPrice: 3499, quarterlyPrice: 9499, halfYearlyPrice: 17499, yearlyPrice: 32999, studentLimit: 2000, active: true },
            { id: 'enterprise', name: 'Enterprise', monthlyPrice: 8999, quarterlyPrice: 24999, halfYearlyPrice: 44999, yearlyPrice: 84999, studentLimit: -1, active: true },
          ],
        });
      assert.strictEqual(updatePlans.status, 200, updatePlans.text);

      const plansRes = await request(app).get('/api/subscription/plans');
      assert.strictEqual(plansRes.status, 200, plansRes.text);
      const proPlan = plansRes.body.plans.find((p) => p.id === 'pro');
      assert.strictEqual(proPlan.monthlyPrice, 3499);
      assert.strictEqual(plansRes.body.ownerGateway.accountLabel, 'Vishva Owner Account');
    });

    await test('College Admin buys Pro via Android (/api/subscription/*) paying Owner Razorpay (not college fee Razorpay)', async () => {
      const orderRes = await request(app)
        .post('/api/subscription/create-order')
        .set('Authorization', `Bearer ${state.adminAToken}`)
        .send({ plan: 'pro', billingCycle: 'monthly' });
      assert.strictEqual(orderRes.status, 200, orderRes.text);
      assert.strictEqual(orderRes.body.keyId, state.ownerKeyId);
      assert.strictEqual(orderRes.body.amount, 349900);
      assert.strictEqual(orderRes.body.ownerAccount.label, 'Vishva Owner Account');

      state.colAOrderId = orderRes.body.orderId;
      state.colASubId = orderRes.body.subscriptionId;
      state.colAPayId = `pay_colA_${Date.now()}`;

      // Signing with College A's OWN fee secret MUST fail 403!
      const badSig = signPayment(state.colAOrderId, state.colAPayId, state.collegeAKeySecret);
      const badVerify = await request(app)
        .post('/api/subscription/verify')
        .set('Authorization', `Bearer ${state.adminAToken}`)
        .send({
          plan: 'pro',
          billingCycle: 'monthly',
          subscriptionId: state.colASubId,
          razorpayOrderId: state.colAOrderId,
          razorpayPaymentId: state.colAPayId,
          razorpaySignature: badSig,
        });
      assert.strictEqual(badVerify.status, 403);

      // Signing with Super Admin Owner's Razorpay secret succeeds!
      const ownerSig = signPayment(state.colAOrderId, state.colAPayId, state.ownerKeySecret);
      const okVerify = await request(app)
        .post('/api/subscription/verify')
        .set('Authorization', `Bearer ${state.adminAToken}`)
        .send({
          plan: 'pro',
          billingCycle: 'monthly',
          subscriptionId: state.colASubId,
          razorpayOrderId: state.colAOrderId,
          razorpayPaymentId: state.colAPayId,
          razorpaySignature: ownerSig,
        });
      assert.strictEqual(okVerify.status, 200, okVerify.text);
      assert.strictEqual(okVerify.body.subscription.status, 'active');

      const colA = await College.findById(state.collegeAId).lean();
      assert.strictEqual(colA.plan, 'pro');

      const payDoc = await Payment.findOne({ razorpayOrderId: state.colAOrderId }).lean();
      assert.strictEqual(payDoc.status, 'captured');
      assert.strictEqual(payDoc.ownerGateway, true);
      assert.strictEqual(payDoc.gatewayKeyId, state.ownerKeyId);
      assert.strictEqual(payDoc.amount, 3499);
    });

    await test('Individual user without collegeId buys Basic via /api/subscriptions/* paying Owner Razorpay', async () => {
      const orderRes = await request(app)
        .post('/api/subscriptions/create-order')
        .set('Authorization', `Bearer ${state.soloToken}`)
        .send({ plan: 'basic', billingCycle: 'yearly' });
      assert.strictEqual(orderRes.status, 201, orderRes.text);
      assert.strictEqual(orderRes.body.key, state.ownerKeyId);
      assert.strictEqual(orderRes.body.amount, 1199900);

      const soloOrderId = orderRes.body.order.id;
      const soloSubId = orderRes.body.subscriptionId;
      const soloPayId = `pay_solo_${Date.now()}`;
      const soloSig = signPayment(soloOrderId, soloPayId, state.ownerKeySecret);

      const verifyRes = await request(app)
        .post('/api/subscriptions/verify')
        .set('Authorization', `Bearer ${state.soloToken}`)
        .send({
          plan: 'basic',
          billingCycle: 'yearly',
          subscriptionId: soloSubId,
          razorpayOrderId: soloOrderId,
          razorpayPaymentId: soloPayId,
          razorpaySignature: soloSig,
        });
      assert.strictEqual(verifyRes.status, 200, verifyRes.text);
      assert.strictEqual(verifyRes.body.subscription.status, 'active');

      // User can read their own current subscription & payments
      const curRes = await request(app)
        .get('/api/subscriptions/current')
        .set('Authorization', `Bearer ${state.soloToken}`);
      assert.strictEqual(curRes.status, 200);
      assert.strictEqual(curRes.body.subscription.plan, 'basic');
    });

    await test('Cross-tenant guard blocks College Admin B from checking College A subscription', async () => {
      const cross = await request(app)
        .get(`/api/subscriptions/status/${state.colASubId}`)
        .set('Authorization', `Bearer ${state.adminBToken}`);
      assert.strictEqual(cross.status, 404);
    });

    await test('Super Admin sees all Owner Razorpay payments & manages subscriptions', async () => {
      const payLedger = await request(app)
        .get('/api/super-admin/subscriptions/payments')
        .set('Authorization', `Bearer ${state.saToken}`);
      assert.strictEqual(payLedger.status, 200, payLedger.text);
      assert.strictEqual(payLedger.body.summary.capturedCount, 2);
      assert.strictEqual(payLedger.body.summary.totalCollected, 3499 + 11999);

      const extendRes = await request(app)
        .patch(`/api/super-admin/subscriptions/${state.colASubId}/status`)
        .set('Authorization', `Bearer ${state.saToken}`)
        .send({ extendMonths: 2 });
      assert.strictEqual(extendRes.status, 200, extendRes.text);
      assert.strictEqual(extendRes.body.subscription.status, 'active');
    });

    await test('Webhook routes Owner subscription webhook by Owner secret while fee webhooks remain isolated per college', async () => {
      const subWhPayload = {
        id: 'evt_owner_sub_1',
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: `pay_wh_${Date.now()}`,
              order_id: state.colAOrderId,
              amount: 349900,
              status: 'captured',
              notes: {
                collegeId: state.collegeAId,
                purpose: 'erp_subscription',
                ownerGateway: 'true',
              },
            },
          },
        },
      };
      const ownerWhSig = signWebhook(subWhPayload, state.ownerWhSecret);
      const subWhRes = await request(app)
        .post('/api/webhooks/razorpay')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', ownerWhSig)
        .send(JSON.stringify(subWhPayload));
      assert.strictEqual(subWhRes.status, 200, subWhRes.text);

      // College A fee webhook signed by OWNER secret MUST fail closed 403!
      const feeWhPayload = {
        id: 'evt_fee_forged_1',
        event: 'payment.captured',
        payload: {
          payment: {
            entity: {
              id: `pay_fee_${Date.now()}`,
              order_id: 'order_fee_fake',
              amount: 50000,
              status: 'captured',
              notes: { collegeId: state.collegeAId, feeId: new mongoose.Types.ObjectId().toString() },
            },
          },
        },
      };
      const forgedFeeSig = signWebhook(feeWhPayload, state.ownerWhSecret);
      const feeWhRes = await request(app)
        .post('/api/webhooks/razorpay')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', forgedFeeSig)
        .send(JSON.stringify(feeWhPayload));
      assert.strictEqual(feeWhRes.status, 403, feeWhRes.text);
    });
  } finally {
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }

  console.log(`\nResults: ${passed}/${total} passed\n`);
  process.exit(passed < total ? 1 : 0);
}

runSuite().catch((err) => {
  console.error(err);
  process.exit(1);
});
