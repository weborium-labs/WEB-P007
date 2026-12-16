
import type { RequestHandler } from 'express';

import { Role } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { getAuth } from './authenticate.middleware.js';
import { ApiError } from '../utils/ApiError.js';

export const requireActiveBatch: RequestHandler = async (req, _res, next) => {
    const { userId, role } = getAuth(req);

    if (role !== Role.INTERN) {
        throw new ApiError(403, 'This resource is only available to interns.');
    }

    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
            batch: {
                select: {
                    startDate: true,
                    endDate: true,
                    isArchived: true,
                },
            },
        },
    });

    if (!user) {
        throw new ApiError(401, 'Invalid session.');
    }

    if (!user.batch) {
        throw new ApiError(403, 'You are not assigned to a batch yet.');
    }

    if (user.batch.isArchived) {
        throw new ApiError(403, 'Your batch is archived.');
    }

    const now = new Date();

    if (now < user.batch.startDate) {
        throw new ApiError(403, 'Your batch has not started yet.');
    }

    if (now > user.batch.endDate) {
        throw new ApiError(403, 'Your batch has already ended.');
    }

    return next();
};
