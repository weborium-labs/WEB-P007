import { Request, Response, Router, type Router as ExpressRouter } from 'express';
import { ApiResponse } from '../utils/ApiResponse.js';
import { emailService } from '../services/email.service.js';
import { sesEmailService } from '../services/ses-email.service.js';

const router: ExpressRouter = Router();

router.get('/', (_req: Request, res: Response) => {
  return res.status(200).json(
    new ApiResponse(
      200,
      {
        service: 'backend',
        status: 'healthy',
        timestamp: new Date().toISOString(),
      },
      'WEB-P007 IMS API is running',
    ),
  );
});

router.get('/email-test', async (_req: Request, res: Response) => {
  await emailService.sendEmail(
    'viralvaghela2641@gmail.com',
    'Welcome to Weborium Labs IMS',
    `
        <h2>Welcome!</h2>
        <p>Your IMS account is ready.</p>
    `,
  );
  return res.status(200).json(new ApiResponse(200, '', 'email sent to : v2641@gmail.com'));
});

router.post('/test-ses-email', async (req, res, next) => {
  try {
    const { email } = req.body;

    const messageId = await sesEmailService.sendEmail(
      email,
      'Weborium Labs - SES Integration Test',
      `
        <h2>Amazon SES integration successful!</h2>
        <p>This email was sent using the IMS backend.</p>
        <p>Provider: Amazon Simple Email Service</p>
        <p>Region: ap-south-1</p>
      `,
      `
        Amazon SES integration successful!

        This email was sent using the IMS backend.
        Provider: Amazon Simple Email Service
        Region: ap-south-1
      `,
    );

    res.status(200).json({
      success: true,
      message: 'SES accepted the email successfully.',
      messageId,
    });
  } catch (error) {
    next(error);
  }
});

export default router;
