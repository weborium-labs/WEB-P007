import { Router } from 'express';
import healthRoutes from './health.routes.js';
import authRoutes from './auth.routes.js';
import batchRoutes from './batch.routes.js';
import teamRoutes from './team.routes.js';
import userRoutes from './user.routes.js';
import adminRoutes from './admin.routes.js';
import { ApiResponse } from '../utils/ApiResponse.js';

const router: Router = Router();

router.get('/api/v1', (_req, res) => {
  return res
    .status(200)
    .json(
      new ApiResponse(
        200,
        { version: '1.0.0', docs: '/api/v1/docs', status: 'active' },
        'Welcome to WEB-P007 IMS API v1',
      ),
    );
});
router.use('/health', healthRoutes);
router.use('/auth', authRoutes);
router.use('/batch', batchRoutes);
router.use('/teams', teamRoutes);
router.use('/users', userRoutes);
router.use('/admin', adminRoutes);

export default router;
