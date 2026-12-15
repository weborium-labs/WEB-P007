import { describe, expect, it, vi } from 'vitest';

import {
    SendEmailCommand,
    type SendEmailCommandOutput,
} from '@aws-sdk/client-ses';

import {
    SesEmailService,
    type SendSesCommand,
} from '../src/services/ses-email.service.js';

const mockOutput: SendEmailCommandOutput = {
    $metadata: {
        httpStatusCode: 200,
    },
    MessageId: 'test-ses-message-id',
};

const createService = (
    sendCommand = vi.fn<SendSesCommand>().mockResolvedValue(mockOutput),
) => {
    const service = new SesEmailService({
        senderEmail: 'support@weborium.co.in',
        sendCommand,
    });

    return { service, sendCommand };
};

describe('SES Email Service', () => {
    it('should send an HTML email successfully', async () => {
        const { service, sendCommand } = createService();

        await service.sendEmail(
            'recipient@example.com',
            'Your verification code',
            '<h2>Your OTP is 1234</h2>',
        );

        expect(sendCommand).toHaveBeenCalledOnce();

        const command = sendCommand.mock.calls[0]?.[0];

        expect(command).toBeInstanceOf(SendEmailCommand);

        expect(command?.input).toMatchObject({
            Source: 'Weborium Labs <support@weborium.co.in>',

            Destination: {
                ToAddresses: ['recipient@example.com'],
            },

            Message: {
                Subject: {
                    Charset: 'UTF-8',
                    Data: 'Your verification code',
                },

                Body: {
                    Html: {
                        Charset: 'UTF-8',
                        Data: '<h2>Your OTP is 1234</h2>',
                    },
                },
            },
        });
    });

    it('should include plain-text content when provided', async () => {
        const { service, sendCommand } = createService();

        await service.sendEmail(
            'recipient@example.com',
            'Welcome',
            '<h2>Welcome</h2>',
            'Welcome',
        );

        const command = sendCommand.mock.calls[0]?.[0];

        expect(command?.input.Message?.Body?.Text).toEqual({
            Charset: 'UTF-8',
            Data: 'Welcome',
        });
    });

    it('should reject an invalid recipient', async () => {
        const { service, sendCommand } = createService();

        await expect(
            service.sendEmail(
                'invalid-email',
                'Test',
                '<p>Test</p>',
            ),
        ).rejects.toThrow();

        expect(sendCommand).not.toHaveBeenCalled();
    });

    it('should reject subjects containing line breaks', async () => {
        const { service, sendCommand } = createService();

        await expect(
            service.sendEmail(
                'recipient@example.com',
                'Test\r\nBcc: attacker@example.com',
                '<p>Test</p>',
            ),
        ).rejects.toThrow();

        expect(sendCommand).not.toHaveBeenCalled();
    });

    it('should reject sending when the sender is not configured', async () => {
        const sendCommand = vi.fn<SendSesCommand>()
            .mockResolvedValue(mockOutput);

        const service = new SesEmailService({
            senderEmail: '',
            sendCommand,
        });

        await expect(
            service.sendEmail(
                'recipient@example.com',
                'Test',
                '<p>Test</p>',
            ),
        ).rejects.toThrow('SES_FROM_EMAIL is not configured.');

        expect(sendCommand).not.toHaveBeenCalled();
    });

    it('should propagate AWS SES errors', async () => {
        const providerError = new Error('SES request failed');

        const sendCommand = vi.fn<SendSesCommand>()
            .mockRejectedValue(providerError);

        const service = new SesEmailService({
            senderEmail: 'support@weborium.co.in',
            sendCommand,
        });

        await expect(
            service.sendEmail(
                'recipient@example.com',
                'Test',
                '<p>Test</p>',
            ),
        ).rejects.toBe(providerError);
    });
});