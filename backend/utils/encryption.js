const crypto = require('crypto');

const ALGORITHM = 'aes-256-gcm';
const LEGACY_IV_LENGTH = 16;
const SALT_LENGTH = 64;
const IV_LENGTH = 16;
const TAG_LENGTH = 16;
const KEY_LENGTH = 32;
const PBKDF2_ITERATIONS = 100000;

/**
 * SEC-03 fix: Fail closed when no explicit encryption key is provided.
 * Never falls back to JWT_SECRET or a hardcoded default secret.
 */
function resolveMasterKey(explicitSecret) {
  const key = explicitSecret || process.env.MASTER_ENCRYPTION_KEY || process.env.PAYMENT_ENCRYPTION_KEY;
  if (!key || typeof key !== 'string' || !key.trim()) {
    throw new Error(
      'FATAL: MASTER_ENCRYPTION_KEY (or PAYMENT_ENCRYPTION_KEY) environment variable is required for secret encryption.'
    );
  }
  return key;
}

function hasMasterKey() {
  return Boolean(
    (process.env.MASTER_ENCRYPTION_KEY && process.env.MASTER_ENCRYPTION_KEY.trim())
    || (process.env.PAYMENT_ENCRYPTION_KEY && process.env.PAYMENT_ENCRYPTION_KEY.trim())
  );
}

function derivePbkdf2Key(masterKey, salt) {
  return crypto.pbkdf2Sync(masterKey, salt, PBKDF2_ITERATIONS, KEY_LENGTH, 'sha512');
}

function deriveLegacyScryptKey(masterSecret) {
  return crypto.scryptSync(masterSecret, 'vishva-erp-salt', KEY_LENGTH);
}

/**
 * Encrypts plaintext using Android-compatible PBKDF2 + AES-256-GCM base64 payload
 * (`salt(64) + iv(16) + tag(16) + ciphertext`) so both the canonical backend
 * and Android standby can read/write `payment_configs` during transition.
 */
function encrypt(text, secret) {
  if (!text) return '';
  const masterKey = resolveMasterKey(secret);
  const salt = crypto.randomBytes(SALT_LENGTH);
  const iv = crypto.randomBytes(IV_LENGTH);
  const key = derivePbkdf2Key(masterKey, salt);

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return Buffer.concat([salt, iv, tag, encrypted]).toString('base64');
}

function decryptLegacyFormat(encryptedText, secretKey) {
  const parts = encryptedText.split(':');
  const iv = Buffer.from(parts[0], 'hex');
  const tag = Buffer.from(parts[1], 'hex');
  const encrypted = parts[2];
  const key = deriveLegacyScryptKey(secretKey);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  let decrypted = decipher.update(encrypted, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}

function decryptAndroidFormat(ciphertextBase64, secretKey) {
  const payload = Buffer.from(ciphertextBase64, 'base64');
  if (payload.length <= SALT_LENGTH + IV_LENGTH + TAG_LENGTH) {
    throw new Error('Malformed encrypted payload');
  }
  const salt = payload.subarray(0, SALT_LENGTH);
  const iv = payload.subarray(SALT_LENGTH, SALT_LENGTH + IV_LENGTH);
  const tag = payload.subarray(SALT_LENGTH + IV_LENGTH, SALT_LENGTH + IV_LENGTH + TAG_LENGTH);
  const encrypted = payload.subarray(SALT_LENGTH + IV_LENGTH + TAG_LENGTH);
  const key = derivePbkdf2Key(secretKey, salt);

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}

function isLegacyEncrypted(text) {
  if (!text || typeof text !== 'string') return false;
  const parts = text.split(':');
  return (
    parts.length === 3
    && parts[0].length === LEGACY_IV_LENGTH * 2
    && parts[1].length === TAG_LENGTH * 2
    && /^[a-f0-9]+$/i.test(parts[0])
    && /^[a-f0-9]+$/i.test(parts[1])
  );
}

function isAndroidEncrypted(text) {
  if (!text || typeof text !== 'string') return false;
  if (text.length < 130 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return false;
  const decoded = Buffer.from(text, 'base64');
  return decoded.length > SALT_LENGTH + IV_LENGTH + TAG_LENGTH;
}

function isEncrypted(text) {
  return isLegacyEncrypted(text) || isAndroidEncrypted(text);
}

function decrypt(encryptedText, secret) {
  if (!encryptedText) return '';
  if (!isEncrypted(encryptedText)) {
    return encryptedText;
  }

  const primaryKey = resolveMasterKey(secret);
  const candidateKeys = [
    primaryKey,
    ...(process.env.LEGACY_PAYMENT_ENCRYPTION_KEY ? [process.env.LEGACY_PAYMENT_ENCRYPTION_KEY] : []),
    ...(process.env.PAYMENT_ENCRYPTION_KEY && process.env.PAYMENT_ENCRYPTION_KEY !== primaryKey
      ? [process.env.PAYMENT_ENCRYPTION_KEY]
      : []),
  ];

  const isLegacy = isLegacyEncrypted(encryptedText);
  let lastError = null;
  for (const candidate of candidateKeys) {
    try {
      return isLegacy
        ? decryptLegacyFormat(encryptedText, candidate)
        : decryptAndroidFormat(encryptedText, candidate);
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(`Failed to decrypt payment secret (verify MASTER_ENCRYPTION_KEY / LEGACY_PAYMENT_ENCRYPTION_KEY): ${lastError?.message || 'decryption error'}`);
}

function hashData(data, secret) {
  const key = resolveMasterKey(secret);
  return crypto.createHmac('sha256', key).update(String(data)).digest('hex');
}

module.exports = {
  encrypt,
  decrypt,
  isEncrypted,
  isLegacyEncrypted,
  isAndroidEncrypted,
  hasMasterKey,
  hashData,
};
