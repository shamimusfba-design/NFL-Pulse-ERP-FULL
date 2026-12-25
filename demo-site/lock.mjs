// The password lock of the factory's own data: AES-256-GCM, the key comes from the password by PBKDF2. sw.ts opens it in the browser.
import { webcrypto } from 'node:crypto';

const ROUNDS = 600_000, b64 = (x) => Buffer.from(x).toString('base64');
async function keyOf(password, salt, rounds) {
  const raw = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return webcrypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
/** The first 12 bytes of what comes out are the start value of the lock. */
async function seal(key, bytes) { const iv = webcrypto.getRandomValues(new Uint8Array(12)); return Buffer.concat([iv, Buffer.from(await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes))]); }

/** `old` is the lock of the data before: with the same salt a device that knows the password opens the new data by itself. */
export async function lock(password, data, old) {
  if (!password || password.length < 16) throw new Error('FACTORY_PASSWORD needs at least 16 characters: anybody can download the locked file and try');
  const salt = old ? Buffer.from(old.salt, 'base64') : webcrypto.getRandomValues(new Uint8Array(16)), rounds = old?.rounds || ROUNDS, key = await keyOf(password, salt, rounds);
  return { bytes: await seal(key, data), lock: { salt: b64(salt), rounds, check: b64(await seal(key, new TextEncoder().encode('open'))) } };
}
