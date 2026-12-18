import 'dotenv/config';

import { createServer } from 'node:http';

import { app } from './app.js';
import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { sesClient } from './integrations/aws/ses.client.js';
import { closeAllNotificationStreams } from './services/notification-stream.service.js';

const server = createServer(app);

let isShuttingDown = false;

const shutdown = async (signal: string) => {
  if (isShuttingDown) return;

  isShuttingDown = true;

  console.info(`\n${signal} received. Shutting down gracefully...`);

  // Force close after 10 seconds if connections refuse to drain.
  const forceKillTimer = setTimeout(() => {
    console.error(
      'Forcing shutdown: Active connections did not close in time.',
    );

    process.exit(1);
  }, 10000);

  forceKillTimer.unref();

  closeAllNotificationStreams();

  server.close(async (error) => {
    if (error) {
      console.error('HTTP server closure error:', error);
      process.exitCode = 1;
    }

    try {
      await prisma.$disconnect();
      console.info('Prisma disconnected successfully.');
    } catch (disconnectError) {
      console.error('Prisma disconnect error:', disconnectError);
      process.exitCode = 1;
    }

    sesClient.destroy();

    process.exit();
  });
};

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

async function start() {
  try {
    await prisma.$connect();
    console.info('Connected to PostgreSQL via Prisma.');
    server.listen(env.PORT, () => {
      console.info(`WEB-P007 IMS API running at http://localhost:${env.PORT}`,);
      console.info(`Environment: ${env.NODE_ENV}`);
    });
  } catch (error) {
    console.error('Failed to boot server:', error);

    await prisma.$disconnect().catch(() => { });

    sesClient.destroy();

    process.exit(1);
  }
}

void start();