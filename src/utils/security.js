// utils/security.js - Web Crypto hashing, signed session tokens, sanitization & cookies
// Works identically in Cloudflare Workers and Node.js 20+

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export const WEAK_PINS = new Set([
  "0000", "1111", "1234", "2222", "3333", "4444",
  "5555", "6666", "7777", "8888", "9999"
]);

function fromHex(hexStr) {
  if (typeof hexStr !== "string" || hexStr.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hexStr)) {
    return null;
  }
  const bytes = new Uint8Array(hexStr.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hexStr.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

async function derivePinAesKey(salt, pepper = "") {
  const material = await globalThis.crypto.subtle.digest(
    "SHA-256",
    textEncoder.encode(`jeol-pin-enc-v1:${String(pepper)}:${String(salt)}`)
  );
  return await globalThis.crypto.subtle.importKey(
    "raw",
    material,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"]
  );
}

/**
 * Encrypts a 4-digit PIN using AES-256-GCM so authorized Owners can view saved PINs without storing plaintext.
 */
export async function encryptPin(pin, salt, pepper = "") {
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(iv);
  const key = await derivePinAesKey(salt, pepper);
  const cipherBuf = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    textEncoder.encode(String(pin))
  );
  return `v1:${toHex(iv)}:${toHex(cipherBuf)}`;
}

/**
 * Decrypts a stored AES-256-GCM PIN payload; returns null for legacy/invalid values.
 */
export async function decryptPin(encryptedValue, salt, pepper = "") {
  if (!encryptedValue || typeof encryptedValue !== "string") return null;
  const parts = encryptedValue.split(":");
  if (parts.length !== 3 || parts[0] !== "v1") return null;
  const iv = fromHex(parts[1]);
  const cipherBytes = fromHex(parts[2]);
  if (!iv || iv.length !== 12 || !cipherBytes || cipherBytes.length === 0) return null;
  try {
    const key = await derivePinAesKey(salt, pepper);
    const plainBuf = await globalThis.crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      cipherBytes
    );
    return textDecoder.decode(plainBuf);
  } catch {
    return null;
  }
}

export function toHex(bytes) {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function randomHex(byteLength = 16) {
  const bytes = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(bytes);
  return toHex(bytes);
}

/**
 * Generates a cryptographically unbiased random 4-digit PIN string ("0000"-"9999").
 */
export function generateFourDigitPin() {
  const arr = new Uint32Array(1);
  // Rejection sampling to avoid modulo bias
  const limit = Math.floor(0x100000000 / 10000) * 10000;
  let num = 0;
  do {
    globalThis.crypto.getRandomValues(arr);
    num = arr[0];
  } while (num >= limit);
  return String(num % 10000).padStart(4, "0");
}

/**
 * Generates a cryptographically unbiased human-readable recovery code (JEOL-XXXX-XXXX).
 */
export function generateRecoveryCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // excludes 0, O, 1, I
  const limit = Math.floor(256 / alphabet.length) * alphabet.length;
  const chars = [];
  const buf = new Uint8Array(1);
  while (chars.length < 8) {
    globalThis.crypto.getRandomValues(buf);
    if (buf[0] < limit) {
      chars.push(alphabet[buf[0] % alphabet.length]);
    }
  }
  return `JEOL-${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}`;
}

/**
 * Normalizes a recovery code by uppercasing and stripping dashes/whitespace.
 */
export function normalizeRecoveryCode(code) {
  return String(code ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

export async function sha256Hex(input) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", textEncoder.encode(String(input)));
  return toHex(digest);
}

/**
 * Iterated salted SHA-256 hash for PINs (PBKDF2-HMAC-SHA256, 20k iterations).
 */
export async function hashPin(pin, salt, pepper = "") {
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    "raw",
    textEncoder.encode(`${String(pin)}:${pepper}`),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );
  const derived = await globalThis.crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: textEncoder.encode(String(salt)),
      iterations: 20000,
      hash: "SHA-256"
    },
    keyMaterial,
    256
  );
  return toHex(derived);
}

/**
 * Constant-time string equality check.
 */
export function constantTimeEqual(a, b) {
  const sA = String(a ?? "");
  const sB = String(b ?? "");
  const len = Math.max(sA.length, sB.length);
  let diff = sA.length ^ sB.length;
  for (let i = 0; i < len; i++) {
    diff |= (sA.charCodeAt(i) || 0) ^ (sB.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export async function verifyPin(pin, salt, expectedHash, pepper = "") {
  const actual = await hashPin(pin, salt, pepper);
  return constantTimeEqual(actual, expectedHash);
}

export async function signValue(value, secret) {
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    textEncoder.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await globalThis.crypto.subtle.sign("HMAC", key, textEncoder.encode(String(value)));
  return toHex(sig);
}

export async function verifySignedCookie(cookieValue, secret) {
  if (!cookieValue || typeof cookieValue !== "string") return null;
  const dotIdx = cookieValue.lastIndexOf(".");
  if (dotIdx <= 0) return null;
  const token = cookieValue.slice(0, dotIdx);
  const sig = cookieValue.slice(dotIdx + 1);
  if (!token || !sig) return null;
  const expected = await signValue(token, secret);
  if (!constantTimeEqual(sig, expected)) return null;
  return token;
}

export async function createSignedCookie(token, secret) {
  const sig = await signValue(token, secret);
  return `${token}.${sig}`;
}

export function parseCookies(cookieHeader = "") {
  const out = {};
  if (!cookieHeader) return out;
  cookieHeader.split(";").forEach((part) => {
    const idx = part.indexOf("=");
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  });
  return out;
}

/**
 * Strips control characters and caps length for clean DB storage.
 */
export function sanitizeText(value, maxLen = 200) {
  return String(value ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .trim()
    .slice(0, maxLen);
}

/**
 * Escapes CSV fields and guards against spreadsheet formula injection (=, +, -, @, tab, CR).
 */
export function escapeCsvCell(value) {
  let str = String(value ?? "").replace(/\r?\n/g, " ");
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function getClientIpKey(c) {
  return (
    c.req.header("cf-connecting-ip") ||
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local-client"
  );
}
