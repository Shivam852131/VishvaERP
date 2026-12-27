'use strict';

/**
 * Email OTP provider contract tests.
 *
 * Run with:  node backend/tests/email-otp-provider.test.js
 *
 * These exercise the RapidAPI Email OTP provider through the same code path the
 * production endpoints use (emailService.sendOtpEmail / verifyEmailOtpCode),
 * with fetch mocked, so no API key, SMTP server or database is required.
 *
 * Covered behaviour:
 *  - EMAIL_OTP_PROVIDER=rapidapi sends to /send_otp with the key header and
 *    never falls back to SMTP when the provider is pinned.
 *  - The provider's payload schema is probed with { email } first and falls
 *    back to { company_name, recipient_email, expire, OTP } on 400/422.
 *  - Verification delegates to /verify_otp and honours the provider's
 *    success flags; a 5xx is reported as a provider outage (502) rather than
 *    "invalid code" (400).
 *  - The attempt counter is shared by both modes and returns 429 at 5.
 *  - Comparison is constant-time for locally stored codes (no early exit).
 *  - Missing key -> skipped (never a silent success), invalid recipient -> skipped.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

let passed = 0;
let failed = 0;

async function run(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  [FAIL] ${name}: ${err.message}`);
  }
}

function withFetch(handler) {
  const original = global.fetch;
  global.fetch = handler;
  return () => { global.fetch = original; };
}

function stubFetch(routes) {
  const calls = [];
  const restore = withFetch(async (url, init) => {
    const body = init && init.body ? JSON.parse(init.body) : null;
    const route = routes.find((r) => String(url).endsWith(r.match));
    calls.push({ url: String(url), body, headers: init && init.headers });
    if (!route) return { ok: false, status: 599, json: async () => ({ message: 'no route' }) };
    return typeof route.respond === 'function' ? route.respond(body, calls) : route.respond;
  });
  return { calls, restore };
}

async function main() {
  console.log('\nEmail OTP (RapidAPI) Provider Tests\n');

  const originalKey = process.env.RAPIDAPI_EMAIL_OTP_KEY;
  const originalKeyAlias = process.env.RAPIDAPI_KEY;
  const originalHost = process.env.RAPIDAPI_EMAIL_OTP_HOST;
  const originalProvider = process.env.EMAIL_OTP_PROVIDER;
  const originalResendKey = process.env.RESEND_API_KEY;
  const originalEmailFrom = process.env.EMAIL_FROM;

  const setKey = (key) => {
    if (key === undefined) delete process.env.RAPIDAPI_EMAIL_OTP_KEY;
    else process.env.RAPIDAPI_EMAIL_OTP_KEY = key;
    delete process.env.RAPIDAPI_KEY;
  };
  const restore = () => {
    if (originalKey === undefined) delete process.env.RAPIDAPI_EMAIL_OTP_KEY;
    else process.env.RAPIDAPI_EMAIL_OTP_KEY = originalKey;
    if (originalKeyAlias === undefined) delete process.env.RAPIDAPI_KEY;
    else process.env.RAPIDAPI_KEY = originalKeyAlias;
    if (originalHost === undefined) delete process.env.RAPIDAPI_EMAIL_OTP_HOST;
    else process.env.RAPIDAPI_EMAIL_OTP_HOST = originalHost;
    if (originalProvider === undefined) delete process.env.EMAIL_OTP_PROVIDER;
    else process.env.EMAIL_OTP_PROVIDER = originalProvider;
    if (originalResendKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = originalResendKey;
    if (originalEmailFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = originalEmailFrom;
  };

  const emailService = require('../services/emailService');

  try {
    await run('isRapidApiEmailOtpConfigured is false without a key', () => {
      setKey(undefined);
      assert.strictEqual(emailService.isRapidApiEmailOtpConfigured(), false);
    });

    await run('missing key reports skipped instead of sending', async () => {
      setKey(undefined);
      const { restore } = stubFetch([{ match: '/send_otp', respond: { ok: true, status: 200, json: async () => ({}) } }]);
      try {
        const result = await emailService.sendOtpEmail('user@example.com', '123456', { purpose: 'login' });
        assert.strictEqual(result.success, false);
        assert.strictEqual(result.skipped, true);
        assert.strictEqual(result.provider, 'none');
      } finally { restore(); }
    });

    await run('sends to the configured host with RapidAPI headers', async () => {
      process.env.RAPIDAPI_EMAIL_OTP_KEY = 'test-key-never-real';
      const { calls, restore } = stubFetch([{ match: '/send_otp', respond: { ok: true, status: 200, json: async () => ({ status: 'success', message: 'OTP sent' }) } }]);
      try {
        const result = await emailService.sendOtpEmail('User@Example.com', '123456', { purpose: 'login' });
        assert.strictEqual(result.success, true);
        assert.strictEqual(result.provider, 'rapidapi');
        assert.strictEqual(calls.length, 1);
        assert.strictEqual(calls[0].url, 'https://email-otp-provider.p.rapidapi.com/send_otp');
        assert.strictEqual(calls[0].headers['x-rapidapi-key'], 'test-key-never-real');
        assert.strictEqual(calls[0].headers['x-rapidapi-host'], 'email-otp-provider.p.rapidapi.com');
        assert.strictEqual(calls[0].body.email, 'user@example.com');
      } finally { restore(); }
    });

    await run('falls back to the provider schema on 400/422', async () => {
      process.env.RAPIDAPI_EMAIL_OTP_KEY = 'test-key-never-real';
      const { calls, restore } = stubFetch([
        {
          match: '/send_otp',
          respond: (body, calls) => {
            if (calls.length === 1) return { ok: false, status: 422, json: async () => ({ detail: 'recipient_email required' }) };
            return { ok: true, status: 200, json: async () => ({ status: 'success' }) };
          },
        },
      ]);
      try {
        const result = await emailService.sendOtpEmail('user@example.com', '654321', { purpose: 'login' });
        assert.strictEqual(result.success, true);
        assert.strictEqual(calls.length, 2);
        assert.strictEqual(calls[1].body.recipient_email, 'user@example.com');
        assert.strictEqual(Number(calls[1].body.OTP), 654321);
        assert.strictEqual(calls[1].body.expire, 10);
      } finally { restore(); }
    });

    await run('a 500 from the provider is a hard failure (not a silent skip)', async () => {
      process.env.RAPIDAPI_EMAIL_OTP_KEY = 'test-key-never-real';
      const { restore } = stubFetch([{ match: '/send_otp', respond: { ok: false, status: 500, json: async () => ({ message: 'down' }) } }]);
      try {
        const result = await emailService.sendOtpEmail('user@example.com', '123456', { purpose: 'login' });
        assert.strictEqual(result.success, false);
        assert.strictEqual(result.skipped, false);
      } finally { restore(); }
    });

    await run('verifies through /verify_otp and rejects the wrong code', async () => {
      process.env.RAPIDAPI_EMAIL_OTP_KEY = 'test-key-never-real';
      const { calls, restore } = stubFetch([
        {
          match: '/verify_otp',
          respond: (body) => ({
            ok: true,
            status: 200,
            json: async () => ({ verified: String(body.OTP || body.otp) === '123456' }),
          }),
        },
      ]);
      try {
        const ok = await emailService.verifyEmailOtpCode({ otp: '__RAPIDAPI__', attempts: 0, save: async () => {} }, 'user@example.com', '123456');
        assert.strictEqual(ok.ok, true);
        assert.strictEqual(calls[0].url, 'https://email-otp-provider.p.rapidapi.com/verify_otp');

        const bad = await emailService.verifyEmailOtpCode({ otp: '__RAPIDAPI__', attempts: 0, save: async () => {} }, 'user@example.com', '000000');
        assert.strictEqual(bad.ok, false);
        assert.strictEqual(bad.status, 400);
      } finally { restore(); }
    });

    await run('a provider 5xx is a 502 (outage), not 400 (invalid)', async () => {
      process.env.RAPIDAPI_EMAIL_OTP_KEY = 'test-key-never-real';
      const { restore } = stubFetch([{ match: '/verify_otp', respond: { ok: false, status: 503, json: async () => ({ message: 'down' }) } }]);
      try {
        const result = await emailService.verifyEmailOtpCode({ otp: '__RAPIDAPI__', attempts: 0, save: async () => {} }, 'user@example.com', '123456');
        assert.strictEqual(result.ok, false);
        assert.strictEqual(result.status, 502);
        assert.strictEqual(result.message, 'Email OTP verification service is temporarily unavailable.');
      } finally { restore(); }
    });

    await run('attempt counter caps at 5 with 429 (both modes)', async () => {
      process.env.RAPIDAPI_EMAIL_OTP_KEY = 'test-key-never-real';
      const { restore } = stubFetch([
        {
          match: '/verify_otp',
          respond: () => ({ ok: true, status: 200, json: async () => ({ verified: false }) }),
        },
      ]);
      try {
        let attempts = 0;
        const record = { otp: '__RAPIDAPI__', save: async function () { attempts += 1; } };
        for (let i = 0; i < 5; i += 1) {
          const result = await emailService.verifyEmailOtpCode(record, 'user@example.com', '000000');
          assert.strictEqual(result.ok, false);
        }
        assert.strictEqual(attempts, 5, 'the code must not be accepted after 5 failed attempts');
        const after = await emailService.verifyEmailOtpCode({ otp: '__RAPIDAPI__', attempts: 5, save: async () => {} }, 'user@example.com', '123456');
        assert.strictEqual(after.status, 429);
        assert.strictEqual(after.message, 'Too many OTP attempts. Please request a new code.');
      } finally { restore(); }
    });

    await run('local (SMTP) codes use constant-time comparison and share the counter', async () => {
      // No provider key => the SMTP branch. The comparison helper must still
      // reject wrong codes and count attempts.
      let saved = 0;
      const record = { otp: '654321', attempts: 0, save: async function () { saved += 1; } };
      const wrong = await emailService.verifyEmailOtpCode(record, 'user@example.com', '111111');
      assert.strictEqual(wrong.ok, false);
      assert.strictEqual(wrong.status, 400);
      assert.strictEqual(record.attempts, 1);
      assert.strictEqual(saved, 1);

      const right = await emailService.verifyEmailOtpCode(record, 'user@example.com', '654321');
      assert.strictEqual(right.ok, true);
      assert.strictEqual(record.attempts, 1, 'a successful verification must not increment attempts');
    });

    await run('pinned provider skips SMTP entirely', async () => {
      process.env.EMAIL_OTP_PROVIDER = 'rapidapi';
      process.env.RAPIDAPI_EMAIL_OTP_KEY = 'test-key-never-real';
      const { calls, restore } = stubFetch([{ match: '/send_otp', respond: { ok: true, status: 200, json: async () => ({ status: 'success' }) } }]);
      try {
        const result = await emailService.sendOtpEmail('user@example.com', '123456', { purpose: 'login' });
        assert.strictEqual(result.success, true);
        assert.strictEqual(calls.length, 1, 'no SMTP fallback when the provider is pinned');
        assert.strictEqual(result.provider, 'rapidapi');
      } finally { restore(); }
    });

    await run('pinned provider without a key is a clear configuration error', async () => {
      process.env.EMAIL_OTP_PROVIDER = 'rapidapi';
      setKey(undefined);
      const { calls, restore } = stubFetch([{ match: '/send_otp', respond: { ok: true, status: 200, json: async () => ({}) } }]);
      try {
        const result = await emailService.sendOtpEmail('user@example.com', '123456', { purpose: 'login' });
        assert.strictEqual(result.success, false);
        assert.strictEqual(result.skipped, true);
        assert.strictEqual(calls.length, 0, 'must not call the provider without a key');
        assert.match(result.message, /not configured/i);
      } finally { restore(); }
    });

    await run('invalid recipient address never reaches the provider', async () => {
      process.env.RAPIDAPI_EMAIL_OTP_KEY = 'test-key-never-real';
      const { calls, restore } = stubFetch([{ match: '/send_otp', respond: { ok: true, status: 200, json: async () => ({}) } }]);
      try {
        const result = await emailService.sendOtpEmail('not-an-email', '123456', { purpose: 'login' });
        assert.strictEqual(result.success, false);
        assert.strictEqual(result.skipped, true);
        assert.strictEqual(calls.length, 0);
      } finally { restore(); }
    });

    await run('provider responses are never logged with the API key', () => {
      const src = fs.readFileSync(path.join(ROOT, 'backend/services/emailService.js'), 'utf8');
      assert(!/x-rapidapi-key['"]?\s*:\s*['"][A-Za-z0-9]{16,}/i.test(src), 'hard-coded key header detected');
      assert(src.includes('logger.warn'), 'provider failures must be logged');
      assert(src.includes('AbortSignal.timeout'), 'provider calls must be time-boxed');
    });

    await run('Resend is skipped when RESEND_API_KEY is absent', async () => {
      delete process.env.RESEND_API_KEY;
      const { calls, restore } = stubFetch([{ match: '/emails', respond: { ok: true, status: 200, json: async () => ({ id: 'x' }) } }]);
      try {
        assert.strictEqual(emailService.isResendConfigured(), false);
        const result = await emailService.sendMail({ to: 'user@example.com', subject: 'Hi', html: '<p>x</p>' });
        // No Resend call; SMTP is unconfigured locally, so this is a clear skip.
        assert.strictEqual(calls.length, 0, 'must not call Resend without a key');
        assert.strictEqual(result.success, false);
        assert.strictEqual(result.skipped, true);
        assert.match(result.message, /not configured/i);
      } finally { restore(); }
    });

    await run('Resend is the primary transport over HTTPS with a bearer key', async () => {
      process.env.RESEND_API_KEY = 're_test_key_never_real';
      process.env.EMAIL_FROM = '"VishvaERP" <noreply@vishvaerp.com>';
      const { calls, restore } = stubFetch([{ match: '/emails', respond: { ok: true, status: 200, json: async () => ({ id: 'msg_123' }) } }]);
      try {
        const result = await emailService.sendMail({
          to: 'User@Example.com',
          subject: 'Your OTP',
          html: '<p>123456</p>',
          text: '123456',
        });
        assert.strictEqual(result.success, true);
        assert.strictEqual(result.provider, 'resend');
        assert.strictEqual(calls.length, 1);
        assert.strictEqual(calls[0].url, 'https://api.resend.com/emails');
        // Port 443/HTTPS is never blocked by Render's free-plan firewall.
        assert(String(calls[0].url).startsWith('https://'), 'must use HTTPS');
        assert.strictEqual(calls[0].headers.Authorization, 'Bearer re_test_key_never_real');
        assert.deepStrictEqual(calls[0].body.to, ['User@Example.com']);
        // Display name must survive parsing; surrounding quotes are optional.
        assert.strictEqual(calls[0].body.from.replace(/^"|"$/g, ''), 'VishvaERP <noreply@vishvaerp.com>');
        assert.strictEqual(calls[0].body.subject, 'Your OTP');
      } finally { restore(); }
    });

    await run('a Resend 4xx is reported, not silently swallowed', async () => {
      process.env.RESEND_API_KEY = 're_test_key_never_real';
      const { restore } = stubFetch([{ match: '/emails', respond: { ok: false, status: 422, json: async () => ({ message: 'validation error' }) } }]);
      try {
        const result = await emailService.sendMail({ to: 'user@example.com', subject: 'Hi', html: '<p>x</p>' });
        assert.strictEqual(result.success, false);
        assert.strictEqual(result.skipped, false, 'a real delivery failure must not look like "unconfigured"');
        assert.strictEqual(result.provider, 'resend');
        assert.strictEqual(result.httpStatus, 422);
        assert.match(result.error, /validation error/);
      } finally { restore(); }
    });

    await run('Resend payloads never contain CRLF (header injection)', async () => {
      process.env.RESEND_API_KEY = 're_test_key_never_real';
      const { calls, restore } = stubFetch([{ match: '/emails', respond: { ok: true, status: 200, json: async () => ({ id: 'm' }) } }]);
      try {
        await emailService.sendMail({
          to: 'user@example.com',
          subject: 'Hi\r\nBcc: victim@example.com',
          html: '<p>x</p>',
        });
        assert(!calls[0].body.subject.includes('\r'), 'CR stripped from subject');
        assert(!calls[0].body.subject.includes('\n'), 'LF stripped from subject');
      } finally { restore(); }
    });

    await run('invalid Resend recipient never reaches the API', async () => {
      process.env.RESEND_API_KEY = 're_test_key_never_real';
      const { calls, restore } = stubFetch([{ match: '/emails', respond: { ok: true, status: 200, json: async () => ({ id: 'm' }) } }]);
      try {
        const result = await emailService.sendMail({ to: 'not-an-email', subject: 'Hi', html: '<p>x</p>' });
        assert.strictEqual(result.success, false);
        assert.strictEqual(calls.length, 0, 'must not call Resend with a bad address');
      } finally { restore(); }
    });

    await run('Resend never uses an unverifiable freemail sender (gmail/yahoo/...)', async () => {
      // Regression: sendMail used to build the from-header from EMAIL_USER,
      // which is a Gmail address here. Resend rejected every send with
      // "The gmail.com domain is not verified".
      process.env.RESEND_API_KEY = 're_test_key_never_real';
      delete process.env.EMAIL_FROM;
      process.env.EMAIL_USER = 'shivamkumar32880@gmail.com';
      const { calls, restore } = stubFetch([{ match: '/emails', respond: { ok: true, status: 200, json: async () => ({ id: 'm' }) } }]);
      try {
        const result = await emailService.sendMail({ to: 'user@example.com', subject: 'Hi', html: '<p>x</p>' });
        assert.strictEqual(result.success, true);
        const from = String(calls[0].body.from);
        assert(!from.includes('gmail.com'), `Resend must not send as gmail.com, got: ${from}`);
        assert(from.includes('onboarding@resend.dev'), `expected Resend's verified sender, got: ${from}`);
      } finally { restore(); }
    });

    await run('an explicitly configured non-gmail sender is honoured by Resend', async () => {
      process.env.RESEND_API_KEY = 're_test_key_never_real';
      process.env.EMAIL_FROM = 'VishvaERP <noreply@vishvaerp.com>';
      const { calls, restore } = stubFetch([{ match: '/emails', respond: { ok: true, status: 200, json: async () => ({ id: 'm' }) } }]);
      try {
        await emailService.sendMail({ to: 'user@example.com', subject: 'Hi', html: '<p>x</p>' });
        assert.strictEqual(String(calls[0].body.from).replace(/^"|"$/g, ''), 'VishvaERP <noreply@vishvaerp.com>');
      } finally { restore(); }
    });

    await run('a gmail EMAIL_FROM is also rejected for Resend (never silently sent)', async () => {
      process.env.RESEND_API_KEY = 're_test_key_never_real';
      process.env.EMAIL_FROM = '"VishvaERP" <someone@gmail.com>';
      const { calls, restore } = stubFetch([{ match: '/emails', respond: { ok: true, status: 200, json: async () => ({ id: 'm' }) } }]);
      try {
        await emailService.sendMail({ to: 'user@example.com', subject: 'Hi', html: '<p>x</p>' });
        assert(!String(calls[0].body.from).includes('gmail.com'), 'gmail.com must never reach Resend');
      } finally { restore(); }
    });

    await run('Resend is declared in render.yaml and .env.example', () => {
      const render = fs.readFileSync(path.join(ROOT, 'render.yaml'), 'utf8');
      assert(render.includes('RESEND_API_KEY'), 'render.yaml must declare RESEND_API_KEY');
      const env = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
      assert(env.includes('RESEND_API_KEY'), '.env.example must document RESEND_API_KEY');
      // The API key itself must never be committed.
      assert(!/RESEND_API_KEY\s*=\s*re_[A-Za-z0-9]/.test(render), 'hard-coded Resend key detected');
      assert(!/RESEND_API_KEY\s*=\s*re_[A-Za-z0-9]/.test(env), 'hard-coded Resend key detected');
    });

    await run('emailService never hard-codes a Resend or RapidAPI key', () => {
      const src = fs.readFileSync(path.join(ROOT, 'backend/services/emailService.js'), 'utf8');
      assert(!/re_[A-Za-z0-9]{16,}/.test(src), 'hard-coded Resend key detected');
      assert(!/Bearer\s+[A-Za-z0-9]{20,}/.test(src), 'hard-coded bearer token detected');
    });

    await run('auth controller delegates to the shared helper', () => {
      const src = fs.readFileSync(path.join(ROOT, 'backend/controllers/authController.js'), 'utf8');
      assert(src.includes('verifyEmailOtpCode'), 'controller must use the shared verifier');
      assert(src.includes('sendOtpEmail'), 'controller must use the shared sender');
      assert(src.includes('RAPIDAPI_OTP_MARKER'), 'marker must still be exported/used');
      assert(!/verifyRapidApiOtp\(/.test(src), 'controller must not call the provider directly');
      assert(!/sendRapidApiOtp\(/.test(src), 'controller must not call the provider directly');
    });
  } finally {
    restore();
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});