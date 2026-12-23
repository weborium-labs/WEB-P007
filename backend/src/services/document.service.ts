
import {
    CopyObjectCommand,
    DeleteObjectCommand,
    GetObjectCommand,
    HeadObjectCommand,
    PutObjectCommand,
} from '@aws-sdk/client-s3';

import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';

import {
    Prisma,
    Role,
    VerificationStatus,
} from '../generated/prisma/client.js';

import { prisma } from '../lib/prisma.js';
import { hrBatchScope } from './batch.service.js';
import { ApiError } from '../utils/ApiError.js';
import {
    getR2BucketName,
    getR2Client,
} from '../integrations/cloudflare/r2.client.js';

import type { DocumentType } from '../validators/document.validator.js';
import type { AuthContext } from '../types/express.js';

    const UPLOAD_URL_EXPIRY = 300;
const DOWNLOAD_URL_EXPIRY = 60;
const MAX_FILE_SIZE = 5 * 1024 * 1024;

const DOCUMENT_CONFIG = {
    aadhaar: {
        key: 'aadharUrl',
        status: 'aadharStatus',
        filename: 'aadhaar',
        label: 'Aadhar Card',
    },
    pan: {
        key: 'pancardUrl',
        status: 'pancardStatus',
        filename: 'pan-card',
        label: 'Pan Card',
    },
    ssc: {
        key: 'sscMarksheetUrl',
        status: 'sscStatus',
        filename: 'ssc-marksheet',
        label: 'SSC Marksheet',
    },
    hsc: {
        key: 'hscMarksheetUrl',
        status: 'hscStatus',
        filename: 'hsc-marksheet',
        label: 'HSC Marksheet',
    },
} as const;

const DOCUMENT_TYPES = Object.keys(
    DOCUMENT_CONFIG,
) as DocumentType[];

const FILE_TYPES = {
    'application/pdf': 'pdf',
    'image/jpeg': 'jpg',
    'image/png': 'png',
} as const;

type AllowedContentType = keyof typeof FILE_TYPES;

const isAllowedContentType = (
    value: string | undefined,
): value is AllowedContentType =>
    value !== undefined && value in FILE_TYPES;

const matchesFileSignature = (
    contentType: AllowedContentType,
    buffer: Buffer,
): boolean => {
    if (contentType === 'application/pdf') {
        return buffer.subarray(0, 5).toString() === '%PDF-';
    }

    if (contentType === 'image/jpeg') {
        return (
            buffer[0] === 0xff &&
            buffer[1] === 0xd8 &&
            buffer[2] === 0xff
        );
    }

    if (contentType === 'image/png') {
        return buffer
            .subarray(0, 8)
            .equals(
                Buffer.from([
                    137, 80, 78, 71, 13, 10, 26, 10,
                ]),
            );
    }

    return false;
};

const getTemporaryKey = (
    userId: string,
    docType: DocumentType,
    uploadId: string,
) => `temporary/${userId}/${docType}/${uploadId}`;

const getPermanentKey = (
    userId: string,
    docType: DocumentType,
    uploadId: string,
    extension: string,
) => `documents/${userId}/${docType}/${uploadId}.${extension}`;

/* -------------------------------------------------- */
/* Generate upload URL                                 */
/* -------------------------------------------------- */

export const createDocumentUploadUrl = async (
    userId: string,
    docType: DocumentType,
    contentType: AllowedContentType,
) => {
    const client = getR2Client();
    const bucket = getR2BucketName();

    const uploadId = randomUUID();

    const key = getTemporaryKey(
        userId,
        docType,
        uploadId,
    );

    const command = new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: contentType,
    });

    const uploadUrl = await getSignedUrl(
        client,
        command,
        {
            expiresIn: UPLOAD_URL_EXPIRY,
        },
    );

    return {
        uploadId,
        uploadUrl,
        method: 'PUT',
        expiresIn: UPLOAD_URL_EXPIRY,
        headers: {
            'Content-Type': contentType,
        },
    };
};

/* -------------------------------------------------- */
/* Complete upload                                     */
/* -------------------------------------------------- */

export const completeDocumentUpload = async (
    userId: string,
    docType: DocumentType,
    uploadId: string,
) => {
    const client = getR2Client();
    const bucket = getR2BucketName();

    const config = DOCUMENT_CONFIG[docType];

    const temporaryKey = getTemporaryKey(
        userId,
        docType,
        uploadId,
    );

    let newPermanentKey: string | null = null;
    let databaseCommitted = false;

    try {
        const result = await prisma.$transaction(
            async (tx) => {
                // Serialize completion requests for the same document.
                const lockName = `${userId}:${docType}`;

                const [lock] = await tx.$queryRaw<
                    { acquired: boolean }[]
                >`
                    SELECT pg_try_advisory_xact_lock(
                        hashtextextended(${lockName}, 0)
                    ) AS acquired
                `;

                if (!lock?.acquired) {
                    throw new ApiError(
                        409,
                        'Document upload is already being processed. Please try again.',
                    );
                }

                // Verify that the temporary object exists.
                const head = await client.send(
                    new HeadObjectCommand({
                        Bucket: bucket,
                        Key: temporaryKey,
                    }),
                );

                // Validate file size.
                if (
                    !head.ContentLength ||
                    head.ContentLength <= 0 ||
                    head.ContentLength > MAX_FILE_SIZE
                ) {
                    throw new ApiError(
                        400,
                        'Invalid document size. Maximum allowed size is 5 MB.',
                    );
                }

                // Validate MIME type.
                if (!isAllowedContentType(head.ContentType)) {
                    throw new ApiError(
                        400,
                        'Unsupported document format.',
                    );
                }

                // Retrieve the uploaded file for signature validation.
                const object = await client.send(
                    new GetObjectCommand({
                        Bucket: bucket,
                        Key: temporaryKey,
                    }),
                );

                if (!object.Body) {
                    throw new ApiError(
                        400,
                        'Uploaded document is empty.',
                    );
                }

                const fileBuffer = Buffer.from(
                    await object.Body.transformToByteArray(),
                );

                if (
                    !matchesFileSignature(
                        head.ContentType,
                        fileBuffer,
                    )
                ) {
                    throw new ApiError(
                        400,
                        'Document content does not match its file format.',
                    );
                }

                const extension = FILE_TYPES[head.ContentType];

                // Generate the permanent document key.
                const permanentKey = getPermanentKey(
                    userId,
                    docType,
                    uploadId,
                    extension,
                );

                newPermanentKey = permanentKey;

                // Encode the source key for the R2 CopyObject request.
                const copySource = [
                    bucket,
                    ...temporaryKey.split('/'),
                ]
                    .map((part, index) =>
                        index === 0
                            ? part
                            : encodeURIComponent(part),
                    )
                    .join('/');

                // Copy the verified file into permanent storage.
                await client.send(
                    new CopyObjectCommand({
                        Bucket: bucket,
                        Key: permanentKey,
                        CopySource: copySource,
                        MetadataDirective: 'REPLACE',
                        ContentType: head.ContentType,
                        ContentDisposition:
                            `attachment; filename="${config.filename}.${extension}"`,
                        CacheControl: 'private, no-store, max-age=0',
                    }),
                );

                // Get the previous document key, if one exists.
                const previousDocument = await tx.document.findUnique({
                    where: { userId },
                });

                const previousKey =
                    previousDocument?.[config.key] ?? null;

                // Prepare existing Document model data.
                const createData = {
                    userId,
                    [config.key]: permanentKey,
                    [config.status]: VerificationStatus.PENDING,
                } as Prisma.DocumentUncheckedCreateInput;

                const updateData = {
                    [config.key]: permanentKey,
                    [config.status]: VerificationStatus.PENDING,
                } as Prisma.DocumentUncheckedUpdateInput;

                // Save the permanent object key in PostgreSQL.
                await tx.document.upsert({
                    where: { userId },
                    create: createData,
                    update: updateData,
                });

                return {
                    permanentKey,
                    previousKey,
                };
            },
            {
                maxWait: 5000,
                timeout: 30000,
            },
        );

        // The database transaction has successfully committed.
        databaseCommitted = true;

        // Only now remove the temporary object.
        // If deletion fails, the lifecycle rule handles cleanup.
        try {
            await client.send(
                new DeleteObjectCommand({
                    Bucket: bucket,
                    Key: temporaryKey,
                }),
            );
        } catch (error) {
            console.error(
                'Failed to delete temporary document. Lifecycle cleanup will handle it:',
                error,
            );
        }

        // Delete the previously replaced document only after
        // the new document has been committed successfully.
        if (
            result.previousKey &&
            result.previousKey !== result.permanentKey
        ) {
            try {
                await client.send(
                    new DeleteObjectCommand({
                        Bucket: bucket,
                        Key: result.previousKey,
                    }),
                );
            } catch (error) {
                console.error(
                    'Failed to delete replaced document from R2:',
                    error,
                );
            }
        }

        return {
            docType,
            status: VerificationStatus.PENDING,
            uploaded: true,
        };
    } catch (error) {
        // Only clean up the new permanent object if
        // the database transaction did not successfully commit.
        if (newPermanentKey && !databaseCommitted) {
            try {
                await client.send(
                    new DeleteObjectCommand({
                        Bucket: bucket,
                        Key: newPermanentKey,
                    }),
                );
            } catch (cleanupError) {
                console.error(
                    'Failed to clean up incomplete document upload:',
                    cleanupError,
                );
            }
        }

        if (error instanceof ApiError) {
            throw error;
        }

        console.error(
            'Document upload completion failed:',
            error,
        );

        throw new ApiError(
            500,
            'Unable to complete document upload.',
        );
    }
};

/* -------------------------------------------------- */
/* Document overview                                   */
/* -------------------------------------------------- */

const buildDocumentOverview = async (userId: string) => {
    const document = await prisma.document.findUnique({
        where: { userId },
    });

    return {
        aadhaar: {
            uploaded: Boolean(document?.aadharUrl),
            status:
                document?.aadharStatus ??
                VerificationStatus.NOT_SUBMITTED,
        },
        pan: {
            uploaded: Boolean(document?.pancardUrl),
            status:
                document?.pancardStatus ??
                VerificationStatus.NOT_SUBMITTED,
        },
        ssc: {
            uploaded: Boolean(document?.sscMarksheetUrl),
            status:
                document?.sscStatus ??
                VerificationStatus.NOT_SUBMITTED,
        },
        hsc: {
            uploaded: Boolean(document?.hscMarksheetUrl),
            status:
                document?.hscStatus ??
                VerificationStatus.NOT_SUBMITTED,
        },
    };
};

export const getMyDocumentOverview = buildDocumentOverview;

/* -------------------------------------------------- */
/* HR / Admin authorization                            */
/* -------------------------------------------------- */

const getAuthorizedInternDocuments = async (
    userId: string,
    actor: AuthContext,
) => {
    if (
        actor.role !== Role.HR &&
        actor.role !== Role.ADMIN
    ) {
        throw new ApiError(
            403,
            'Document access denied.',
        );
    }

    const where: Prisma.UserWhereInput = {
        id: userId,
        role: Role.INTERN,
    };

    // HR can only access interns belonging to batches they
    // manage (owner or assigned member).
    if (actor.role === Role.HR) {
        where.batch = {
            is: hrBatchScope(actor),
        };
    }

    const user = await prisma.user.findFirst({
        where,
        select: {
            id: true,
        },
    });

    if (!user) {
        throw new ApiError(
            404,
            'Intern not found or document access denied.',
        );
    }

    return user;
};

export const getUserDocumentOverview = async (
    userId: string,
    actor: AuthContext,
) => {
    await getAuthorizedInternDocuments(userId, actor);

    return buildDocumentOverview(userId);
};

/* -------------------------------------------------- */
/* Generate authorized download URL                    */
/* -------------------------------------------------- */

export const createDocumentDownloadUrl = async (
    userId: string,
    docType: DocumentType,
    actor: AuthContext,
) => {
    const client = getR2Client();
    const bucket = getR2BucketName();

    // Interns can only access their own documents.
    if (actor.role === Role.INTERN) {
        if (actor.userId !== userId) {
            throw new ApiError(
                403,
                'Document access denied.',
            );
        }
    } else {
        await getAuthorizedInternDocuments(
            userId,
            actor,
        );
    }

    const config = DOCUMENT_CONFIG[docType];

    const document = await prisma.document.findUnique({
        where: { userId },
    });

    const key = document?.[config.key];

    if (!key) {
        throw new ApiError(
            404,
            'Document has not been uploaded.',
        );
    }

    const extension = key.split('.').pop() ?? 'pdf';

    const command = new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        ResponseContentDisposition:
            `attachment; filename="${config.filename}.${extension}"`,
        ResponseCacheControl: 'private, no-store, max-age=0',
    });

    const downloadUrl = await getSignedUrl(
        client,
        command,
        {
            expiresIn: DOWNLOAD_URL_EXPIRY,
        },
    );

    return {
        downloadUrl,
        expiresIn: DOWNLOAD_URL_EXPIRY,
    };
};

/* -------------------------------------------------- */
/* HR verification queue + review                      */
/* -------------------------------------------------- */

/** `pdf` vs `image` preview hint derived from the stored object key. */
const documentFileType = (
    key: string | null,
): 'pdf' | 'image' | null => {
    if (!key) return null;
    return key.toLowerCase().endsWith('.pdf')
        ? 'pdf'
        : 'image';
};

/** One document as shown in the HR verification queue. */
export type VerificationDocument = {
    id: string;
    docType: DocumentType;
    label: string;
    url: string | null;
    status: VerificationStatus;
    uploaded: boolean;
    verified: boolean;
    fileType: 'pdf' | 'image' | null;
};

/** One intern with at least one pending document. */
export type VerificationRequest = {
    id: string;
    name: string;
    email: string;
    documents: VerificationDocument[];
};

/**
 * Verification queue for one batch: interns with ≥1 PENDING document.
 * HR may only read batches they manage; ADMIN may read any batch.
 * `fileType` is computed here so the client can preview images only and
 * render PDFs as a static card.
 */
export const getVerificationRequests = async (
    batchId: string,
    actor: AuthContext,
    page: number,
    limit: number,
) => {
    const batch = await prisma.batch.findFirst({
        where: {
            id: batchId,
            ...(actor.role === Role.HR ? hrBatchScope(actor) : {}),
        },
        select: { id: true },
    });

    if (!batch) {
        throw new ApiError(
            404,
            'Batch not found or you do not have access to it.',
        );
    }

    const where: Prisma.UserWhereInput = {
        batchId,
        role: Role.INTERN,
        documents: {
            is: {
                OR: [
                    { aadharStatus: VerificationStatus.PENDING },
                    { pancardStatus: VerificationStatus.PENDING },
                    { sscStatus: VerificationStatus.PENDING },
                    { hscStatus: VerificationStatus.PENDING },
                ],
            },
        },
    };

    const [total, interns] = await Promise.all([
        prisma.user.count({ where }),
        prisma.user.findMany({
            where,
            select: {
                id: true,
                username: true,
                email: true,
                documents: true,
            },
            orderBy: { createdAt: 'asc' },
            skip: (page - 1) * limit,
            take: limit,
        }),
    ]);

    return {
        total,
        page,
        limit,
        data: interns.map((intern) => {
            const document = intern.documents;

            return {
                id: intern.id,
                name: intern.username,
                email: intern.email,
                documents: document
                    ? DOCUMENT_TYPES.map(
                          (docType): VerificationDocument => {
                              const config =
                                  DOCUMENT_CONFIG[docType];
                              const url = document[config.key];
                              const status =
                                  document[config.status];

                              return {
                                  id: document.id,
                                  docType,
                                  label: config.label,
                                  url,
                                  status,
                                  uploaded: Boolean(url),
                                  verified:
                                      status ===
                                      VerificationStatus.APPROVED,
                                  fileType:
                                      documentFileType(url),
                              };
                          },
                      )
                    : [],
            };
        }),
    };
};

/** The two decisions an HR reviewer can apply. */
export type DocumentDecision = 'APPROVED' | 'REJECTED';

/**
 * Applies APPROVED/REJECTED to every *uploaded* document of one intern,
 * stamps the reviewer and stores (reject) or clears (approve) the reason.
 * Re-deciding is idempotent — the same fields are rewritten.
 */
export const reviewInternDocuments = async (
    userId: string,
    decision: DocumentDecision,
    reason: string | undefined,
    actor: AuthContext,
) => {
    // Reuses the HR-batch / ADMIN 403 + 404 contract.
    await getAuthorizedInternDocuments(userId, actor);

    const document = await prisma.document.findUnique({
        where: { userId },
    });

    if (!document) {
        throw new ApiError(
            404,
            'No documents found for this intern.',
        );
    }

    const hasUploads = Boolean(
        document.aadharUrl ||
            document.pancardUrl ||
            document.sscMarksheetUrl ||
            document.hscMarksheetUrl,
    );

    if (!hasUploads) {
        throw new ApiError(
            400,
            'This intern has not uploaded any documents yet.',
        );
    }

    const status =
        decision === 'APPROVED'
            ? VerificationStatus.APPROVED
            : VerificationStatus.REJECTED;

    const data: Prisma.DocumentUpdateInput = {
        rejectionReason:
            decision === 'APPROVED'
                ? null
                : reason?.trim() || null,
        reviewedBy: actor.userId,
        reviewedAt: new Date(),
    };

    // Only touch the documents the intern actually uploaded.
    if (document.aadharUrl) data.aadharStatus = status;
    if (document.pancardUrl) data.pancardStatus = status;
    if (document.sscMarksheetUrl) data.sscStatus = status;
    if (document.hscMarksheetUrl) data.hscStatus = status;

    await prisma.document.update({
        where: { userId },
        data,
    });

    return buildDocumentOverview(userId);
};
