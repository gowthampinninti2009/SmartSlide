import compression from 'compression';
import express, { type Express } from 'express';
import { apiRouter } from './routes.ts';

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', true);
  app.set('etag', 'strong');

  // Enable gzip/deflate compression for JSON and static API payloads
  app.use(compression());

  // Baseline HTTP hardening headers (kept iframe-compatible for embedded previews)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Limit JSON body to 8mb to support base64 image uploads capped at 5MB raw
  app.use(express.json({ limit: '8mb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'smartfind-api', version: '1.1.0' });
  });

  app.use('/api/v1', apiRouter);

  return app;
}
