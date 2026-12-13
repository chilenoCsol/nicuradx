import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  processAnalyzeRadiographRequest,
  type TwoPhaseAnalyzeRequestBody,
} from './netlify/functions/analyze-radiograph.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '50mb' }));

  if (process.env.NODE_ENV !== 'production') {
    app.use((_req, res, next) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      next();
    });
  }

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'NeoRad UPC', engine: 'gemini-3.5-2phase' });
  });

  app.post('/api/analyze-radiograph', async (req, res) => {
    req.setTimeout(240_000);
    res.setTimeout(240_000);
    const result = await processAnalyzeRadiographRequest(req.body as TwoPhaseAnalyzeRequestBody);
    res.status(result.statusCode).json(result.payload);
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`NeoRad UPC server running on http://0.0.0.0:${PORT}`);
  });
  server.timeout = 240_000;
  server.keepAliveTimeout = 240_000;
}

startServer();
