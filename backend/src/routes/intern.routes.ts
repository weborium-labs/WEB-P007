import { Router } from "express";
import { joinInternToBatch } from "../controllers/batch.controller.js";
import { authorize } from "../middlewares/authorize.middleware.js";
import { Role } from "../generated/prisma/enums.js";
import { authenticate } from "../middlewares/authenticate.middleware.js";

const router: Router = Router();

router.post('/join-batch/:batchCode', authenticate, authorize(Role.INTERN), joinInternToBatch);

export default router;