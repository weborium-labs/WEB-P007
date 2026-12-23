
import { describe, expect, it } from 'vitest';

import {
    createBulkNotificationSchema,
} from './notification.validator.js';

describe('createBulkNotificationSchema', () => {
    const validBatchRequest = {
        audience: {
            type: 'BATCH',
            batchId: '550e8400-e29b-41d4-a716-446655440000',
        },
        title: 'Batch Announcement',
        message: 'Please check the updated schedule.',
    };

    it('accepts a valid batch notification', () => {
        expect(
            createBulkNotificationSchema.safeParse(validBatchRequest).success,
        ).toBe(true);
    });

    it('accepts a valid team notification', () => {
        const result = createBulkNotificationSchema.safeParse({
            ...validBatchRequest,
            audience: {
                type: 'TEAM',
                teamId: '550e8400-e29b-41d4-a716-446655440001',
            },
        });

        expect(result.success).toBe(true);
    });

    it('rejects an invalid batch ID', () => {
        const result = createBulkNotificationSchema.safeParse({
            ...validBatchRequest,
            audience: {
                type: 'BATCH',
                batchId: 'invalid-id',
            },
        });

        expect(result.success).toBe(false);
    });

    it('rejects a missing audience', () => {
        const { audience, ...request } = validBatchRequest;

        expect(
            createBulkNotificationSchema.safeParse(request).success,
        ).toBe(false);
    });

    it('rejects an unknown audience type', () => {
        const result = createBulkNotificationSchema.safeParse({
            ...validBatchRequest,
            audience: {
                type: 'EVERYONE',
            },
        });

        expect(result.success).toBe(false);
    });

    it('rejects unexpected properties', () => {
        const result = createBulkNotificationSchema.safeParse({
            ...validBatchRequest,
            unexpected: true,
        });

        expect(result.success).toBe(false);
    });
});
