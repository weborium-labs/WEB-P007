import { Router } from 'express';

import {
    createBulkNotifications,
    createNotification,
    deleteNotification,
    getNotification,
    listNotifications,
    streamNotifications,
    updateNotification,
} from '../controllers/notification.controller.js';

import { Role } from '../generated/prisma/client.js';

import { authenticate } from '../middlewares/authenticate.middleware.js';
import { authorize } from '../middlewares/authorize.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';

import {
    createBulkNotificationSchema,
    createNotificationSchema,
    listNotificationsQuerySchema,
    notificationIdParamSchema,
    updateNotificationSchema,
} from '../validators/notification.validator.js';


const router: Router = Router();

router.use(authenticate);


// List the authenticated user's notifications.
router.get(
    '/',
    validate({ query: listNotificationsQuerySchema }),
    listNotifications,
);

// Open an authenticated SSE connection.
router.get('/stream', streamNotifications);

// Create a notification. Restricted to privileged roles.
router.post(
    '/',
    authorize(Role.HR, Role.GPM, Role.ADMIN),
    validate({ body: createNotificationSchema }),
    createNotification,
);

// Create notifications for an entire batch or team.
router.post(
    '/bulk',
    authorize(Role.HR, Role.GPM, Role.ADMIN),
    validate({ body: createBulkNotificationSchema }),
    createBulkNotifications,
);

// Get one notification belonging to the authenticated user.
router.get(
    '/:notificationId',
    validate({ params: notificationIdParamSchema }),
    getNotification,
);

// Update the read status of the authenticated user's notification.
router.patch(
    '/:notificationId',
    validate({
        params: notificationIdParamSchema,
        body: updateNotificationSchema,
    }),
    updateNotification,
);

// Delete the authenticated user's notification.
router.delete(
    '/:notificationId',
    validate({ params: notificationIdParamSchema }),
    deleteNotification,
);

export default router;