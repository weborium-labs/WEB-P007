import { Router } from 'express';
import passport from '../config/passport.js';
import { validate } from '../middlewares/validate.middleware.js';
import {
  exchangeGoogleCode,
  forgotPassword,
  forwardProviderError,
  googleCallback,
  login,
  logout,
  oauthFailure,
  refreshAccessToken,
  resendOtp,
  resetPassword,
  signup,
  signupWithGoogleRole,
  startGoogleAuth,
  verifyOtp,
  verifyResetOtp,
} from '../controllers/auth.controller.js';

import {
  signupSchema,
  verifyOtpSchema,
  resendOtpSchema,
  loginSchema,
  forgotPasswordSchema,
  verifyResetOtpSchema,
  resetPasswordSchema,
  exchangeCodeSchema,
  googleSignupSchema,
} from '../validators/auth.validator.js';

const router: Router = Router();

router.get('/google', startGoogleAuth);
router.get('/google/callback', forwardProviderError);
router.get(
  '/google/callback',
  passport.authenticate('google', {
    scope: ['openid', 'profile', 'email'],
    session: false,
    failureRedirect: '/api/v1/auth/failure',
  }),
  googleCallback,
);
router.get('/failure', oauthFailure);

router.post('/google/signup', validate(googleSignupSchema), signupWithGoogleRole);
router.post('/google/exchange', validate(exchangeCodeSchema), exchangeGoogleCode);

router.post('/signup', validate(signupSchema), signup);
router.post('/verify-otp', validate(verifyOtpSchema), verifyOtp);
router.post('/resend-otp', validate(resendOtpSchema), resendOtp);
router.post('/login', validate(loginSchema), login);

router.post('/forgot-password', validate(forgotPasswordSchema), forgotPassword);
router.post('/verify-reset-otp', validate(verifyResetOtpSchema), verifyResetOtp);
router.post('/reset-password', validate(resetPasswordSchema), resetPassword);

router.post('/refresh', refreshAccessToken);
router.post('/logout', logout);

export default router;
