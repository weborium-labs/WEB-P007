import { Router } from 'express';

import { Role } from '../generated/prisma/client.js';
import {
    assignMoreInterns,
    createTask,
    deleteTask,
    evaluateAssignment,
    getAllTasks,
    getSubmissionFileDownloadUrl,
    getSubmissionUploadUrl,
    getTaskAttachmentDownloadUrl,
    getTaskAttachmentUploadUrl,
    getTaskById,
    submitAssignment,
    updateTask,
} from '../controllers/task.controller.js';
import { authenticate } from '../middlewares/authenticate.middleware.js';
import { authorize } from '../middlewares/authorize.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import {
    assignMoreInternsSchema,
    createSubmissionUploadUrlSchema,
    createTaskSchema,
    createTaskUploadUrlSchema,
    evaluateAssignmentSchema,
    listTasksSchema,
    submissionFileDownloadSchema,
    submitAssignmentSchema,
    taskAttachmentDownloadSchema,
    taskIdParamSchema,
    updateTaskSchema,
} from '../validators/task.validator.js';

const router: Router = Router();

router.use(authenticate);

// Step 1: Presigned Upload URLs (Direct-to-R2)
router.post(
    '/attachments/upload-url',
    authorize(Role.HR, Role.GPM, Role.ADMIN),
    validate(createTaskUploadUrlSchema),
    getTaskAttachmentUploadUrl,
);

router.post(
    '/assignments/:assignmentId/upload-url',
    authorize(Role.INTERN),
    validate(createSubmissionUploadUrlSchema),
    getSubmissionUploadUrl,
);

// Task CRUD
router.get('/', validate(listTasksSchema), getAllTasks);
router.get('/:taskId', validate(taskIdParamSchema), getTaskById);

router.post(
    '/',
    authorize(Role.HR, Role.GPM, Role.ADMIN),
    validate(createTaskSchema),
    createTask,
);

router.patch(
    '/:taskId',
    authorize(Role.HR, Role.GPM, Role.ADMIN),
    validate(updateTaskSchema),
    updateTask,
);

router.post(
    '/:taskId/assign',
    authorize(Role.HR, Role.GPM, Role.ADMIN),
    validate(assignMoreInternsSchema),
    assignMoreInterns,
);

router.delete(
    '/:taskId',
    authorize(Role.HR, Role.GPM, Role.ADMIN),
    validate(taskIdParamSchema),
    deleteTask,
);

// Intern Submission & Manager Evaluation
router.patch(
    '/assignments/:assignmentId/submit',
    authorize(Role.INTERN),
    validate(submitAssignmentSchema),
    submitAssignment,
);

router.patch(
    '/assignments/:assignmentId/evaluate',
    authorize(Role.HR, Role.GPM, Role.ADMIN),
    validate(evaluateAssignmentSchema),
    evaluateAssignment,
);

// Presigned Download URLs (60s expiry)
router.get(
    '/:taskId/attachments/download-url',
    validate(taskAttachmentDownloadSchema),
    getTaskAttachmentDownloadUrl,
);

router.get(
    '/assignments/:assignmentId/files/download-url',
    validate(submissionFileDownloadSchema),
    getSubmissionFileDownloadUrl,
);

export default router;