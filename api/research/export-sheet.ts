import {
  createAndFormatSpreadsheet,
  extractBearerToken,
  getDefaultSheetTitle,
  type ParsedGoogleApiError,
} from '../../lib/research.ts';
import type { FinanceRole } from '../../src/types.ts';

interface ApiReq {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: {
    roles?: FinanceRole[];
    title?: string;
  };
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

  const accessToken = extractBearerToken(req.headers.authorization);
  if (!accessToken) {
    res.status(401).json({ error: 'Missing Google sign-in token. Please sign in again.' });
    return;
  }

  const roles = Array.isArray(req.body?.roles) ? req.body.roles : [];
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
    res.status(200).json(exported);
  } catch (err) {
    const typed = err as Error & Partial<ParsedGoogleApiError>;
    const status = typed.status === 401 ? 401 : typed.status && typed.status >= 400 && typed.status < 600 ? typed.status : 500;
    res.status(status).json({
      error: typed.message || 'Failed to create Google Sheet.',
      serviceDisabled: typed.serviceDisabled || false,
      activationUrl: typed.activationUrl,
    });
  }
}
