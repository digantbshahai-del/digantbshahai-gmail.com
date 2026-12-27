import { generateExcelWorkbookBuffer } from '../../lib/excel.ts';
import type { FinanceRole } from '../../src/types.ts';

interface ApiReq {
  method?: string;
  body?: {
    title?: string;
    roles?: FinanceRole[];
  };
}

interface ApiRes {
  status(code: number): ApiRes;
  setHeader(name: string, value: string): void;
  send(body: Buffer): void;
  json(body: unknown): void;
}

export default async function handler(req: ApiReq, res: ApiRes) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const roles = Array.isArray(req.body?.roles) ? req.body.roles : [];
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
}
