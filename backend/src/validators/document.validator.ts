import { z } from 'zod';

export const documentTypeSchema = z.enum([
    'aadhaar',
    'pan',
    'ssc',
    'hsc',
]);

export const uploadUrlSchema = {
    body: z
        .object({
            docType: documentTypeSchema,
            contentType: z.enum([
                'application/pdf',
                'image/jpeg',
                'image/png',
            ]),
        })
        .strict(),
};

export const completeUploadSchema = {
    body: z
        .object({
            docType: documentTypeSchema,
            uploadId: z.string().uuid(),
        })
        .strict(),
};

export const documentTypeParamSchema = z
    .object({
        docType: documentTypeSchema,
    })
    .strict();

export const userDocumentParamsSchema = z
    .object({
        userId: z.string().uuid(),
        docType: documentTypeSchema,
    })
    .strict();

export const userIdParamSchema = z
    .object({
        userId: z.string().uuid(),
    })
    .strict();

/** Params for GET /documents/requests/:batchId — one batch's queue. */
export const requestsParamsSchema = z
    .object({
        batchId: z.string().uuid(),
    })
    .strict();

/**
 * Queue pagination. Plain object (not strict) so unknown query params such
 * as cache-busters never fail the request.
 */
export const requestsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(5),
});

/** Longest rejection reason shown back to the intern. */
export const REJECTION_REASON_MAX_LENGTH = 500;

/** PATCH /documents/users/:userId/review — approve or reject documents. */
export const reviewSchema = {
    params: userIdParamSchema,
    body: z.strictObject({
        decision: z.enum(['APPROVED', 'REJECTED'], {
            error: 'decision must be APPROVED or REJECTED.',
        }),
        reason: z
            .string()
            .trim()
            .min(1, 'reason cannot be empty.')
            .max(
                REJECTION_REASON_MAX_LENGTH,
                `reason must be at most ${REJECTION_REASON_MAX_LENGTH} characters.`,
            )
            .optional(),
    }),
};

export type DocumentType = z.infer<typeof documentTypeSchema>;

export type ReviewInput = z.infer<typeof reviewSchema.body>;

export type CreateUploadUrlInput = z.infer<
    typeof uploadUrlSchema.body
>;

export type CompleteUploadInput = z.infer<
    typeof completeUploadSchema.body
>;
