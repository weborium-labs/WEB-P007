import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // Standard 96-bit nonce for GCM

export interface EncryptedPayload {
    iv: string;
    tag: string;
    data: string;
}

function getKeyBuffer(): Buffer {
    if (!env.PAYLOAD_ENCRYPTION_KEY) {
        throw new Error('PAYLOAD_ENCRYPTION_KEY is not configured.');
    }
    return Buffer.from(env.PAYLOAD_ENCRYPTION_KEY, 'hex');
}

export const encryptPayload = (payload: unknown): EncryptedPayload => {
    const key = getKeyBuffer();
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv(ALGORITHM, key, iv);

    const plaintext = JSON.stringify(payload);
    const encrypted = Buffer.concat([
        cipher.update(plaintext, 'utf8'),
        cipher.final(),
    ]);

    return {
        iv: iv.toString('base64'),
        tag: cipher.getAuthTag().toString('base64'),
        data: encrypted.toString('base64'),
    };
};

export const decryptPayload = <T = unknown>(
    encrypted: EncryptedPayload,
): T => {
    const key = getKeyBuffer();
    const iv = Buffer.from(encrypted.iv, 'base64');
    const tag = Buffer.from(encrypted.tag, 'base64');
    const data = Buffer.from(encrypted.data, 'base64');

    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);

    const decrypted = Buffer.concat([
        decipher.update(data),
        decipher.final(),
    ]);

    return JSON.parse(decrypted.toString('utf8')) as T;
};