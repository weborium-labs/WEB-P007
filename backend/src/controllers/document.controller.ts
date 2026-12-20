import type { RequestHandler } from 'express';

import { getAuth } from '../middlewares/authenticate.middleware.js';
import { getValidated } from '../middlewares/validate.middleware.js';

import {
    completeDocumentUpload,
    createDocumentDownloadUrl,
    createDocumentUploadUrl,
    getMyDocumentOverview,
    getVerificationRequests,
    getUserDocumentOverview,
    reviewInternDocuments,
} from '../services/document.service.js';

import type {
    CompleteUploadInput,
    CreateUploadUrlInput,
    DocumentType,
    ReviewInput,
} from '../validators/document.validator.js';

import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { prisma } from '../lib/prisma.js';

export const createUploadUrl: RequestHandler = asyncHandler(
    async (req, res) => {
        const { userId } = getAuth(req);

        const input = getValidated<CreateUploadUrlInput>(
            req,
            'body',
        );

        const result = await createDocumentUploadUrl(
            userId,
            input.docType,
            input.contentType,
        );

        return res
            .status(200)
            .json(
                new ApiResponse(
                    200,
                    result,
                    'Upload URL generated successfully.',
                ),
            );
    },
);

export const completeUpload: RequestHandler = asyncHandler(
    async (req, res) => {
        const { userId } = getAuth(req);

        const input = getValidated<CompleteUploadInput>(
            req,
            'body',
        );

        const result = await completeDocumentUpload(
            userId,
            input.docType,
            input.uploadId,
        );

        return res
            .status(200)
            .json(
                new ApiResponse(
                    200,
                    result,
                    'Document uploaded successfully.',
                ),
            );
    },
);

export const getMyDocuments: RequestHandler = asyncHandler(
    async (req, res) => {
        const { userId } = getAuth(req);

        const documents = await getMyDocumentOverview(userId);

        return res
            .status(200)
            .json(
                new ApiResponse(
                    200,
                    documents,
                    'Documents retrieved successfully.',
                ),
            );
    },
);

export const getMyDocumentDownloadUrl: RequestHandler =
    asyncHandler(async (req, res) => {
        const { userId, ...actor } = getAuth(req);

        const { docType } = getValidated<{
            docType: DocumentType;
        }>(req, 'params');

        const result = await createDocumentDownloadUrl(
            userId,
            docType,
            { ...actor, userId },
        );

        return res
            .status(200)
            .json(
                new ApiResponse(
                    200,
                    result,
                    'Document download URL generated successfully.',
                ),
            );
    });

export const getUserDocuments: RequestHandler = asyncHandler(
    async (req, res) => {
        const actor = getAuth(req);

        const { userId } = getValidated<{
            userId: string;
        }>(req, 'params');

        const documents = await getUserDocumentOverview(
            userId,
            actor,
        );

        return res
            .status(200)
            .json(
                new ApiResponse(
                    200,
                    documents,
                    'Intern documents retrieved successfully.',
                ),
            );
    },
);

export const getUserDocumentDownloadUrl: RequestHandler =
    asyncHandler(async (req, res) => {
        const actor = getAuth(req);

        const { userId, docType } = getValidated<{
            userId: string;
            docType: DocumentType;
        }>(req, 'params');

        const result = await createDocumentDownloadUrl(
            userId,
            docType,
            actor,
        );

        return res
            .status(200)
            .json(
                new ApiResponse(
                    200,
                    result,
                    'Document download URL generated successfully.',
                ),
            );
    });

export const getDocumentReqCount: RequestHandler = asyncHandler(async (req, res) => {
    const userId = req.auth?.userId;
    const batchId = req.params.batchId;

    if (!userId || !batchId) {
        return res.status(400).json(new ApiError(400, 'userId or batchId missing.'));
    }

    const totalRequests = await prisma.document.count({
        where: {
            user: {
                batchId: String(batchId),
            },
            OR: [
                { aadharStatus: 'PENDING' },
                { pancardStatus: 'PENDING' },
                { sscStatus: 'PENDING' },
                { hscStatus: 'PENDING' },
            ],
        },
    });

    return res.status(200).json(
        new ApiResponse(200, { totalRequests }, 'Document request count fetched successfully.')
    );
});

export const getBatchVerificationRequests: RequestHandler =
    asyncHandler(async (req, res) => {
        const actor = getAuth(req);

        const { batchId } = getValidated<{
            batchId: string;
        }>(req, 'params');

        const { page, limit } = getValidated<{
            page: number;
            limit: number;
        }>(req, 'query');

        const result = await getVerificationRequests(
            batchId,
            actor,
            page,
            limit,
        );

        return res
            .status(200)
            .json(
                new ApiResponse(
                    200,
                    result,
                    'Verification requests fetched successfully.',
                ),
            );
    });

export const reviewUserDocuments: RequestHandler = asyncHandler(
    async (req, res) => {
        const actor = getAuth(req);

        const { userId } = getValidated<{
            userId: string;
        }>(req, 'params');

        const { decision, reason } =
            getValidated<ReviewInput>(req, 'body');

        const overview = await reviewInternDocuments(
            userId,
            decision,
            reason,
            actor,
        );

        return res
            .status(200)
            .json(
                new ApiResponse(
                    200,
                    overview,
                    decision === 'APPROVED'
                        ? 'Documents approved successfully.'
                        : 'Documents rejected successfully.',
                ),
            );
    },
);