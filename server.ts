import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  createAndFormatSpreadsheet,
  executeResearchSearch,
  extractBearerToken,
  getDefaultSheetTitle,
  getTodayIso,
  listSavedDriveSheets,
  type ParsedGoogleApiError,
} from './lib/research.ts';
import type { FinanceRole } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, today: getTodayIso() });
  });

  app.post('/api/research/search', async (req, res) => {
    try {
      const payload = await executeResearchSearch({
        roleFocus: req.body?.roleFocus,
        microMarket: req.body?.microMarket,
        extraKeywords: req.body?.extraKeywords,
      });
      res.json(payload);
    } catch (err) {
      const status = (err as Error & { status?: number }).status || 500;
      const message =
        err instanceof Error ? err.message : 'Unexpected server error during research search.';
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/research/export-sheet', async (req, res) => {
    const accessToken = extractBearerToken(req.headers.authorization);
    if (!accessToken) {
      res.status(401).json({ error: 'Missing Google sign-in token. Please sign in again.' });
      return;
    }

    const roles = Array.isArray(req.body?.roles) ? (req.body.roles as FinanceRole[]) : [];
    if (roles.length === 0) {
      res.status(400).json({ error: 'Select at least one role to export to Google Sheets.' });
      return;
    }

    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 120)
        : getDefaultSheetTitle();

    try {
      const exported = await createAndFormatSpreadsheet({
        accessToken,
        title,
        roles,
      });
      res.json(exported);
    } catch (err) {
      const typed = err as Error & Partial<ParsedGoogleApiError>;
      const status =
        typed.status === 401
          ? 401
          : typed.status && typed.status >= 400 && typed.status < 600
            ? typed.status
            : 500;
      res.status(status).json({
        error: typed.message || 'Failed to create Google Sheet.',
        serviceDisabled: typed.serviceDisabled || false,
        activationUrl: typed.activationUrl,
      });
    }
  });

  app.get('/api/research/sheets', async (req, res) => {
    const accessToken = extractBearerToken(req.headers.authorization);
    if (!accessToken) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    try {
      const result = await listSavedDriveSheets(accessToken);
      res.json(result);
    } catch (err) {
      const status = (err as Error & { status?: number }).status || 500;
      const message = err instanceof Error ? err.message : 'Failed to load saved sheets.';
      res.status(status).json({ error: message });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FinExec Mumbai server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
