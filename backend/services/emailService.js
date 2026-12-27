const nodemailer = require('nodemailer');
const crypto = require('crypto');
const { logger } = require('../config/logger');

const RAPIDAPI_OTP_MARKER = '__RAPIDAPI__';
const MAX_OTP_ATTEMPTS = 5;

let transporter = null;
const DEFAULT_RAPIDAPI_OTP_HOST = 'email-otp-provider.p.rapidapi.com';
const DEFAULT_RAPIDAPI_SEND_PATH = '/send_otp';
const DEFAULT_RAPIDAPI_VERIFY_PATH = '/verify_otp';

function getRapidApiEmailOtpConfig() {
  const apiKey = String(process.env.RAPIDAPI_EMAIL_OTP_KEY || process.env.RAPIDAPI_KEY || '').trim();
  const rawHost = String(process.env.RAPIDAPI_EMAIL_OTP_HOST || DEFAULT_RAPIDAPI_OTP_HOST).trim().toLowerCase();
  const host = /^[a-z0-9.-]+$/.test(rawHost) ? rawHost : DEFAULT_RAPIDAPI_OTP_HOST;
  const rawSend = String(process.env.RAPIDAPI_EMAIL_OTP_SEND_PATH || DEFAULT_RAPIDAPI_SEND_PATH).trim();
  const rawVerify = String(process.env.RAPIDAPI_EMAIL_OTP_VERIFY_PATH || DEFAULT_RAPIDAPI_VERIFY_PATH).trim();
  const sendPath = rawSend.startsWith('/') ? rawSend : `/${rawSend}`;
  const verifyPath = rawVerify.startsWith('/') ? rawVerify : `/${rawVerify}`;
  return { apiKey, host, sendPath, verifyPath };
}

function isRapidApiEmailOtpConfigured() {
  return Boolean(getRapidApiEmailOtpConfig().apiKey);
}

async function sendRapidApiOtp(email, otpCode) {
  const { apiKey, host, sendPath } = getRapidApiEmailOtpConfig();
  if (!apiKey) {
    return {
      success: false,
      skipped: true,
      provider: 'rapidapi',
      message: 'RapidAPI Email OTP is not configured. Set RAPIDAPI_EMAIL_OTP_KEY (or RAPIDAPI_KEY).',
    };
  }

  const normalizedEmail = String(email || '').trim().toLowerCase();
  const numericOtp = /^\d{4,8}$/.test(String(otpCode || '')) ? parseInt(String(otpCode), 10) : 0;
  const payloads = [
    { email: normalizedEmail },
    {
      company_name: String(process.env.EMAIL_OTP_COMPANY_NAME || 'VishvaERP').trim(),
      recipient_email: normalizedEmail,
      expire: 10,
      OTP: numericOtp,
    },
  ];

  let lastStatus = 0;
  let lastDetail = '';
  for (let i = 0; i < payloads.length; i++) {
    try {
      const res = await fetch(`https://${host}${sendPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-rapidapi-key': apiKey,
          'x-rapidapi-host': host,
        },
        body: JSON.stringify(payloads[i]),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.status !== 'error' && data?.success !== false) {
        return { success: true, provider: 'rapidapi', message: data?.message || 'OTP sent' };
      }
      lastStatus = res.status;
      lastDetail = String(data?.message || data?.detail || data?.error || '').slice(0, 200);
      // Retry with alternate { company_name, recipient_email, expire, OTP } schema only on 400/422 validation errors
      if ((res.status === 400 || res.status === 422) && i === 0) {
        continue;
      }
      logger.warn('RapidAPI Email OTP send failed', { host, path: sendPath, status: res.status, detail: lastDetail });
      return {
        success: false,
        skipped: false,
        provider: 'rapidapi',
        message: 'RapidAPI Email OTP delivery failed.',
        httpStatus: res.status,
        error: lastDetail || `HTTP ${res.status}`,
      };
    } catch (error) {
      logger.warn('RapidAPI Email OTP send request error', { host, path: sendPath, error: error.message });
      return {
        success: false,
        skipped: false,
        provider: 'rapidapi',
        message: 'RapidAPI Email OTP request failed.',
        error: error.message,
      };
    }
  }

  logger.warn('RapidAPI Email OTP send failed after schema fallback', { host, path: sendPath, status: lastStatus, detail: lastDetail });
  return {
    success: false,
    skipped: false,
    provider: 'rapidapi',
    message: 'RapidAPI Email OTP delivery failed.',
    httpStatus: lastStatus,
    error: lastDetail || `HTTP ${lastStatus}`,
  };
}

async function verifyRapidApiOtp(email, otp) {
  const { apiKey, host, verifyPath } = getRapidApiEmailOtpConfig();
  if (!apiKey) {
    return {
      success: false,
      providerError: true,
      provider: 'rapidapi',
      message: 'RapidAPI Email OTP is not configured.',
    };
  }

  const normalizedEmail = String(email || '').trim().toLowerCase();
  const cleanOtp = String(otp || '').trim();
  const numericOtp = /^\d{4,8}$/.test(cleanOtp) ? parseInt(cleanOtp, 10) : cleanOtp;
  const payloads = [
    { email: normalizedEmail, otp: cleanOtp },
    { recipient_email: normalizedEmail, OTP: numericOtp },
  ];

  for (let i = 0; i < payloads.length; i++) {
    try {
      const res = await fetch(`https://${host}${verifyPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-rapidapi-key': apiKey,
          'x-rapidapi-host': host,
        },
        body: JSON.stringify(payloads[i]),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json().catch(() => ({}));
      if ((res.status === 400 || res.status === 422) && i === 0) {
        continue;
      }
      if (res.status >= 500) {
        const detail = String(data?.message || data?.detail || data?.error || '').slice(0, 200);
        logger.warn('RapidAPI Email OTP verify provider error', { host, path: verifyPath, status: res.status, detail });
        return {
          success: false,
          providerError: true,
          provider: 'rapidapi',
          httpStatus: res.status,
          error: detail || `HTTP ${res.status}`,
        };
      }
      const verified = res.ok && (data?.verified === true || data?.valid === true || data?.success === true || data?.status === 'success');
      return {
        success: verified,
        providerError: false,
        provider: 'rapidapi',
        message: data?.message || (verified ? 'OTP verified' : 'Invalid OTP'),
      };
    } catch (error) {
      logger.warn('RapidAPI Email OTP verify request error', { host, path: verifyPath, error: error.message });
      return {
        success: false,
        providerError: true,
        provider: 'rapidapi',
        error: error.message,
      };
    }
  }

  return { success: false, providerError: false, provider: 'rapidapi', message: 'Invalid OTP' };
}

/**
 * Send a one-time code to an email address.
 *
 * Provider selection:
 *  - EMAIL_OTP_PROVIDER=rapidapi pins the RapidAPI Email OTP provider (the
 *    RapidAPI Hub "Email OTP provider" API). No SMTP is attempted, so the
 *    request never hangs on a slow/blocked SMTP server.
 *  - otherwise SMTP (nodemailer) is tried first and RapidAPI is the fallback
 *    when SMTP is unconfigured or the delivery fails (e.g. a Render SMTP
 *    timeout), mirroring /api/auth/send-otp.
 */
async function sendOtpEmail(email, otpCode, { purpose = 'login', name } = {}) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizedEmail)) {
    return { success: false, skipped: true, provider: 'none', message: 'A valid email address is required.' };
  }

  const rapidConfigured = isRapidApiEmailOtpConfigured();
  const provider = String(process.env.EMAIL_OTP_PROVIDER || '').trim().toLowerCase();

  // `smtp` reports what happened to the SMTP leg so failures can be
  // diagnosed from the API response/logs without exposing any secrets:
  //   ok | failed | unconfigured | pinned (EMAIL_OTP_PROVIDER=rapidapi)
  if (provider === 'rapidapi') {
    if (!rapidConfigured) {
      return {
        success: false,
        skipped: true,
        provider: 'none',
        smtp: 'pinned',
        message: 'RapidAPI Email OTP is not configured. Set RAPIDAPI_EMAIL_OTP_KEY (or RAPIDAPI_KEY).',
      };
    }
    const pinned = await sendRapidApiOtp(normalizedEmail, otpCode);
    return { ...pinned, smtp: 'pinned' };
  }

  const result = await sendOTP(normalizedEmail, otpCode, { purpose, name });
  if (result.success) return { ...result, provider: result.provider || 'smtp', smtp: 'ok' };
  const smtpStatus = result.skipped ? 'unconfigured' : 'failed';
  if (!rapidConfigured) {
    return { ...result, provider: result.provider || (result.skipped ? 'none' : 'smtp'), smtp: smtpStatus };
  }

  const fallback = await sendRapidApiOtp(normalizedEmail, otpCode);
  // Keep the primary error alongside the fallback's: when both legs fail, the
  // caller needs the primary reason (auth vs connectivity) - the fallback
  // error alone would mask it.
  return {
    ...fallback,
    provider: 'rapidapi',
    smtp: smtpStatus,
    smtpDetail: result.skipped ? undefined : String(result.error || result.message || '').slice(0, 160),
  };
}

/**
 * Constant-time check of a stored OTP record.
 *
 * The email channel can either hold the real code (SMTP path) or the
 * RAPIDAPI_OTP_MARKER (the provider verified it server-side), in which case
 * the provider is asked. Both paths share the attempt counter and the
 * provider-outcome distinction (502 vs 400) so the controller stays simple.
 *
 * @returns {Promise<{ok: boolean, status: number, message: string}>}
 */
async function verifyEmailOtpCode(record, email, otp) {
  if (!record) return { ok: false, status: 400, message: 'Invalid or expired OTP' };
  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    return { ok: false, status: 429, message: 'Too many OTP attempts. Please request a new code.' };
  }

  if (record.otp === RAPIDAPI_OTP_MARKER) {
    const rapidCheck = await verifyRapidApiOtp(email, otp);
    if (rapidCheck.providerError) {
      return { ok: false, status: 502, message: 'Email OTP verification service is temporarily unavailable.' };
    }
    if (!rapidCheck.success) {
      record.attempts += 1;
      await record.save();
      return { ok: false, status: 400, message: 'Invalid OTP' };
    }
    return { ok: true };
  }

  const provided = Buffer.from(String(otp || ''), 'utf8');
  const stored = Buffer.from(String(record.otp || ''), 'utf8');
  if (provided.length !== stored.length || !crypto.timingSafeEqual(provided, stored)) {
    record.attempts += 1;
    await record.save();
    return { ok: false, status: 400, message: 'Invalid OTP' };
  }

  return { ok: true };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ---------------------------------------------------------------------------
// Resend REST transport (HTTPS / port 443).
//
// Render's free plan blocks outbound SMTP (ports 25/465/587), so SMTP cannot
// work there. Resend's REST API runs over plain HTTPS, which is never blocked,
// and a plain fetch keeps us at zero new npm dependencies. When RESEND_API_KEY
// is absent this returns skipped:true and the caller falls through to SMTP,
// which still works on a paid plan - so the two paths coexist.
// ---------------------------------------------------------------------------
const RESEND_API_URL = 'https://api.resend.com/emails';
const RESEND_TIMEOUT_MS = 15000;

function getResendApiKey() {
  return String(process.env.RESEND_API_KEY || '').trim();
}

function isResendConfigured() {
  return Boolean(getResendApiKey());
}

function parseEmailAddress(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  // Match "Display Name <user@host>" and capture BOTH parts. The display
  // name must be preserved (e.g. EMAIL_FROM="VishvaERP <noreply@x>") or the
  // from-header silently degrades to a bare address.
  const angle = raw.match(/^(.*?)<\s*([^<>]+?)\s*>$/);
  const addr = (angle ? angle[2] : raw).trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(addr)) return null;
  const displayName = (angle ? angle[1] : '').trim().replace(/^"|"$/g, '').slice(0, 120);
  return displayName ? { name: displayName, email: addr } : { name: undefined, email: addr };
}

const FREE_MAIL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'yahoo.co.uk',
  'outlook.com', 'hotmail.com', 'hotmail.co.in', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com',
  'zoho.com', 'gmx.com', 'gmx.net', 'mail.com', 'yandex.com',
  'rediffmail.com', 'qq.com', '163.com', '126.com', 'mail.ru', 'inbox.com',
]);

/**
 * Resend rejects any sender domain that is not verified in the dashboard, and
 * consumer mail domains (gmail.com, yahoo.com, ...) can never be verified.
 * SMTP has no such restriction (Gmail relays its own address), so EMAIL_USER
 * is fine for nodemailer but must NOT leak into the Resend from-header -
 * otherwise every send bounces with "domain is not verified".
 */
function isResendVerifiableSender(address) {
  const parsed = parseEmailAddress(address);
  if (!parsed) return false;
  const domain = parsed.email.split('@')[1].toLowerCase();
  return !FREE_MAIL_DOMAINS.has(domain);
}

function getResendFrom() {
  const configured = process.env.EMAIL_FROM || process.env.EMAIL_RESEND_FROM || '';
  if (configured.trim() && isResendVerifiableSender(configured)) return configured.trim();
  const user = process.env.EMAIL_USER || process.env.RESEND_FROM_EMAIL || '';
  if (user.trim() && isResendVerifiableSender(user)) {
    return `"VishvaERP" <${user.trim()}>`;
  }
  // Resend's built-in verified sender: works with zero domain setup. Emails
  // may land in spam until a custom domain is added, but they are delivered.
  return '"VishvaERP" <onboarding@resend.dev>';
}

/**
 * Send an email through the Resend REST API.
 *
 * @returns {Promise<{success: boolean, skipped: boolean, messageId?: string,
 *   message?: string, error?: string}>} skipped:true means "not configured,
 *   try the next transport" - never an error.
 */
async function sendViaResend({ to, from, subject, html, text }) {
  const apiKey = getResendApiKey();
  if (!apiKey) {
    return { success: false, skipped: true, message: 'Resend is not configured. Set RESEND_API_KEY.' };
  }

  const recipient = parseEmailAddress(to);
  if (!recipient) {
    return { success: false, skipped: false, message: 'A valid recipient email address is required.' };
  }

  const sender = parseEmailAddress(from) || { email: 'onboarding@resend.dev' };
  const payload = {
    from: sender.name ? `${sender.name} <${sender.email}>` : sender.email,
    to: [recipient.name ? `${recipient.name} <${recipient.email}>` : recipient.email],
    subject: String(subject || '').replace(/[\r\n]+/g, ' ').slice(0, 200),
  };
  if (text) payload.text = String(text);
  if (html) payload.html = String(html);

  try {
    const res = await fetch(RESEND_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      return { success: true, skipped: false, messageId: data?.id || null };
    }
    // Resend returns a coarse message ("validation error", "rate limit
    // exceeded"); it never includes the API key, but we still log without the
    // key and truncate so nothing unexpected reaches the client.
    const detail = String(data?.message || data?.name || '').slice(0, 200);
    logger.warn('Resend send failed', { status: res.status, detail });
    return {
      success: false,
      skipped: false,
      message: 'Email delivery failed via Resend.',
      httpStatus: res.status,
      error: detail || `HTTP ${res.status}`,
    };
  } catch (error) {
    logger.warn('Resend send request error', { error: error.message });
    return {
      success: false,
      skipped: false,
      message: 'Email delivery request to Resend failed.',
      error: error.message,
    };
  }
}

function safeHref(url) {
  const s = String(url ?? '').trim();
  if (/^https?:\/\//i.test(s)) return escapeHtml(s);
  return '#';
}

function initTransporter() {
  if (transporter) return transporter;

  const host = process.env.EMAIL_HOST || process.env.SMTP_HOST;
  const port = parseInt(process.env.EMAIL_PORT || process.env.SMTP_PORT || '587', 10);
  const user = process.env.EMAIL_USER || process.env.SMTP_USER;
  const pass = process.env.EMAIL_PASS || process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    return null;
  }

  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  return transporter;
}

function isEmailConfigured() {
  return isResendConfigured() || Boolean(initTransporter());
}

function isEmailOtpConfigured() {
  return isEmailConfigured() || isRapidApiEmailOtpConfigured();
}

async function sendMail({ to, subject, html, text }) {
  // Per-transport senders: SMTP may relay Gmail's own address, but Resend
  // rejects any domain not verified in its dashboard - so the two paths must
  // not share a from-header.
  const smtpFrom = process.env.EMAIL_FROM || `"VishvaERP" <${process.env.EMAIL_USER}>`;
  const resendFrom = getResendFrom();
  let resendFailure = null;

  // Primary: Resend REST API over HTTPS. Works on Render's free plan, where
  // outbound SMTP (25/465/587) is blocked by the platform firewall.
  if (isResendConfigured()) {
    const viaResend = await sendViaResend({ to, from: resendFrom, subject, html, text });
    if (viaResend.success) return { success: true, messageId: viaResend.messageId || null, provider: 'resend' };
    if (!viaResend.skipped) {
      logger.warn('Resend delivery failed, falling back to SMTP', { error: viaResend.error || viaResend.message });
      // Remember the reason so it survives if the SMTP fallback also fails -
      // otherwise a 4xx/5xx from Resend would be masked by SMTP's error.
      resendFailure = { httpStatus: viaResend.httpStatus, error: viaResend.error };
    }
  }

  // Fallback: SMTP (nodemailer). Unconfigured on the free plan (skipped), but
  // active on a paid plan - so upgrading Render later needs no code change.
  const transport = initTransporter();
  if (!transport) {
    if (isResendConfigured()) {
      return {
        success: false,
        skipped: false,
        message: 'Email delivery failed.',
        provider: 'resend',
        httpStatus: resendFailure?.httpStatus,
        error: resendFailure?.error,
      };
    }
    return {
      success: false,
      skipped: true,
      message: 'Email is not configured. Set RESEND_API_KEY (preferred), or EMAIL_HOST, EMAIL_USER, and EMAIL_PASS.',
    };
  }

  try {
    await transport.sendMail({ from: smtpFrom, to, subject, html, text });
    return { success: true, messageId: null, provider: 'smtp' };
  } catch (error) {
    // Surface SMTP failures in Render logs - they used to vanish silently.
    logger.warn('SMTP send failed', { host: process.env.EMAIL_HOST || process.env.SMTP_HOST, error: error.message });
    return {
      success: false,
      skipped: false,
      message: 'Email delivery failed. Check SMTP configuration.',
      provider: 'smtp',
      // Prefer Resend's HTTP status when it is the configured primary and
      // SMTP (blocked on the free plan) merely confirmed the outage.
      httpStatus: resendFailure?.httpStatus,
      error: resendFailure?.error || error.message,
    };
  }
}

async function sendPasswordResetEmail(email, resetUrl, name) {
  return sendMail({
    to: email,
    subject: 'Password Reset - VishvaERP',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto;">
        <h2 style="color: #1e293b;">Password Reset</h2>
        <p>Hi ${escapeHtml(name || 'User')},</p>
        <p>You requested a password reset for your VishvaERP account.</p>
        <p>
          <a href="${safeHref(resetUrl)}"
             style="display: inline-block; padding: 12px 24px; background: #2563eb; color: #fff; text-decoration: none; border-radius: 6px; font-weight: bold;">
            Reset Password
          </a>
        </p>
        <p>Or copy this link into your browser:</p>
        <p style="word-break: break-all; color: #2563eb;">${escapeHtml(resetUrl)}</p>
        <p>This link expires in 1 hour.</p>
        <p>If you did not request this, please ignore this email.</p>
        <hr style="border: none; border-top: 1px solid #e2e8f0;" />
        <p style="color: #64748b; font-size: 12px;">VishvaERP - Multi-College ERP Platform</p>
      </div>
    `,
    text: `Password Reset\n\nHi ${name || 'User'},\n\nYou requested a password reset.\n\nVisit: ${resetUrl}\n\nThis link expires in 1 hour.`,
  });
}

async function sendWelcomeEmail(email, name, password, role) {
  return sendMail({
    to: email,
    subject: `Welcome to VishvaERP - Your ${String(role || '').replace(/[\r\n]/g, '')} account has been created`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto;">
        <h2 style="color: #1e293b;">Welcome to VishvaERP</h2>
        <p>Hi ${escapeHtml(name)},</p>
        <p>Your account has been created as <strong>${escapeHtml(role)}</strong>.</p>
        <p><strong>Email:</strong> ${escapeHtml(email)}</p>
        <p><strong>Password:</strong> ${escapeHtml(password)}</p>
        <p>Please log in and change your password.</p>
        <hr style="border: none; border-top: 1px solid #e2e8f0;" />
        <p style="color: #64748b; font-size: 12px;">VishvaERP - Multi-College ERP Platform</p>
      </div>
    `,
    text: `Welcome to VishvaERP\n\nHi ${name},\n\nYour account has been created.\nEmail: ${email}\nPassword: ${password}\n\nPlease log in and change your password.`,
  });
}

async function sendFeeReceiptEmail(email, name, feeDetails, pdfBuffer) {
  const transport = initTransporter();
  if (!transport) {
    return { success: false, skipped: true, message: 'Email is not configured.' };
  }

  const from = process.env.EMAIL_FROM || `"VishvaERP" <${process.env.EMAIL_USER}>`;

  try {
    await transport.sendMail({
      from,
      to: email,
      subject: `Fee Receipt - ${String(feeDetails.receiptNo || 'Payment').replace(/[\r\n]/g, '')}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto;">
          <h2 style="color: #1e293b;">Payment Receipt</h2>
          <p>Hi ${escapeHtml(name)},</p>
          <p>Your payment of <strong>₹${escapeHtml(feeDetails.amount)}</strong> has been received.</p>
          <p><strong>Receipt No:</strong> ${escapeHtml(feeDetails.receiptNo || 'N/A')}</p>
          <p><strong>Date:</strong> ${new Date().toLocaleDateString()}</p>
          <p>Please find the receipt attached.</p>
        </div>
      `,
      text: `Payment Receipt\n\nHi ${name},\n\nYour payment of ₹${feeDetails.amount} has been received.\nReceipt: ${feeDetails.receiptNo || 'N/A'}`,
      attachments: pdfBuffer
        ? [{ filename: `receipt-${feeDetails.receiptNo || 'payment'}.pdf`, content: pdfBuffer, contentType: 'application/pdf' }]
        : [],
    });

    return { success: true, messageId: null };
  } catch (error) {
    return {
      success: false,
      skipped: false,
      message: 'Email delivery failed. Check SMTP configuration.',
      error: error.message,
    };
  }
}

async function sendOTP(email, otpCode, { purpose = 'login', name } = {}) {
  const isVerification = purpose === 'registration';
  return sendMail({
    to: email,
    subject: isVerification ? 'Verify Your Email - VishvaERP' : 'Your Login OTP - VishvaERP',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto;">
        <h2 style="color: #1e293b;">${isVerification ? 'Email Verification' : 'Login Verification'}</h2>
        ${name ? `<p>Hi ${escapeHtml(name)},</p>` : ''}
        <p>${isVerification
          ? 'Thank you for registering with VishvaERP. Please verify your email address with the code below:'
          : 'Use the following OTP to log in to your VishvaERP account:'}</p>
        <div style="background: #f1f5f9; border-radius: 12px; padding: 24px; text-align: center; margin: 20px 0;">
          <span style="font-size: 32px; font-weight: 900; color: ${isVerification ? '#10B981' : '#4F46E5'}; letter-spacing: 8px;">${escapeHtml(otpCode)}</span>
        </div>
        <p style="color: #64748b; font-size: 13px;">This OTP expires in 10 minutes. Do not share this code with anyone.</p>
        <p style="color: #64748b; font-size: 13px;">${isVerification ? 'If you did not register for an account, please ignore this email.' : 'If you did not request this OTP, please ignore this email.'}</p>
        <hr style="border: none; border-top: 1px solid #e2e8f0;" />
        <p style="color: #64748b; font-size: 12px;">VishvaERP - Multi-College ERP Platform</p>
      </div>
    `,
    text: `${isVerification ? 'Email verification code' : 'Your OTP'}: ${otpCode}\n\nThis OTP expires in 10 minutes.`,
  });
}

async function sendVerificationOTP(email, otpCode, name) {
  return sendOTP(email, otpCode, { purpose: 'registration', name });
}

module.exports = {
  isEmailConfigured,
  isEmailOtpConfigured,
  isRapidApiEmailOtpConfigured,
  getRapidApiEmailOtpConfig,
  sendRapidApiOtp,
  verifyRapidApiOtp,
  isResendConfigured,
  getResendApiKey,
  sendViaResend,
  sendOtpEmail,
  verifyEmailOtpCode,
  sendMail,
  sendPasswordResetEmail,
  sendWelcomeEmail,
  sendFeeReceiptEmail,
  sendOTP,
  sendVerificationOTP,
};
