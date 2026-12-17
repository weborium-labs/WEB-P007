import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import { env } from '../config/env.js';

/**
 * AES-256-GCM encryption for access tokens persisted on `UserSession`.
 *
 * The stored access token must be reversible (a reload returns the *same*
 * token instead of minting a new one), so plain hashing is not an option.
 * GCM is authenticated: any tampering or wrong-key decryption throws instead
 * of returning garbage.
 *
 * Envelope format (versioned to allow key rotation later):
 *
 *   v1.<base64url(iv)>.<base64url(authTag)>.<base64url(ciphertext)>
 *
 * Rules:
 *  - the key comes only from `ACCESS_TOKEN_ENCRYPTION_KEY` (never the JWT
 *    secrets, never hardcoded) and is validated to decode to 32 bytes at
 *    startup by `config/env.ts`;
 *  - IV is 12 random bytes per encryption (GCM standard);
 *  - plaintext tokens and the key are never logged.
 */

const ENVELOPE_VERSION = 'v1';
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const KEY_BYTES = 32;

const decodeKey = (): Buffer => {
  const key = Buffer.from(env.ACCESS_TOKEN_ENCRYPTION_KEY, 'base64');

  // env.ts already validates this at startup; this guard protects against
  // future call sites constructing the module before env parsing.
  if (key.length !== KEY_BYTES) {
    throw new Error('ACCESS_TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes.');
  }

  return key;
};

const encryptionKey = decodeKey();

const toBase64Url = (value: Buffer): string => value.toString('base64url');

const fromBase64Url = (value: string): Buffer => Buffer.from(value, 'base64url');

/** Encrypts an access token into a versioned, tamper-evident envelope. */
export const encryptAccessToken = (plaintext: string): string => {
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);

  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [ENVELOPE_VERSION, toBase64Url(iv), toBase64Url(authTag), toBase64Url(ciphertext)].join('.');
};

/**
 * Decrypts a stored access token.
 *
 * Throws on a malformed envelope, an unknown version, a wrong key or any
 * tampering — callers treat that as "token unusable, mint a fresh one via
 * refresh" and never surface the error details.
 */
export const decryptAccessToken = (envelope: string): string => {
  const parts = envelope.split('.');

  if (parts.length !== 4 || parts[0] !== ENVELOPE_VERSION) {
    throw new Error('Unsupported access-token envelope.');
  }

  const [, ivPart, tagPart, ciphertextPart] = parts;
  const iv = fromBase64Url(ivPart);
  const authTag = fromBase64Url(tagPart);

  if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_BYTES) {
    throw new Error('Malformed access-token envelope.');
  }

  const decipher = createDecipheriv('aes-256-gcm', encryptionKey, iv);
  decipher.setAuthTag(authTag);

  const plaintext = Buffer.concat([decipher.update(fromBase64Url(ciphertextPart)), decipher.final()]);

  return plaintext.toString('utf8');
};
