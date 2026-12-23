import express, { Request, Response, type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import passport from './config/passport.js';
import { decryptRequest , encryptResponse } from './middlewares/crypto.middleware.js';
import v1Router from './routes/v1.routes.js';
import { requestContextMiddleware } from './middlewares/request-context.middleware.js';
import { errorHandler } from './middlewares/error-handler.middleware.js';
import { ApiError } from './utils/ApiError.js';
import { ApiResponse } from './utils/ApiResponse.js';
import sesWebhookRouter from './routes/ses-webhook.routes.js';

export const app: Express = express();

app.use(requestContextMiddleware);

const ROOT_DOMAIN = process.env.ROOT_DOMAIN || 'weborium.co.in';

const explicitOrigins = (process.env.CORS_ORIGIN ?? 'http://localhost:5173,http://localhost:5174')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(helmet());

app.use(sesWebhookRouter);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);

      if (explicitOrigins.includes(origin)) {
        return callback(null, true);
      }

      try {
        const url = new URL(origin);
        if (url.hostname.endsWith('.localhost') || url.hostname === 'localhost') {
          return callback(null, true);
        }

        if (url.hostname === ROOT_DOMAIN || url.hostname.endsWith(`.${ROOT_DOMAIN}`)) {
          return callback(null, true);
        }
      } catch {
        console.log('Invalid url structure', new URL(origin));
      }

      return callback(new Error('Origin not allowed by CORS'));
    },
    credentials: true,
  }),
);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

app.use(passport.initialize());
app.set('trust proxy', 1);

app.get('/', (_req: Request, res: Response) => {
  return res.status(200).json(new ApiResponse(200, [], 'IMS by Weborium Labs running at port 5000'));
});

app.use('/api/v1', decryptRequest, encryptResponse, v1Router);

app.use((_req, _res, next) => {
  next(new ApiError(404, 'Route not found'));
});

app.use(errorHandler);
