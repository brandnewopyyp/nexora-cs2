import './server/env.ts';
import http from 'node:http';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import { closeDatabase, initDatabase } from './server/db.ts';
import { attachUser, verifyCsrfForCookieMutation } from './server/auth.ts';
import { registerRoutes, broadcastTelemetry, getOverviewStats } from './server/routes.ts';
import { attachRealtimeWebSocket, shutdownRealtimeWebSocket } from './server/realtime.ts';
import { refreshAllServers } from './server/sourceQuery.ts';
import { startCosmeticSyncScheduler } from './server/cosmeticSync.ts';

async function startServer() {
  await initDatabase();

  const app = express();
  const PORT = process.env.DEFAULT_APP_PORT
    ? Number(process.env.DEFAULT_APP_PORT)
    : Number(process.env.PORT) || 3000;

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Security headers compatible with AI Studio iframe preview & Render
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(attachUser);
  app.use(verifyCsrfForCookieMutation);

  registerRoutes(app);
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      return next(err);
    }
    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error(`[API Error] ${req.method} ${req.originalUrl}:`, message);
    res.status(500).json({ error: 'Internal server error' });
  });

  // Background A2S server telemetry refresh every 45s
  const initialRefreshTimer = setTimeout(() => {
    refreshAllServers()
      .then(async () => broadcastTelemetry('overview', await getOverviewStats()))
      .catch(() => {});
  }, 4000);

  const periodicRefreshTimer = setInterval(() => {
    refreshAllServers()
      .then(async () => broadcastTelemetry('overview', await getOverviewStats()))
      .catch(() => {});
  }, 45000);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const httpServer = http.createServer(app);
  attachRealtimeWebSocket(httpServer);

  const shutdown = () => {
    clearTimeout(initialRefreshTimer);
    clearInterval(periodicRefreshTimer);
    shutdownRealtimeWebSocket();
    httpServer.close(async () => {
      try {
        await closeDatabase();
      } catch {
        // ignore close errors
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`NEXORA CS2 server (HTTP + WS) listening on http://0.0.0.0:${PORT}`);
    startCosmeticSyncScheduler();
  });
}

startServer().catch((err) => {
  console.error('[NEXORA Startup Error]', err instanceof Error ? err.message : err);
  process.exit(1);
});
