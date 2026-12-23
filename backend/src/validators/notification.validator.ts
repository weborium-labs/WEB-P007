import { z } from 'zod';

import {
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
} from '../constants/pagination.constants.js';

const uuid = (label: string) =>
    z.uuid({ error: `${label} must be a valid UUID.` });

const titleSchema = z
    .string({ error: 'Title is required.' })
    .trim()
    .min(1, 'Title is required.')
    .max(120, 'Title cannot exceed 120 characters.');

const messageSchema = z
    .string({ error: 'Message is required.' })
    .trim()
    .min(1, 'Message is required.')
    .max(5000, 'Message cannot exceed 5000 characters.');

const linkSchema = z
    .string()
    .trim()
    .min(1, 'Link cannot be empty.')
    .max(2048, 'Link cannot exceed 2048 characters.')
    .refine(
        (value) => {
            if (
                value.startsWith('/') &&
                !value.startsWith('//') &&
                !value.includes('\\') &&
                !/[\u0000-\u001F]/.test(value)
            ) {
                return true;
            }

            try {
                const url = new URL(value);

                return (
                    url.protocol === 'https:' &&
                    Boolean(url.hostname) &&
                    !url.username &&
                    !url.password
                );
            } catch {
                return false;
            }
        },
        {
            error: 'Link must be an internal path or a valid HTTPS URL.',
        },
    )
    .optional();

/**
 * POST /notifications
 * Only HR, GPM, and ADMIN can access this endpoint.
 */
export const createNotificationSchema = z.strictObject({
    userId: uuid('User ID'),
    title: titleSchema,
    message: messageSchema,
    link: linkSchema,
});

/**
 * GET /notifications/:notificationId
 */
export const notificationIdParamSchema = z.strictObject({
    notificationId: uuid('Notification ID'),
});

/**
 * PATCH /notifications/:notificationId
 */
export const updateNotificationSchema = z
    .strictObject({
        isRead: z.boolean({
            error: 'isRead must be a boolean.',
        }),
    });

/**
 * GET /notifications
 */
export const listNotificationsQuerySchema = z.object({
    page: z.coerce
        .number()
        .int()
        .min(1)
        .default(1),

    limit: z.coerce
        .number()
        .int()
        .min(1)
        .max(MAX_PAGE_SIZE)
        .default(DEFAULT_PAGE_SIZE),

    isRead: z
        .enum(['true', 'false'])
        .transform((value) => value === 'true')
        .optional(),
});

export type CreateNotificationInput = z.infer<
    typeof createNotificationSchema
>;

export type NotificationIdParams = z.infer<
    typeof notificationIdParamSchema
>;

export type UpdateNotificationInput = z.infer<
    typeof updateNotificationSchema
>;

export type ListNotificationsQuery = z.infer<
    typeof listNotificationsQuerySchema
>;

export const createBulkNotificationSchema = z.strictObject({
    audience: z.discriminatedUnion('type', [
        z.strictObject({
            type: z.literal('BATCH'),
            batchId: uuid('Batch ID')
        }),

        z.strictObject({
            type: z.literal('TEAM'),
            teamId: uuid('Team ID')
        }),

        // One recipient, scoped exactly like the batch/team audiences: the
        // user must sit inside a batch (and optionally a team) the actor may
        // notify. An HR can reach a user with no team as long as the batch
        // itself is in their scope.
        z.strictObject({
            type: z.literal('USER'),
            userId: uuid('User ID')
        })
    ]),

    title: titleSchema,
    message: messageSchema,
    link: linkSchema
});

export type CreateBulkNotificationInput = z.infer<
    typeof createBulkNotificationSchema>;