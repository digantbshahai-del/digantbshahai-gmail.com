import { getTodayIso } from '../lib/research.ts';

interface ApiRes {
  status(code: number): ApiRes;
  json(body: unknown): void;
}

export default function handler(_req: unknown, res: ApiRes) {
  res.status(200).json({ ok: true, today: getTodayIso() });
}
