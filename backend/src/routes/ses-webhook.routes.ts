
import { Router, type Request, type Response } from 'express';
import MessageValidator from 'sns-validator';

import { env } from '../config/env.js';

const router: Router = Router();
const validator = new MessageValidator();

type SNSMessage = {
    Type?: string;
    TopicArn?: string;
    Message?: string;
    SubscribeURL?: string;
};

type SESDeliveryDetails = {
    recipients: string[];
    timestamp?: string;
    processingTimeMillis?: number;
    smtpResponse?: string;
};

type JSONObject = Record<string, unknown>;

const isObject = (value: unknown): value is JSONObject => {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
};

const maskEmail = (email: string): string => {
    const [local, domain] = email.split('@');

    if (!local || !domain) return '[invalid-email]';

    return `${local.charAt(0)}***@${domain}`;
};

/**
 * Validates the SNS subscription confirmation URL.
 * Prevents arbitrary URL fetching and redirects.
 */
const confirmSubscription = async (message: SNSMessage): Promise<void> => {
    if (!message.SubscribeURL || !env.SES_TOPIC_ARN) {
        throw new Error('Missing SNS subscription details.');
    }

    const url = new URL(message.SubscribeURL);
    const expectedHost = `sns.${env.AWS_REGION}.amazonaws.com`;

    if (
        url.protocol !== 'https:' ||
        url.hostname !== expectedHost ||
        url.pathname !== '/' ||
        url.searchParams.get('Action') !== 'ConfirmSubscription' ||
        url.searchParams.get('TopicArn') !== env.SES_TOPIC_ARN ||
        !url.searchParams.has('Token')
    ) {
        throw new Error('Invalid SNS subscription confirmation URL.');
    }

    const response = await fetch(url, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
        throw new Error('SNS subscription confirmation failed.');
    }

    console.info('[SES Webhook] SNS subscription confirmed.');
};

/**
 * Processes SES bounce and complaint notifications.
 */

type SESRecipient = {
    emailAddress: string;
};

type SESBounceDetails = {
    bounceType?: string;
    bouncedRecipients: SESRecipient[];
};

type SESComplaintDetails = {
    complaintFeedbackType?: string;
    complainedRecipients: SESRecipient[];
};

type SESNotificationEvent = {
    notificationType?: string;
    eventType?: string;
    bounce?: SESBounceDetails;
    complaint?: SESComplaintDetails;
    delivery?: SESDeliveryDetails;
};

const isSESRecipient = (value: unknown): value is SESRecipient => {
    return (
        isObject(value) &&
        typeof value.emailAddress === 'string' &&
        value.emailAddress.includes('@')
    );
};

/**
 * Processes SES bounce and complaint notifications.
 */
const processSESNotification = (message: SNSMessage): void => {
    if (!message.Message) {
        throw new Error('Missing SES notification message.');
    }

    let event: SESNotificationEvent;

    try {
        event = JSON.parse(message.Message) as SESNotificationEvent;
    } catch {
        throw new Error('Invalid SES notification JSON.');
    }

    const type = event.notificationType ?? event.eventType;

    if (type === 'Delivery') {
        const delivery = event.delivery;

        if (!delivery || !Array.isArray(delivery.recipients)) {
            throw new Error('Invalid SES delivery event.');
        }

        console.info('[SES Webhook] Delivery received:', {
            recipients: delivery.recipients.map(maskEmail),
            timestamp: delivery.timestamp,
            processingTimeMillis: delivery.processingTimeMillis,
            smtpResponse: delivery.smtpResponse,
        });

        return;
    }

    if (type === 'Bounce') {
        const bounce = event.bounce;

        if (!bounce || !Array.isArray(bounce.bouncedRecipients)) {
            throw new Error('Invalid SES bounce event.');
        }

        const recipients = bounce.bouncedRecipients.filter(isSESRecipient);

        for (const recipient of recipients) {
            console.warn('[SES Webhook] Bounce received:', {
                email: maskEmail(recipient.emailAddress),
                bounceType: bounce.bounceType,
            });
        }

        return;
    }

    if (type === 'Complaint') {
        const complaint = event.complaint;

        if (!complaint || !Array.isArray(complaint.complainedRecipients)) {
            throw new Error('Invalid SES complaint event.');
        }

        const recipients = complaint.complainedRecipients.filter(isSESRecipient);

        for (const recipient of recipients) {
            console.warn('[SES Webhook] Complaint received:', {
                email: maskEmail(recipient.emailAddress),
                feedbackType: complaint.complaintFeedbackType,
            });
        }

        return;
    }

    console.info('[SES Webhook] Ignored event:', type ?? 'Unknown');
};



/**
 * Amazon SES SNS webhook.
 *
 * IMPORTANT:
 * Must be mounted before express.json() in app.ts.
 */
router.post(
    '/webhooks/ses',
    (req: Request, res: Response, next) => {
        expressTextParser(req, res, next);
    },
    (req: Request, res: Response) => {
        if (!env.SES_TOPIC_ARN) {
            return res.sendStatus(503);
        }

        if (typeof req.body !== 'string') {
            return res.sendStatus(400);
        }

        let body: unknown;

        try {
            body = JSON.parse(req.body);
        } catch {
            return res.sendStatus(400);
        }

        if (!isObject(body)) {
            return res.sendStatus(400);
        }

        validator.validate(body, (error, validatedMessage) => {
            if (error || !validatedMessage) {
                console.warn('[SES Webhook] SNS signature validation failed.');
                return res.sendStatus(403);
            }

            const message = validatedMessage as SNSMessage;

            if (message.TopicArn !== env.SES_TOPIC_ARN) {
                console.warn('[SES Webhook] Unexpected SNS topic.');
                return res.sendStatus(403);
            }

            void (async () => {
                try {
                    switch (message.Type) {
                        case 'SubscriptionConfirmation':
                            await confirmSubscription(message);
                            break;

                        case 'Notification':
                            processSESNotification(message);
                            break;

                        case 'UnsubscribeConfirmation':
                            console.warn('[SES Webhook] SNS subscription was unsubscribed.');
                            break;

                        default:
                            console.info(
                                '[SES Webhook] Ignored SNS message type:',
                                message.Type,
                            );
                    }

                    return res.sendStatus(200);
                } catch (error) {
                    console.error('[SES Webhook] Processing failed:', error);
                    return res.sendStatus(500);
                }
            })();
        });
    },
);

export default router;

// Dedicated raw-text parser for the SNS endpoint.
import express from 'express';

const expressTextParser = express.text({
    type: '*/*',
    limit: '256kb',
});
