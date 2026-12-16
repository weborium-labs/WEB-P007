import { S3Client } from '@aws-sdk/client-s3';

import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';

let client: S3Client | null = null;

export const getR2Client = (): S3Client => {
    if (
        !env.R2_ENDPOINT ||
        !env.R2_ACCESS_KEY_ID ||
        !env.R2_SECRET_ACCESS_KEY ||
        !env.R2_BUCKET_NAME
    ) {
        throw new ApiError(503, 'Document storage is not configured.');
    }

    if (!client) {
        client = new S3Client({
            region: 'auto',
            endpoint: env.R2_ENDPOINT,
            credentials: {
                accessKeyId: env.R2_ACCESS_KEY_ID,
                secretAccessKey: env.R2_SECRET_ACCESS_KEY,
            },
        });
    }

    return client;
};

export const getR2BucketName = (): string => {
    if (!env.R2_BUCKET_NAME) {
        throw new ApiError(503, 'Document storage is not configured.');
    }

    return env.R2_BUCKET_NAME;
};
