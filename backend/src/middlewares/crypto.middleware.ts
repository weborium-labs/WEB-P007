import type { RequestHandler } from 'express';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import {
    decryptPayload,
    encryptPayload,
    type EncryptedPayload,
} from '../utils/crypto.js';

const shouldSkipEncryption = (req: Parameters<RequestHandler>[0]): boolean => {
    if (env.ENABLE_PAYLOAD_ENCRYPTION !== 'true') return true;
    return (
        env.NODE_ENV !== 'production' &&
        req.headers['x-skip-encryption'] === 'true'
    );
};

const isEncryptedEnvelope = (
    body: unknown,
): body is { encrypted: true; payload: EncryptedPayload } => {
    if (!body || typeof body !== 'object') return false;
    const candidate = body as Record<string, unknown>;
    if (candidate.encrypted !== true || !candidate.payload) return false;
    if (typeof candidate.payload !== 'object') return false;

    const payload = candidate.payload as Record<string, unknown>;
    return (
        typeof payload.iv === 'string' &&
        typeof payload.tag === 'string' &&
        typeof payload.data === 'string'
    );
};

/**
 * Decrypts incoming JSON request bodies sent as:
 * { encrypted: true, payload: { iv, tag, data } }
 */
export const decryptRequest: RequestHandler = (req, _res, next) => {
    if (shouldSkipEncryption(req)) return next();
    if (!req.body || Object.keys(req.body).length === 0) return next();

    if (!isEncryptedEnvelope(req.body)) {
        return next(
            new ApiError(400, 'Request payload must be encrypted.'),
        );
    }

    try {
        req.body = decryptPayload(req.body.payload);
        return next();
    } catch {
        return next(
            new ApiError(400, 'Invalid or tampered encrypted payload.'),
        );
    }
};

/**
 * Automatically encrypts every outgoing res.json() body.
 */
export const encryptResponse: RequestHandler = (req, res, next) => {
    if (shouldSkipEncryption(req)) return next();

    const originalJson = res.json.bind(res);

    res.json = (body: unknown) => {
        if (
            body &&
            typeof body === 'object' &&
            'encrypted' in body &&
            (body as { encrypted?: boolean }).encrypted === true
        ) {
            return originalJson(body);
        }

        const encryptedPayload = encryptPayload(body);
        res.setHeader('X-Content-Encrypted', 'aes-256-gcm');

        return originalJson({
            encrypted: true,
            payload: encryptedPayload,
        });
    };

    return next();
};