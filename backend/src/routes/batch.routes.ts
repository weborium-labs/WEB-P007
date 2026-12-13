import { Router, type Router as ExpressRouter } from 'express';

import {
  archiveBatch,
  createBatch,
  getBatch,
  getBatchCode,
  listBatches,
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
  listBatchesQuerySchema,
  updateBatchSchema,
} from '../validators/batch.validator.js';

const router: ExpressRouter = Router();

// router.use(authenticate);

router.get('/', validate({ query: listBatchesQuerySchema }), listBatches);
router.get('/:batchId', validate({ params: batchIdParamSchema }), getBatch);

router.post('/', authorize(Role.ADMIN, Role.HR), validate({ body: createBatchSchema }), createBatch);

router.patch(
  '/:batchId',
  authorize(Role.ADMIN, Role.HR),
  validate({ params: batchIdParamSchema, body: updateBatchSchema }),
  updateBatch,
);

router.put(
  '/:batchId/hr',
  authorize(Role.ADMIN),
  validate({ params: batchIdParamSchema, body: assignBatchHrSchema }),
  setBatchHr,
);

router.get('/get-code/:batchId', validate({ params: batchIdParamSchema }), getBatchCode);

router.delete('/:batchId', authorize(Role.ADMIN), validate({ params: batchIdParamSchema }), archiveBatch);
router.post('/:batchId/restore', authorize(Role.ADMIN), validate({ params: batchIdParamSchema }), restoreBatch);

export default router;
