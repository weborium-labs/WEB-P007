import { Prisma } from '../generated/prisma/client.js';

import { prisma } from '../lib/prisma.js';
import { ApiError } from '../utils/ApiError.js';

import type {
    CreateNotificationInput,
    ListNotificationsQuery,
    UpdateNotificationInput,
} from '../validators/notification.validator.js';
import { publishNotificationEvent } from './notification-stream.service.js';

import { Role } from '../generated/prisma/client.js';
import type { AuthContext } from '../types/express.js';
import type { CreateBulkNotificationInput } from '../validators/notification.validator.js';
import { hrBatchScope } from './batch.service.js';




/**
 * Resolve eligible recipients for bulk notifications.
 *
 * Authorization:
 * - ADMIN: Can notify any batch or team.
 * - HR: Can notify batches within their HR scope and teams belonging to those batches.
 * - GPM: Can notify only teams they directly lead or manage.
 * - INTERN: Cannot send bulk notifications.
 *
 * Only active interns are notification recipients.
 */
export const resolveBulkNotificationRecipient = async (
    actor: AuthContext,
    audience: CreateBulkNotificationInput['audience'],
): Promise<string[]> => {
    if (actor.role === Role.INTERN) {
        throw new ApiError(
            403,
            'Interns cannot send bulk notifications.',
        );
    }

    // BATCH AUDIENCE
    if (audience.type === 'BATCH') {
        if (actor.role === Role.GPM) {
            throw new ApiError(
                403,
                'Group Managers cannot send batch-wide notifications.',
            );
        }

        const batch = await prisma.batch.findFirst({
            where: {
                id: audience.batchId,
                ...(actor.role === Role.HR
                    ? hrBatchScope(actor)
                    : {}),
            },
            select: {
                id: true,
            },
        });

        if (!batch) {
            throw new ApiError(
                404,
                'Batch not found or you do not have permission to access it.',
            );
        }

        const interns = await prisma.user.findMany({
            where: {
                batchId: batch.id,
                role: Role.INTERN,
                activeStatus: true,
            },
            select: {
                id: true,
            },
        });

        return [...new Set(interns.map((intern) => intern.id))];
    }

    // TEAM AUDIENCE
    if (audience.type === 'TEAM') {
        const team = await prisma.team.findFirst({
            where: {
                id: audience.teamId,

                // HR can access teams belonging to their assigned batches.
                ...(actor.role === Role.HR
                    ? {
                        batch: {
                            is: hrBatchScope(actor),
                        },
                    }
                    : {}),

                // GPM can access only teams they manage.
                ...(actor.role === Role.GPM
                    ? {
                        OR: [
                            { gpmId: actor.userId },
                            {
                                groupManagers: {
                                    some: {
                                        id: actor.userId,
                                    },
                                },
                            },
                        ],
                    }
                    : {}),
            },
            select: {
                id: true,
                interns: {
                    where: {
                        role: Role.INTERN,
                        activeStatus: true,
                    },
                    select: {
                        id: true,
                    },
                },
            },
        });

        if (!team) {
            throw new ApiError(
                404,
                'Team not found or you do not have permission to access it.',
            );
        }

        return [...new Set(team.interns.map((intern) => intern.id))];
    }

    // USER AUDIENCE
    if (audience.type === 'USER') {
        const recipient = await resolveDirectRecipient(
            actor,
            audience.userId,
        );

        return [recipient.id];
    }

    throw new ApiError(
        400,
        'Unsupported notification audience.',
    );
};

/**
 * Resolve one recipient for a direct (single-user) notification, enforcing
 * the same audience scope as the batch/team bulk routes:
 *
 * - ADMIN: any user.
 * - HR: only a user who belongs to a batch in `hrBatchScope` — owning it or
 *   being assigned to it. The user's team is irrelevant, so an intern with
 *   no team is still reachable.
 * - GPM: only an active intern in a team they lead or manage.
 * - INTERN: cannot notify anyone.
 *
 * Returns the recipient row (id only) or throws 403/404.
 */
export const resolveDirectRecipient = async (
    actor: AuthContext,
    userId: string,
): Promise<{ id: string }> => {
    if (actor.role === Role.INTERN) {
        throw new ApiError(
            403,
            'Interns cannot send notifications.',
        );
    }

    if (actor.role === Role.GPM) {
        const member = await prisma.user.findFirst({
            where: {
                id: userId,
                role: Role.INTERN,
                activeStatus: true,
                internTeams: {
                    some: {
                        OR: [
                            { gpmId: actor.userId },
                            {
                                groupManagers: {
                                    some: { id: actor.userId },
                                },
                            },
                        ],
                    },
                },
            },
            select: { id: true },
        });

        if (!member) {
            throw new ApiError(
                403,
                'You can only notify interns in teams you manage.',
            );
        }

        return member;
    }

    // ADMIN (unscoped) and HR (batch-scoped).
    const recipient = await prisma.user.findFirst({
        where: {
            id: userId,
            ...(actor.role === Role.HR
                ? {
                    batch: {
                        is: hrBatchScope(actor),
                    },
                }
                : {}),
        },
        select: { id: true },
    });

    if (!recipient) {
        // Distinguish "does not exist" from "exists but out of scope" for
        // every role — an HR poking at a foreign user gets a clear 403.
        const exists = await prisma.user.findUnique({
            where: { id: userId },
            select: { id: true },
        });

        if (actor.role === Role.HR && exists) {
            throw new ApiError(
                403,
                'You can only notify users in your assigned batches.',
            );
        }

        throw new ApiError(404, 'Notification recipient not found.');
    }

    return recipient;
};

/**
 * Create notifications for all eligible recipients in a batch or team.
 *
 * Each recipient receives an independent notification record.
 * Real-time delivery is attempted after successful database insertion.
 */

/**
 * Create notifications for all eligible recipients in a batch or team.
 *
 * Each recipient receives an independent notification record.
 * Real-time delivery is attempted after successful database insertion.
 */
export const createBulkNotifications = async (
    actor: AuthContext,
    input: CreateBulkNotificationInput,
) => {
    // 1. Resolve and authorize recipients.
    const recipientIds = await resolveBulkNotificationRecipient(
        actor,
        input.audience,
    );

    // 2. Do not create an empty bulk notification.
    if (recipientIds.length === 0) {
        throw new ApiError(
            400,
            'No active interns found for the selected audience.',
        );
    }

    // 3. Insert all notification records in one database operation.
    const notifications = await prisma.notification.createManyAndReturn({
        data: recipientIds.map((userId) => ({
            userId,
            title: input.title,
            message: input.message,
            link: input.link ?? null,
        })),
        select: {
            id: true,
            userId: true,
            title: true,
            message: true,
            isRead: true,
            link: true,
            createdAt: true,
        },
    });

    // 4. Publish individual events to each recipient's active SSE connections.
    for (const notification of notifications) {
        const { userId, ...streamData } = notification;

        publishNotificationEvent(userId, {
            event: 'notification.created',
            data: streamData,
        });
    }

    // 5. Return a summary instead of thousands of notification objects.
    return {
        audienceType: input.audience.type,
        recipientCount: recipientIds.length,
        createdCount: notifications.length,
    };
};


/**
 * Create a notification for an existing user.
 *
 * Recipient existence is checked because the current Notification model
 * does not have a Prisma relation or database foreign key to User, and the
 * same audience scope as the bulk routes applies (an HR may only notify
 * users inside their assigned batches).
 */
export const createNotification = async (
    actor: AuthContext,
    input: CreateNotificationInput,
) => {
    const recipient = await resolveDirectRecipient(
        actor,
        input.userId,
    );

    const notification = await prisma.notification.create({
        data: {
            userId: recipient.id,
            title: input.title,
            message: input.message,
            link: input.link,
        },
        select: {
            id: true,
            userId: true,
            title: true,
            message: true,
            isRead: true,
            link: true,
            createdAt: true,
        },
    });

    const { userId, ...streamData } = notification;

    publishNotificationEvent(userId, {
        event: 'notification.created',
        data: streamData,
    });

    return notification;
};

/**
 * Fetch only the authenticated user's notifications.
 */
export const listNotifications = async (
    userId: string,
    query: ListNotificationsQuery,
) => {
    const { page, limit, isRead } = query;

    const where: Prisma.NotificationWhereInput = {
        userId,
        ...(isRead !== undefined ? { isRead } : {}),
    };

    const skip = (page - 1) * limit;

    const [notifications, total] = await prisma.$transaction([
        prisma.notification.findMany({
            where,
            select: {
                id: true,
                title: true,
                message: true,
                isRead: true,
                link: true,
                createdAt: true,
            },
            orderBy: [
                { createdAt: 'desc' },
                { id: 'desc' },
            ],
            skip,
            take: limit,
        }),

        prisma.notification.count({
            where,
        }),
    ]);

    return {
        notifications,
        pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
        },
    };
};

/**
 * Fetch one notification belonging to the authenticated user.
 */
export const getNotification = async (
    userId: string,
    notificationId: string,
) => {
    const notification = await prisma.notification.findFirst({
        where: {
            id: notificationId,
            userId,
        },
        select: {
            id: true,
            title: true,
            message: true,
            isRead: true,
            link: true,
            createdAt: true,
        },
    });

    if (!notification) {
        throw new ApiError(404, 'Notification not found.');
    }

    return notification;
};

/**
 * Update the read status of the authenticated user's notification.
 *
 * updateMany makes the ownership condition part of the database write,
 * avoiding a separate ownership check followed by an unrestricted update.
 */
export const updateNotification = async (
    userId: string,
    notificationId: string,
    input: UpdateNotificationInput,
) => {
    const result = await prisma.notification.updateMany({
        where: {
            id: notificationId,
            userId,
        },
        data: {
            isRead: input.isRead,
        },
    });

    if (result.count === 0) {
        throw new ApiError(404, 'Notification not found.');
    }

    const notification = await getNotification(userId, notificationId);

    publishNotificationEvent(userId, {
        event: 'notification.updated',
        data: notification,
    });

    return notification;
};

/**
 * Delete only the authenticated user's notification.
 */
export const deleteNotification = async (
    userId: string,
    notificationId: string,
) => {
    const result = await prisma.notification.deleteMany({
        where: {
            id: notificationId,
            userId,
        },
    });

    if (result.count === 0) {
        throw new ApiError(404, 'Notification not found.');
    }

    publishNotificationEvent(userId, {
        event: 'notification.deleted',
        data: {
            notificationId,
        },
    });

    return {
        id: notificationId,
    };
};