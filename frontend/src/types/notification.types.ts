import { z } from 'zod';

/**
 * Contracts for `POST /notifications/bulk`, mirroring the backend validator
 * (`backend/src/validators/notification.validator.ts`) field-for-field, so:
 *
 *  - an invalid payload is caught here before any request leaves the app
 *    (the messages are exactly what the server would have sent), and
 *  - a malformed response envelope fails at the service boundary instead of
 *    inside a component.
 *
 * The audience union carries all three recipient scopes the HR flow offers:
 * an entire batch, one team inside it, or a single user — where "in scope"
 * means the user sits in a batch assigned to the HR (their team is irrelevant).
 */

const uuid = (label: string) => z.uuid({ error: `${label} must be a valid UUID.` });

/** Control characters are rejected in links — same check as the server. */
const hasControlChars = (value: string): boolean =>
  [...value].some((char) => char.codePointAt(0)! < 0x20);

export const notificationTitleSchema = z
  .string({ error: 'Title is required.' })
  .trim()
  .min(1, 'Title is required.')
  .max(120, 'Title cannot exceed 120 characters.');

export const notificationMessageSchema = z
  .string({ error: 'Message is required.' })
  .trim()
  .min(1, 'Message is required.')
  .max(5000, 'Message cannot exceed 5000 characters.');

/** Internal path (`/notifications`) or an HTTPS URL — same rule as the server. */
export const notificationLinkSchema = z
  .string()
  .trim()
  .min(1, 'Link cannot be empty.')
  .max(2048, 'Link cannot exceed 2048 characters.')
  .refine(
    (value) => {
      if (
        value.startsWith('/') &&
        !value.startsWith('//') &&
        !value.includes('\\') &&
        !hasControlChars(value)
      ) {
        return true;
      }

      try {
        const url = new URL(value);
        return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
      } catch {
        return false;
      }
    },
    { error: 'Link must be an internal path or a valid HTTPS URL.' },
  )
  .optional();

export const bulkNotificationAudienceSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('BATCH'), batchId: uuid('Batch ID') }),
  z.strictObject({ type: z.literal('TEAM'), teamId: uuid('Team ID') }),
  z.strictObject({ type: z.literal('USER'), userId: uuid('User ID') }),
]);

export type NotificationAudience = z.infer<typeof bulkNotificationAudienceSchema>;
export type NotificationAudienceType = NotificationAudience['type'];

export const sendBulkNotificationSchema = z.strictObject({
  audience: bulkNotificationAudienceSchema,
  title: notificationTitleSchema,
  message: notificationMessageSchema,
  link: notificationLinkSchema,
});

export type SendBulkNotificationPayload = z.infer<typeof sendBulkNotificationSchema>;

/** `POST /notifications/bulk` response — a summary, never the records. */
export const bulkNotificationResultSchema = z.object({
  audienceType: z.enum(['BATCH', 'TEAM', 'USER']),
  recipientCount: z.number(),
  createdCount: z.number(),
});

export type BulkNotificationResult = z.infer<typeof bulkNotificationResultSchema>;

/* ------------------------------------------------------------------ */
/* Form validation (derived from the schemas above)                     */
/* ------------------------------------------------------------------ */

export interface NotificationFormValues {
  title: string;
  message: string;
  /** Empty string means "no link" — the field is optional on the server. */
  link: string;
}

export type NotificationFormField = keyof NotificationFormValues;
export type NotificationFormErrors = Partial<Record<NotificationFormField, string>>;

const formFieldsSchema = z.strictObject({
  title: notificationTitleSchema,
  message: notificationMessageSchema,
  link: notificationLinkSchema,
});

/**
 * Validates the compose form and returns per-field messages keyed by field.
 * Wording is taken straight from the mirrored backend schema, so what the
 * user sees matches what the server would reject with.
 */
export function validateNotificationForm(values: NotificationFormValues): NotificationFormErrors {
  const errors: NotificationFormErrors = {};

  const result = formFieldsSchema.safeParse({
    title: values.title,
    message: values.message,
    // A truly empty input means "leave the link off"; whitespace still goes
    // through the schema so it fails exactly like the server would.
    link: values.link === '' ? undefined : values.link,
  });

  if (result.success) {
    return errors;
  }

  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if ((field === 'title' || field === 'message' || field === 'link') && !errors[field]) {
      errors[field] = issue.message;
    }
  }

  return errors;
}
