import { Router, type Router as ExpressRouter } from 'express';

import {
  archiveBatch,
  createBatch,
  getBatch,
  getBatchById,
  getBatchCode,
  getBatchIdFromUserId,
  listBatches,
  listBatchInterns,
  listHrCandidates,
  restoreBatch,
  setBatchHr,
  updateBatch,
} from '../controllers/batch.controller.js';
import { Role } from '../generated/prisma/client.js';
import { authenticate } from '../middlewares/authenticate.middleware.js';
import { authorize } from '../middlewares/authorize.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import {
  assignBatchHrSchema,
  batchIdParamSchema,
  createBatchSchema,
  hrCandidatesQuerySchema,
  listBatchesQuerySchema,
  updateBatchSchema,
} from '../validators/batch.validator.js';

const router: ExpressRouter = Router();

router.use(authenticate);

router.get('/', validate({ query: listBatchesQuerySchema }), listBatches);

// Type-ahead source for the HR-owner assignment UI. Must be registered
// before `/:batchId`, otherwise `hr-candidates` would be parsed as a batch id.
router.get(
  '/hr-candidates',
  authorize(Role.ADMIN, Role.HR),
  validate({ query: hrCandidatesQuerySchema }),
  listHrCandidates,
);

router.get('/:batchId', validate({ params: batchIdParamSchema }), getBatch);

// Every intern of a batch — placed in a team or not — for the details view.
// Two segments, so it cannot collide with `/:batchId`; registered up here
// with the other fixed paths for readability. ADMIN+HR, mirroring the page.
router.get(
  '/:batchId/interns',
  authorize(Role.ADMIN, Role.HR),
  validate({ params: batchIdParamSchema }),
  listBatchInterns,
);

router.get('/get-by-id/:batchId', validate({ params: batchIdParamSchema }), getBatchById);

router.post('/', authorize(Role.ADMIN, Role.HR), validate({ body: createBatchSchema }), createBatch);

router.patch(
  '/:batchId',
  authorize(Role.ADMIN, Role.HR),
  validate({ params: batchIdParamSchema, body: updateBatchSchema }),
  updateBatch,
);

router.put(
  '/:batchId/hr',
  authorize(Role.ADMIN , Role.HR),
  validate({ params: batchIdParamSchema, body: assignBatchHrSchema }),
  setBatchHr,
);

router.delete('/:batchId', authorize(Role.ADMIN, Role.HR), validate({ params: batchIdParamSchema }), archiveBatch);
router.post('/:batchId/restore', authorize(Role.ADMIN), validate({ params: batchIdParamSchema }), restoreBatch);

export default router;
