import { executeResearchSearch } from '../../lib/research.ts';

interface ApiReq {
  method?: string;
  body?: Record<string, unknown>;
}

interface ApiRes {
  status(code: number): ApiRes;
  json(body: unknown): void;
}

export default async function handler(req: ApiReq, res: ApiRes) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const payload = await executeResearchSearch({
      roleFocus: req.body?.roleFocus,
      microMarket: req.body?.microMarket,
      extraKeywords: req.body?.extraKeywords,
    });
    res.status(200).json(payload);
  } catch (err) {
    const status = (err as Error & { status?: number }).status || 500;
    const message = err instanceof Error ? err.message : 'Unexpected server error during research search.';
    res.status(status).json({ error: message });
  }
}
