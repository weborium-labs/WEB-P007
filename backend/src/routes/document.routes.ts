import { Router } from 'express';

import {
    completeUpload,
    createUploadUrl,
    getBatchVerificationRequests,
    getDocumentReqCount,
    getMyDocumentDownloadUrl,
    getMyDocuments,
    getUserDocumentDownloadUrl,
    getUserDocuments,
    reviewUserDocuments,
} from '../controllers/document.controller.js';

import { authenticate } from '../middlewares/authenticate.middleware.js';
import { authorize } from '../middlewares/authorize.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';

import { Role } from '../generated/prisma/enums.js';

import {
    completeUploadSchema,
    documentTypeParamSchema,
    requestsParamsSchema,
    requestsQuerySchema,
    reviewSchema,
    uploadUrlSchema,
    userDocumentParamsSchema,
    userIdParamSchema,
} from '../validators/document.validator.js';

const router: Router = Router();

router.use(authenticate);

// Intern document operations
router.get(
    '/me',
    authorize(Role.INTERN, Role.HR),
    getMyDocuments,
);

router.get('/total-documents-requests/:batchId',authorize(Role.HR),getDocumentReqCount)

router.post(
    '/upload-url',
    authorize(Role.INTERN),
    validate(uploadUrlSchema),
    createUploadUrl,
);

router.post(
    '/complete',
    authorize(Role.INTERN),
    validate(completeUploadSchema),
    completeUpload,
);

router.get(
    '/me/:docType/download-url',
    authorize(Role.INTERN),
    validate({ params: documentTypeParamSchema }),
    getMyDocumentDownloadUrl,
);

// HR / Admin document operations
router.get(
    '/users/:userId',
    authorize(Role.HR, Role.ADMIN),
    validate({ params: userIdParamSchema }),
    getUserDocuments,
);

router.get(
    '/users/:userId/:docType/download-url',
    authorize(Role.HR, Role.ADMIN),
    validate({ params: userDocumentParamsSchema }),
    getUserDocumentDownloadUrl,
);

// HR verification queue + approve/reject decisions
router.get(
    '/requests/:batchId',
    authorize(Role.HR, Role.ADMIN),
    validate({
        params: requestsParamsSchema,
        query: requestsQuerySchema,
    }),
    getBatchVerificationRequests,
);

router.patch(
    '/users/:userId/review',
    authorize(Role.HR, Role.ADMIN),
    validate(reviewSchema),
    reviewUserDocuments,
);

export default router;
