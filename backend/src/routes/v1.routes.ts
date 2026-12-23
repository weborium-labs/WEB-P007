import { Router } from 'express';
import healthRoutes from './health.routes.js';
import authRoutes from './auth.routes.js';
import batchRoutes from './batch.routes.js';
import teamRoutes from './team.routes.js';
import userRoutes from './user.routes.js';
import adminRoutes from './admin.routes.js';
import internRoutes from './intern.routes.js';
import documentRoutes from './document.routes.js';
import notificationRoutes from './notification.routes.js';
import taskRoutes from './task.routes.js';


const router: Router = Router();

router.use('/health', healthRoutes);

router.use('/auth', authRoutes);

router.use('/batch', batchRoutes);

router.use('/intern', internRoutes);

router.use('/teams', teamRoutes);

router.use('/users', userRoutes);

router.use('/admin', adminRoutes);

router.use('/documents', documentRoutes);

router.use('/notifications', notificationRoutes);

router.use('/tasks', taskRoutes);

export default router;
