import 'dotenv/config';
import { z } from 'zod';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

    PORT: z.coerce.number().int().positive().default(5000),

    DATABASE_URL: z.string().min(1),

    CORS_ORIGIN: z.string().default('http://localhost:5173,http://localhost:5174'),

    // Google OAuth - Passport
    GOOGLE_CLIENT_ID: z.string().min(1),
    GOOGLE_CLIENT_SECRET: z.string().min(1),
    GOOGLE_CALLBACK_URL: z.string().url(),

    // Gmail API - Existing email provider
    GOOGLE_REFRESH_TOKEN: z.string().trim().min(1),
    GOOGLE_EMAIL: z.string().trim().email(),

    // AWS SES - Secondary email provider
    AWS_REGION: z.string().trim().min(1).default('ap-south-1'),
    AWS_ACCESS_KEY_ID: z.string().trim().min(1).optional(),
    AWS_SECRET_ACCESS_KEY: z.string().trim().min(1).optional(),
    SES_FROM_EMAIL: z.string().trim().email().optional(),
    SES_TOPIC_ARN: z.string().trim().min(1).optional(),

    // Cloudflare R2
    R2_ENDPOINT: z.string().url().optional(),
    R2_ACCESS_KEY_ID: z.string().trim().min(1).optional(),
    R2_SECRET_ACCESS_KEY: z.string().trim().min(1).optional(),
    R2_BUCKET_NAME: z.string().trim().min(1).optional(),

    // Frontend
    FRONTEND_URL: z.string().url(),
    ADMIN_URL: z.string().url(),

    // JWT
    ACCESS_TOKEN_SECRET: z.string().min(32),
    REFRESH_TOKEN_SECRET: z.string().min(32),

    ACCESS_TOKEN_EXPIRES_IN: z.string().default('15m'),
    REFRESH_TOKEN_EXPIRES_IN: z.string().default('7d'),

    // AES-256-GCM key for encrypting persisted access tokens.
    // Must be 32 random bytes, base64-encoded (openssl rand -base64 32).
    ACCESS_TOKEN_ENCRYPTION_KEY: z.string().min(1),
    PAYLOAD_ENCRYPTION_KEY: z
      .string()
      .length(64, 'PAYLOAD_ENCRYPTION_KEY must be a 64-char hex string (32 bytes).')
      .optional(),
    ENABLE_PAYLOAD_ENCRYPTION: z
      .enum(['true', 'false'])
      .optional()
      .default('false'),
  })
  .superRefine((values, ctx) => {

    // The encryption key must decode to exactly 32 bytes or AES-256 cannot
    // start. Fail at startup, never at first login.
    const encryptionKeyBytes = Buffer.from(values.ACCESS_TOKEN_ENCRYPTION_KEY, 'base64');

    if (encryptionKeyBytes.length !== 32) {
      ctx.addIssue({
        code: 'custom',
        path: ['ACCESS_TOKEN_ENCRYPTION_KEY'],
        message:
          'ACCESS_TOKEN_ENCRYPTION_KEY must be 32 random bytes, base64-encoded (generate with: openssl rand -base64 32).',
      });
    }

    const r2Values = [
      values.R2_ENDPOINT,
      values.R2_ACCESS_KEY_ID,
      values.R2_SECRET_ACCESS_KEY,
      values.R2_BUCKET_NAME,
    ];

    const configuredR2Values = r2Values.filter(Boolean).length;

    if (configuredR2Values !== 0 && configuredR2Values !== 4) {
      ctx.addIssue({
        code: 'custom',
        path: ['R2_ENDPOINT'],
        message: 'All four R2 environment variables must be configured together.',
      });
    }

    const hasAccessKey = Boolean(values.AWS_ACCESS_KEY_ID);
    const hasSecretKey = Boolean(values.AWS_SECRET_ACCESS_KEY);

    if (hasAccessKey !== hasSecretKey) {
      ctx.addIssue({
        code: 'custom',
        path: ['AWS_SECRET_ACCESS_KEY'],
        message:
          'AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY must be configured together.',
      });
    }
  });

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error(
    'Invalid environment configuration:',
    parsedEnv.error.flatten().fieldErrors,
  );

  process.exit(1);
}

export const env = parsedEnv.data;

export const allowedOrigins = env.CORS_ORIGIN.split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);