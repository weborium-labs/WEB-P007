import { Prisma } from '../generated/prisma/client.js';

import { prisma } from '../lib/prisma.js';
import { ApiError } from '../utils/ApiError.js';

import type {
    CreateNotificationInput,
    ListNotificationsQuery,
    UpdateNotificationInput,
} from '../validators/notification.validator.js';
import { publishNotificationEvent } from './notification-stream.service.js';

/**
 * Create a notification for an existing user.
 *
 * Recipient existence is checked because the current Notification model
 * does not have a Prisma relation or database foreign key to User.
 */
export const createNotification = async (
    input: CreateNotificationInput,
) => {
    const recipient = await prisma.user.findUnique({
        where: {
            id: input.userId,
        },
        select: {
            id: true,
        },
    });

    if (!recipient) {
        throw new ApiError(404, 'Notification recipient not found.');
    }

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