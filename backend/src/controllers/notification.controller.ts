import type { RequestHandler } from 'express';

import { getAuth } from '../middlewares/authenticate.middleware.js';
import { getValidated } from '../middlewares/validate.middleware.js';

import * as notificationService from '../services/notification.service.js';

import type {
    CreateBulkNotificationInput,
    CreateNotificationInput,
    ListNotificationsQuery,
    NotificationIdParams,
    UpdateNotificationInput,
} from '../validators/notification.validator.js';

import {
    canAcceptNotificationConnection,
    openNotificationStream,
} from '../services/notification-stream.service.js';

import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const notificationIdOf = (req: Parameters<RequestHandler>[0]) => {
    const { notificationId } =
        getValidated<NotificationIdParams>(req, 'params');

    return notificationId;
};

/**
 * GET /notifications/stream
 *
 * Opens a persistent, authenticated notification stream.
 */
export const streamNotifications: RequestHandler = (req, res) => {
    const { userId, sessionId } = getAuth(req);

    if (!canAcceptNotificationConnection(userId)) {
        return res
            .status(429)
            .json(
                new ApiResponse(
                    429,
                    null,
                    'Too many active notification connections.',
                ),
            );
    }

    openNotificationStream(req, res, userId, sessionId);
};

/**
 * POST /notifications
 */
export const createNotification: RequestHandler = asyncHandler(
    async (req, res) => {
        const actor = getAuth(req);

        const input =
            getValidated<CreateNotificationInput>(req, 'body');

        const data = await notificationService.createNotification(
            actor,
            input,
        );

        return res
            .status(201)
            .json(
                new ApiResponse(
                    201,
                    data,
                    'Notification created successfully.',
                ),
            );
    },
);


/**
 * POST /notifications/bulk
 *
 * Creates notifications for all eligible interns in a batch or team.
 */
export const createBulkNotifications: RequestHandler = asyncHandler(
    async (req, res) => {
        const actor = getAuth(req);

        const input =
            getValidated<CreateBulkNotificationInput>(req, 'body');

        const data = await notificationService.createBulkNotifications(
            actor,
            input,
        );

        return res
            .status(201)
            .json(
                new ApiResponse(
                    201,
                    data,
                    'Bulk notifications created successfully.',
                ),
            );
    },
);


/**
 * GET /notifications
 */
export const listNotifications: RequestHandler = asyncHandler(
    async (req, res) => {
        const { userId } = getAuth(req);

        const query =
            getValidated<ListNotificationsQuery>(req, 'query');

        const data = await notificationService.listNotifications(
            userId,
            query,
        );

        return res
            .status(200)
            .json(
                new ApiResponse(
                    200,
                    data,
                    'Notifications fetched successfully.',
                ),
            );
    },
);

/**
 * GET /notifications/:notificationId
 */
export const getNotification: RequestHandler = asyncHandler(
    async (req, res) => {
        const { userId } = getAuth(req);

        const data = await notificationService.getNotification(
            userId,
            notificationIdOf(req),
        );

        return res
            .status(200)
            .json(
                new ApiResponse(
                    200,
                    data,
                    'Notification fetched successfully.',
                ),
            );
    },
);

/**
 * PATCH /notifications/:notificationId
 */
export const updateNotification: RequestHandler = asyncHandler(
    async (req, res) => {
        const { userId } = getAuth(req);

        const input =
            getValidated<UpdateNotificationInput>(req, 'body');

        const data = await notificationService.updateNotification(
            userId,
            notificationIdOf(req),
            input,
        );

        return res
            .status(200)
            .json(
                new ApiResponse(
                    200,
                    data,
                    'Notification updated successfully.',
                ),
            );
    },
);

/**
 * DELETE /notifications/:notificationId
 */
export const deleteNotification: RequestHandler = asyncHandler(
    async (req, res) => {
        const { userId } = getAuth(req);

        const data = await notificationService.deleteNotification(
            userId,
            notificationIdOf(req),
        );

        return res
            .status(200)
            .json(
                new ApiResponse(
                    200,
                    data,
                    'Notification deleted successfully.',
                ),
            );
    },
);