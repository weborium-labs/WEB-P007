import type { Request, RequestHandler } from 'express';

import { getAuth } from '../middlewares/authenticate.middleware.js';
import { getValidated } from '../middlewares/validate.middleware.js';
import * as batchService from '../services/batch.service.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import type {
  AssignBatchHrInput,
  BatchIdParams,
  CreateBatchInput,
  ListBatchesQuery,
  ListHrCandidatesQuery,
  UpdateBatchInput,
} from '../validators/batch.validator.js';
import { prisma } from '../lib/prisma.js';

const actorOf = (req: Request): batchService.Actor => ({
  ...getAuth(req),
  ipAddress: req.ip,
});

const batchIdOf = (req: Request): string => {
  const { batchId } = getValidated<BatchIdParams>(req, 'params');
  if (!batchId) {
    throw new ApiError(400, 'Batch ID is required.');
  }
  return batchId;
};

export const listBatches: RequestHandler = asyncHandler(async (req, res) => {
  const query = getValidated<ListBatchesQuery>(req, 'query');
  const data = await batchService.listBatches(actorOf(req), query);

  return res.status(200).json(new ApiResponse(200, data, 'Batches fetched successfully.'));
});

export const getBatch: RequestHandler = asyncHandler(async (req, res) => {
  const data = await batchService.getBatch(actorOf(req), batchIdOf(req));

  if (!data) {
    throw new ApiError(404, 'Batch not found.');
  }

  return res.status(200).json(new ApiResponse(200, data, 'Batch fetched successfully.'));
});

export const getBatchById: RequestHandler = asyncHandler(async (req, res) => {
  const batchId = req.params.batchId;

  if (!batchId) return res.status(400).json(new ApiError(400, 'Batch Id is required'));

  const result = await prisma.batch.findUnique({
    where: {
      id: String(batchId)
    }
  })
  return res.status(200).json(new ApiResponse(200, result))
})

export const createBatch: RequestHandler = asyncHandler(async (req, res) => {
  const input = getValidated<CreateBatchInput>(req, 'body');
  const data = await batchService.createBatch(actorOf(req), input);

  if (!data) {
    throw new ApiError(500, 'Failed to create batch.');
  }

  return res.status(201).json(new ApiResponse(201, data, 'Batch created successfully.'));
});

export const updateBatch: RequestHandler = asyncHandler(async (req, res) => {
  const input = getValidated<UpdateBatchInput>(req, 'body');
  const data = await batchService.updateBatch(actorOf(req), batchIdOf(req), input);

  if (!data) {
    throw new ApiError(404, 'Batch not found or could not be updated.');
  }

  return res.status(200).json(new ApiResponse(200, data, 'Batch updated successfully.'));
});

export const setBatchHr: RequestHandler = asyncHandler(async (req, res) => {
  const { hrIds } = getValidated<AssignBatchHrInput>(req, 'body');
  const data = await batchService.setBatchHr(actorOf(req), batchIdOf(req), hrIds);

  if (!data) {
    throw new ApiError(404, 'Batch not found or HR assignment failed.');
  }

  return res.status(200).json(new ApiResponse(200, data, 'Batch HR owners updated successfully.'));
});

export const listHrCandidates: RequestHandler = asyncHandler(async (req, res) => {
  const query = getValidated<ListHrCandidatesQuery>(req, 'query');
  const data = await batchService.listHrCandidates(query);

  return res.status(200).json(new ApiResponse(200, data, 'HR candidates fetched successfully.'));
});

export const listBatchInterns: RequestHandler = asyncHandler(async (req, res) => {
  const data = await batchService.listBatchInterns(batchIdOf(req));

  if (!data) {
    throw new ApiError(404, 'Batch not found.');
  }

  return res.status(200).json(new ApiResponse(200, data, 'Batch interns fetched successfully.'));
});

export const getBatchCode: RequestHandler = asyncHandler(async (req, res) => {
  const batchId = batchIdOf(req);

  const batch = await prisma.batch.findUnique({
    where: {
      id: batchId
    }
  })

  if (!batch) {
    throw new ApiError(404, "Batch not found")
  }

  if (batch.batchCode) {
    return res.status(200).json(new ApiResponse(200, batch.batchCode, 'batch code retrieved'))
  }

  const newBatchCode = `IISPPR-${batch.id.slice(0, 6).toUpperCase()}`;

  const updatedBatch = await prisma.batch.update({
    where: {
      id: batchId,
    }, data: {
      batchCode: newBatchCode
    }
  })

  return res.status(200).json(new ApiResponse(200, updatedBatch.batchCode, 'batch code generated'))
});

export const archiveBatch: RequestHandler = asyncHandler(async (req, res) => {
  const data = await batchService.archiveBatch(actorOf(req), batchIdOf(req));

  if (!data) {
    throw new ApiError(404, 'Batch not found or already archived.');
  }

  return res.status(200).json(new ApiResponse(200, data, 'Batch archived successfully.'));
});

export const restoreBatch: RequestHandler = asyncHandler(async (req, res) => {
  const data = await batchService.restoreBatch(actorOf(req), batchIdOf(req));

  if (!data) {
    throw new ApiError(404, 'Batch not found or already active.');
  }

  return res.status(200).json(new ApiResponse(200, data, 'Batch restored successfully.'));
});


export const joinInternToBatch: RequestHandler = asyncHandler(async (req, res) => {

  const userId = req.auth?.userId;

  // 1. Check whether user exists
  const userExists = await prisma.user.findUnique({ where: { id: userId } });
  if (!userExists) {
    return res.status(404).json(new ApiError(404, 'user not found', []));
  }

  // 2. Check whether batchCode is valid
  const batchCode = req.params.batchCode;

  if (!batchCode) {
    return res.status(400).json(new ApiError(400, 'batch code is required.', []));
  }

  const batchExists = await prisma.batch.findUnique({
    where: { batchCode: String(batchCode) }
  });

  if (!batchExists) {
    return res.status(404).json(new ApiError(404, 'Batch does not exist or ended.'));
  }

  // 3. Check batchCode expiry => keeping optional as of now.

  // 4. Check if batch is archived
  if (batchExists.isArchived) {
    return res.status(400).json(new ApiError(400, 'Batch is archived.'));
  }

  // 5. Update user to join batch
  const result = await prisma.user.updateMany({
    where: { id: userId, batchId: null },
    data: { batchId: batchExists.id },
  });

  // 6. Check whether the update was successful
  if (result.count === 0) {
    const currentUser = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, batchId: true }
    });

    if (!currentUser) {
      return res.status(404).json(new ApiError(404, 'User not found.'));
    }

    return res.status(409).json(
      new ApiError(409, 'User already belongs to a batch.')
    );
  }

  // 7. Retrieve updated user details
  const updatedUser = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      username: true,
      batchId: true
    }
  });

  // 8. Return success response
  return res.status(200).json(
    new ApiResponse(200, updatedUser, 'User joined batch successfully.')
  );
});

export const getInternAccess: RequestHandler = asyncHandler(async (req, res) => {
  const { userId } = getAuth(req);

  const data = await batchService.getInternAccess(userId);

  return res.status(200).json(
    new ApiResponse(
      200,
      data,
      'Intern access status fetched successfully.',
    ),
  );
});

export const getBatchIdFromUserId: RequestHandler = asyncHandler(async (req, res) => {
  const { userId } = getAuth(req);

  const batchId = prisma.user.findUnique({
    where: {
      id: userId
    }
  })


})