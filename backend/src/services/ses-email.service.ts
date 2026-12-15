import {
    SendEmailCommand,
    type SendEmailCommandOutput,
} from '@aws-sdk/client-ses';

import { z } from 'zod';

import { env } from '../config/env.js';
import { sesClient } from '../integrations/aws/ses.client.js';

const emailAddressSchema = z.string().trim().email();

const subjectSchema = z
    .string()
    .trim()
    .min(1)
    .max(998)
    .refine((value) => !/[\r\n]/.test(value), {
        message: 'Email subject cannot contain line breaks.',
    });

const htmlContentSchema = z.string().min(1);
const textContentSchema = z.string().min(1).optional();

export type SendSesCommand = (
    command: SendEmailCommand,
) => Promise<SendEmailCommandOutput>;

interface SesEmailServiceOptions {
    senderEmail?: string;
    sendCommand?: SendSesCommand;
}

export class SesEmailService {
    private readonly senderEmail: string | undefined;
    private readonly sendCommand: SendSesCommand;

    constructor(options: SesEmailServiceOptions = {}) {
        this.senderEmail = options.senderEmail ?? env.SES_FROM_EMAIL;

        this.sendCommand =
            options.sendCommand ??
            ((command) => sesClient.send(command));
    }

    /**
     * Sends a transactional email using Amazon SES.
     *
     * The method intentionally keeps the existing Gmail service's
     * three-argument signature for easy provider switching.
     */
    async sendEmail(
        to: string,
        subject: string,
        htmlContent: string,
        textContent?: string,
    ): Promise<void> {
        // Validate and normalize recipient.
        const recipient = emailAddressSchema.parse(to);

        // Validate subject against empty values and header injection.
        const normalizedSubject = subjectSchema.parse(subject);

        // Validate HTML content.
        const html = htmlContentSchema.parse(htmlContent);

        // Validate optional plain-text alternative.
        const text =
            textContent === undefined
                ? undefined
                : textContentSchema.parse(textContent);

        // Validate configured sender.
        if (!this.senderEmail) {
            throw new Error(
                'SES_FROM_EMAIL is not configured.',
            );
        }

        const sender = emailAddressSchema.parse(this.senderEmail);

        const command = new SendEmailCommand({
            Source: `Weborium Labs <${sender}>`,

            Destination: {
                ToAddresses: [recipient],
            },

            Message: {
                Subject: {
                    Charset: 'UTF-8',
                    Data: normalizedSubject,
                },

                Body: {
                    Html: {
                        Charset: 'UTF-8',
                        Data: html,
                    },

                    ...(text !== undefined
                        ? {
                            Text: {
                                Charset: 'UTF-8',
                                Data: text,
                            },
                        }
                        : {}),
                },
            },
        });

        // Let AWS errors propagate to the calling service.
        // Do not silently fall back to Gmail.
        await this.sendCommand(command);
    }
}

export const sesEmailService = new SesEmailService();