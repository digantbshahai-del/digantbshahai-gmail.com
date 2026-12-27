import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { generateExcelWorkbookBuffer } from './lib/excel.ts';
import { executeResearchSearch, getTodayIso } from './lib/research.ts';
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
      const typed = err as Error & { status?: number; rateLimited?: boolean };
      const status = typed.status || 500;
      const message =
        typed.message || 'Unexpected server error during research search.';
      res.status(status).json({ error: message, rateLimited: Boolean(typed.rateLimited) });
    }
  });

  app.post('/api/research/export-excel', async (req, res) => {
    const roles = Array.isArray(req.body?.roles) ? (req.body.roles as FinanceRole[]) : [];
    if (roles.length === 0) {
      res.status(400).json({ error: 'Select at least one role to export to Excel.' });
      return;
    }

    try {
      const { buffer, filename } = await generateExcelWorkbookBuffer({
        title: typeof req.body?.title === 'string' ? req.body.title : undefined,
        roles,
      });

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.status(200).send(Buffer.from(buffer));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate Excel workbook.';
      res.status(500).json({ error: message });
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
