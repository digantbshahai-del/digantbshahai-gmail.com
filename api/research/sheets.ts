import { extractBearerToken, listSavedDriveSheets } from '../../lib/research.ts';

interface ApiReq {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
}

interface ApiRes {
  status(code: number): ApiRes;
  json(body: unknown): void;
}

export default async function handler(req: ApiReq, res: ApiRes) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const accessToken = extractBearerToken(req.headers.authorization);
  if (!accessToken) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  try {
    const result = await listSavedDriveSheets(accessToken);
    res.status(200).json(result);
  } catch (err) {
    const status = (err as Error & { status?: number }).status || 500;
    const message = err instanceof Error ? err.message : 'Failed to load saved sheets.';
    res.status(status).json({ error: message });
  }
}
