import 'dotenv/config';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import compression from 'compression';
import { registerRoutes } from './src/server/routes.ts';
import { attachWebSocketGateway } from './src/server/ws.ts';
import { recordApiRequestMetric } from './src/server/security.ts';
import { assertDatabaseReady } from './src/db/index.ts';
import { ensureSuperAdminFromEnv } from './src/server/bootstrapFromEnv.ts';

async function startServer() {
  if (process.env['NODE_ENV'] === 'production') {
    const roomSecret = process.env['ROOM_TOKEN_SECRET']?.trim() || '';
    if (roomSecret.length < 32) {
      throw new Error('ROOM_TOKEN_SECRET must contain at least 32 characters in production.');
    }
  }

  // Validate PostgreSQL and create the configured first super admin before
  // opening the HTTP port. A failed DB/bootstrap must never look like a healthy deploy.
  await assertDatabaseReady();
  await ensureSuperAdminFromEnv();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers compatible with iframe previews and Railway TLS
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=()',
    );
    if (req.secure || process.env['NODE_ENV'] === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use('/api', (req, res, next) => {
    const start = performance.now();
    res.on('finish', () => {
      recordApiRequestMetric(performance.now() - start, res.statusCode);
    });
    next();
  });

  app.use(express.json({ limit: '5mb' }));

  const server = http.createServer(app);
  attachWebSocketGateway(server);
  registerRoutes(app);

  // Explicit JSON 404 for unknown API endpoints before SPA routing
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  if (process.env.NODE_ENV !== 'production') {
    // Vite is only needed by the dev server; import it lazily so production
    // containers do not pay for loading it at boot.
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');

    // Compress text assets on the fly (gzip/br depending on Accept-Encoding). JSON API
    // responses are told to skip this via the threshold and filter below.
    app.use(
      compression({
        threshold: 1024,
        filter: (req, res) => {
          if (req.headers['x-no-compression']) return false;
          return compression.filter(req, res);
        },
      }),
    );

    const isHashedAsset = (rel: string) =>
      rel.startsWith('assets/') && /-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?)$/.test(rel);

    app.use(
      express.static(distDir, {
        index: false,
        etag: true,
        lastModified: true,
        setHeaders: (res, filePath) => {
          const rel = path.relative(distDir, filePath).split(path.sep).join('/');
          if (isHashedAsset(rel)) {
            // Filename contains a content hash: cache forever.
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (/\.(?:webp|avif|jpe?g|png|svg|woff2?|ttf)$/i.test(rel)) {
            res.setHeader('Cache-Control', 'public, max-age=2592000');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=3600');
          }
        },
      }),
    );

    // A missing file under /assets must be a real 404, not the HTML shell with a 200:
    // browsers would otherwise cache HTML as a script/stylesheet after a deploy.
    app.use('/assets', (_req, res) => {
      res.status(404).type('text/plain').send('Not found');
    });

    // Read the shell once; it is tiny and only changes on deploy.
    let indexHtml: string | null = null;
    try {
      indexHtml = fs.readFileSync(path.resolve(distDir, 'index.html'), 'utf8');
    } catch {
      indexHtml = null;
    }

    app.get('*', (_req, res) => {
      // The HTML shell points at hashed bundles, so it must always be revalidated.
      res.setHeader('Cache-Control', 'no-cache');
      if (indexHtml) {
        res.type('html').send(indexHtml);
      } else {
        res.sendFile(path.resolve(distDir, 'index.html'));
      }
    });
  }

  // JSON errors for anything a middleware throws (oversized uploads, malformed JSON bodies).
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const e = err as { status?: number; statusCode?: number; code?: string; message?: string };
    if (e.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'File is too large.' });
      return;
    }
    const status = e.status || e.statusCode || 500;
    if (status >= 500) {
      console.error('Unhandled request error:', err);
      res.status(500).json({ error: 'Internal server error.' });
      return;
    }
    res.status(status).json({ error: e.message || 'Invalid request.' });
  });

  const port = Number(process.env['PORT']) || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`VornRoom server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Server boot error:', err);
  process.exit(1);
});
