
declare module 'sns-validator' {
    interface SNSMessage {
        Type?: string;
        TopicArn?: string;
        Message?: string;
        SubscribeURL?: string;
        SigningCertURL?: string;
        Signature?: string;
    }

    type ValidationCallback = (
        error: Error | null,
        message?: SNSMessage,
    ) => void;

    export default class MessageValidator {
        validate(
            message: unknown,
            callback: ValidationCallback,
        ): void;
    }
}
