import { Router } from 'express';

import {
    completeUpload,
    createUploadUrl,
    getMyDocumentDownloadUrl,
    getMyDocuments,
    getUserDocumentDownloadUrl,
    getUserDocuments,
} from '../controllers/document.controller.js';

import { authenticate } from '../middlewares/authenticate.middleware.js';
import { authorize } from '../middlewares/authorize.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';

import { Role } from '../generated/prisma/enums.js';

import {
    completeUploadSchema,
    documentTypeParamSchema,
    uploadUrlSchema,
    userDocumentParamsSchema,
    userIdParamSchema,
} from '../validators/document.validator.js';

const router: Router = Router();

router.use(authenticate);

// Intern document operations
router.get(
    '/me',
    authorize(Role.INTERN),
    getMyDocuments,
);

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

export default router;
