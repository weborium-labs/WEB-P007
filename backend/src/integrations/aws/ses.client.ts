import { SESClient } from '@aws-sdk/client-ses';

import { env } from '../../config/env.js';

/**
 * Shared Amazon SES client.
 *
 * Credentials are resolved by the AWS SDK's default Node.js
 * credential provider chain. Never hard-code credentials here.
 */
export const sesClient = new SESClient({
    region: env.AWS_REGION,
});