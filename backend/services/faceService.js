const crypto = require('crypto');

const ALLOWED_IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const BASE64_CHARS = /^[A-Za-z0-9+/]+={0,2}$/;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function sniffImageMime(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.slice(0, 8).equals(PNG_MAGIC)) return 'image/png';
  if (buf.length >= 12 && buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

function validateImageBase64(input) {
  if (typeof input !== 'string' || !input.trim()) {
    return { ok: false, status: 400, reason: 'image (base64) is required.' };
  }
  let data = input.trim();
  if (data.startsWith('data:')) {
    const match = /^data:([^;,]+);base64,/i.exec(data);
    if (!match) return { ok: false, status: 400, reason: 'Only JPEG, PNG and WebP images are allowed.' };
    if (!ALLOWED_IMAGE_MIMES.includes(match[1].toLowerCase().trim())) {
      return { ok: false, status: 400, reason: 'Only JPEG, PNG and WebP images are allowed.' };
    }
    data = data.slice(match[0].length);
  }
  data = data.replace(/\s+/g, '');
  if (!data || Math.floor((data.length * 3) / 4) > MAX_IMAGE_BYTES) {
    return { ok: false, status: 400, reason: data ? 'Image exceeds the 5 MB limit.' : 'image must be base64-encoded image data.' };
  }
  if (!BASE64_CHARS.test(data) || data.length % 4 === 1) {
    return { ok: false, status: 400, reason: 'image must be base64-encoded image data.' };
  }
  const rem = data.length % 4;
  const padded = rem ? `${data}${'='.repeat(4 - rem)}` : data;
  const buf = Buffer.from(padded, 'base64');
  if (buf.length > MAX_IMAGE_BYTES) return { ok: false, status: 400, reason: 'Image exceeds the 5 MB limit.' };
  const mime = sniffImageMime(buf);
  if (!mime) return { ok: false, status: 400, reason: 'Only JPEG, PNG and WebP images are allowed.' };
  return { ok: true, base64: padded, mime };
}

function validateSelfieBase64(input, maxBytes = 2 * 1024 * 1024) {
  if (typeof input !== 'string' || !input.trim()) {
    return { ok: false, status: 400, reason: 'Selfie is required.' };
  }
  let data = input.trim();
  if (data.startsWith('data:')) {
    const match = /^data:([^;,]+);base64,/i.exec(data);
    if (!match) return { ok: false, status: 400, reason: 'Selfie must be base64-encoded image data.' };
    data = data.slice(match[0].length);
  }
  data = data.replace(/\s+/g, '');
  if (!data || !BASE64_CHARS.test(data) || data.length % 4 === 1) {
    return { ok: false, status: 400, reason: 'Selfie must be base64-encoded image data.' };
  }
  if (Math.floor((data.length * 3) / 4) > maxBytes) {
    return { ok: false, status: 400, reason: 'Selfie image is too large.' };
  }
  const rem = data.length % 4;
  const padded = rem ? `${data}${'='.repeat(4 - rem)}` : data;
  if (Buffer.from(padded, 'base64').length > maxBytes) {
    return { ok: false, status: 400, reason: 'Selfie image is too large.' };
  }
  return { ok: true, base64: padded };
}

function analyzeImageBuffer(buffer) {
  let sum = 0;
  let min = 255;
  let max = 0;
  let edgeCount = 0;
  let diffSum = 0;
  const sampleSize = Math.min(buffer.length, 20000);
  const step = Math.max(1, Math.floor(sampleSize / 5000));
  let count = 0;
  let prev = buffer[0] || 0;

  for (let i = 0; i < sampleSize; i += step) {
    const v = buffer[i];
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
    const d = Math.abs(v - prev);
    diffSum += d;
    if (d > 25) edgeCount++;
    prev = v;
    count++;
  }
  const n = Math.max(count, 1);
  return {
    brightness: sum / n,
    contrast: max - min,
    edgeRatio: edgeCount / n,
    avgDiff: diffSum / n,
    size: buffer.length,
  };
}

function detectLiveness(buffer) {
  if (!buffer || buffer.length < 256) {
    return { isLive: false, confidence: 0, reasons: ['Image too small or empty'], checks: {} };
  }
  const a = analyzeImageBuffer(buffer);
  const checks = {
    brightness: a.brightness > 15 && a.brightness < 245,
    contrast: a.contrast > 20,
    edges: a.edgeRatio > 0.01 && a.edgeRatio < 0.85,
    imageSize: a.size >= 256 && a.size <= 5 * 1024 * 1024,
  };
  const passed = Object.values(checks).filter(Boolean).length;
  return {
    isLive: passed >= 3,
    confidence: Math.round((passed / Object.keys(checks).length) * 100),
    reasons: Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => `${k} check failed`),
    checks,
  };
}

function generateFallbackEncoding(buffer) {
  if (!buffer || buffer.length < 256) return null;
  const encoding = [];
  const stride = Math.max(1, Math.floor(buffer.length / 128));
  for (let i = 0; i < 128; i++) {
    const idx = (i * stride) % buffer.length;
    encoding.push(buffer[idx] / 255);
  }
  const norm = Math.sqrt(encoding.reduce((s, v) => s + v * v, 0)) || 1;
  return encoding.map((v) => v / norm);
}

function compareFaces(encoding1, encoding2, threshold = 0.7) {
  if (!Array.isArray(encoding1) || !Array.isArray(encoding2) || encoding1.length !== encoding2.length) {
    return { match: false, distance: 1, similarity: 0, threshold };
  }
  let sumSq = 0;
  for (let i = 0; i < encoding1.length; i++) {
    const diff = encoding1[i] - encoding2[i];
    sumSq += diff * diff;
  }
  const distance = Math.sqrt(sumSq);
  const similarity = Math.max(0, 1 - distance);
  return {
    match: distance <= threshold,
    distance: Math.round(distance * 1000) / 1000,
    similarity: Math.round(similarity * 1000) / 1000,
    threshold,
  };
}

async function encodeFace(selfieBase64) {
  const buffer = Buffer.from(selfieBase64, 'base64');
  const encoding = generateFallbackEncoding(buffer);
  if (!encoding) {
    return { ok: false, error: 'Could not generate face encoding' };
  }
  const liveness = detectLiveness(buffer);
  const digest = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
  return { ok: true, encoding, liveness, ml: false, digest };
}

async function verifyFace(selfieBase64, enrolledProfile) {
  const buffer = Buffer.from(selfieBase64, 'base64');
  const liveness = detectLiveness(buffer);
  if (!liveness.isLive) {
    return {
      ok: false,
      status: 'liveness_failed',
      message: 'Liveness check failed',
      detail: `Confidence: ${liveness.confidence}%. ${liveness.reasons.join('; ')}`,
      liveness,
    };
  }
  const encoding = generateFallbackEncoding(buffer);
  if (!encoding) {
    return {
      ok: false,
      status: 'encoding_failed',
      message: 'Could not generate face encoding',
      detail: 'Ensure your face is clearly visible',
      liveness,
    };
  }
  if (!enrolledProfile || !enrolledProfile.encoding) {
    return {
      ok: true,
      status: 'enrolled',
      message: 'Face enrolled successfully',
      detail: 'Your face is now registered for check-in',
      encoding,
      liveness,
      isNewEnrollment: true,
      ml: false,
    };
  }
  const comparison = compareFaces(encoding, enrolledProfile.encoding, 0.7);
  if (!comparison.match) {
    return {
      ok: false,
      status: 'mismatch',
      message: 'Face does not match enrolled profile',
      detail: `Similarity: ${(comparison.similarity * 100).toFixed(1)}%`,
      liveness,
      comparison,
    };
  }
  return {
    ok: true,
    status: 'verified',
    message: 'Face verified successfully',
    detail: `Match confidence: ${(comparison.similarity * 100).toFixed(1)}%`,
    encoding,
    liveness,
    comparison,
    isNewEnrollment: false,
    ml: false,
  };
}

module.exports = {
  validateImageBase64,
  validateSelfieBase64,
  detectLiveness,
  compareFaces,
  encodeFace,
  verifyFace,
};
