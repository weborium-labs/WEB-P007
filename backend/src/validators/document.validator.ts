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

export type DocumentType = z.infer<typeof documentTypeSchema>;

export type CreateUploadUrlInput = z.infer<
    typeof uploadUrlSchema.body
>;

export type CompleteUploadInput = z.infer<
    typeof completeUploadSchema.body
>;
