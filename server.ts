import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { apiRouter } from './src/server/routes.ts';

async function startServer() {
  const app = express();
  app.set('trust proxy', true);

  // Limit JSON body to 8mb to support base64 image uploads capped at 5MB raw
  app.use(express.json({ limit: '8mb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'smartfind-api', version: '1.1.0' });
  });

  app.use('/api/v1', apiRouter);

  const isProd = process.env['NODE_ENV'] === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const port = Number(process.env['PORT'] || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`SmartFind server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
