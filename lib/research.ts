import { GoogleGenAI } from '@google/genai';
import type {
  FinanceRole,
  GroundedSource,
  ResearchResponse,
  SourceType,
} from '../src/types.ts';

const SOURCE_PRIORITY: Record<SourceType, number> = {
  'Company Website': 3,
  'Executive Search Firm': 2,
  'Job Portal': 1,
};

export const VALID_SOURCE_TYPES: SourceType[] = [
  'Company Website',
  'Executive Search Firm',
  'Job Portal',
];

// Short in-memory cache to avoid burning search quota on repeated identical queries
const CACHE_TTL_MS = 10 * 60 * 1000;
const searchCache = new Map<string, { expiresAt: number; payload: ResearchResponse }>();

export function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function getDateDaysAgoIso(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

export function getDefaultWorkbookTitle(): string {
  const now = new Date();
  const monthYear = now.toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return `Mumbai Senior Finance Roles - ${monthYear}`;
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    (err as Error & { status?: number }).status = 500;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function isQuotaOrRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number; code?: number })?.status ?? (err as { code?: number })?.code;
  return (
    status === 429 ||
    /\b429\b|RESOURCE_EXHAUSTED|exceeded your current quota|rate[- ]?limit/i.test(msg)
  );
}

function isAuthKeyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number })?.status;
  return status === 401 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(msg);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeSourceType(raw: unknown, fallback: SourceType): SourceType {
  if (typeof raw !== 'string') return fallback;
  const lower = raw.toLowerCase().trim();
  if (lower.includes('company') || lower.includes('career') || lower.includes('website')) {
    return 'Company Website';
  }
  if (
    lower.includes('executive') ||
    lower.includes('search') ||
    lower.includes('headhunt') ||
    lower.includes('recruitment') ||
    lower.includes('consulting')
  ) {
    return 'Executive Search Firm';
  }
  if (
    lower.includes('portal') ||
    lower.includes('linkedin') ||
    lower.includes('naukri') ||
    lower.includes('iimjobs')
  ) {
    return 'Job Portal';
  }
  return VALID_SOURCE_TYPES.includes(raw as SourceType) ? (raw as SourceType) : fallback;
}

export function sanitizeHttpUrl(raw: string | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

function extractJsonArray(text: string): unknown[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    const parsed = JSON.parse(candidate);
    if (Array.isArray(parsed)) return parsed;
    if (
      parsed &&
      typeof parsed === 'object' &&
      Array.isArray((parsed as { roles?: unknown[] }).roles)
    ) {
      return (parsed as { roles: unknown[] }).roles;
    }
  } catch {
    // Fallback below
  }

  const start = candidate.indexOf('[');
  const end = candidate.lastIndexOf(']');
  if (start !== -1 && end > start) {
    try {
      const sliced = JSON.parse(candidate.slice(start, end + 1));
      if (Array.isArray(sliced)) return sliced;
    } catch {
      return [];
    }
  }
  return [];
}

function extractCitations(
  interaction: { steps?: Array<Record<string, unknown>> },
  defaultSourceType: SourceType
): GroundedSource[] {
  const seen = new Set<string>();
  const citations: GroundedSource[] = [];
  const steps = Array.isArray(interaction.steps) ? interaction.steps : [];

  for (const step of steps) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content as Array<Record<string, unknown>>) {
        if (block?.type === 'text' && Array.isArray(block.annotations)) {
          for (const ann of block.annotations as Array<Record<string, unknown>>) {
            if (ann?.type === 'url_citation' && typeof ann.url === 'string') {
              const cleanUrl = sanitizeHttpUrl(ann.url);
              if (cleanUrl && !seen.has(cleanUrl)) {
                seen.add(cleanUrl);
                citations.push({
                  url: cleanUrl,
                  title: typeof ann.title === 'string' ? ann.title : undefined,
                  sourceType: inferSourceTypeFromUrl(cleanUrl, defaultSourceType),
                });
              }
            }
          }
        }
      }
    }
  }
  return citations;
}

function inferSourceTypeFromUrl(url: string, fallback: SourceType): SourceType {
  const lower = url.toLowerCase();
  if (
    /linkedin\.com|naukri\.com|iimjobs\.com|foundit\.in|hirist\.|indeed\.|simplyhired\.|jooble\./.test(
      lower
    )
  ) {
    return 'Job Portal';
  }
  if (
    /michaelpage\.|pageexecutive\.|kornferry\.|spencerstuart\.|egonzehnder\.|russellreynolds\.|randstad\.|abcconsultants\.|stantonchase\.|heidrick\.|robertwalters\.|antal\.|nativeworld\./.test(
      lower
    )
  ) {
    return 'Executive Search Firm';
  }
  return fallback;
}

async function resolveRedirectUrl(url: string): Promise<string> {
  if (!url.includes('vertexaisearch.cloud.google.com/grounding-api-redirect')) {
    return url;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'manual',
      signal: controller.signal,
    });
    clearTimeout(timer);
    const location = res.headers.get('location');
    if (location) {
      const clean = sanitizeHttpUrl(location);
      if (clean) return clean;
    }
  } catch {
    // Keep original valid redirect URL if HEAD times out
  }
  return url;
}

function normalizeForDedup(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(the|india|pvt|ltd|limited|private|mumbai|and|for|of|in)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function deduplicateRoles(roles: FinanceRole[]): {
  roles: FinanceRole[];
  deduplicatedCount: number;
} {
  const byKey = new Map<string, FinanceRole>();
  const byUrl = new Map<string, string>();
  let deduplicatedCount = 0;

  for (const role of roles) {
    const companyNorm = normalizeForDedup(role.companyName);
    const titleNorm = normalizeForDedup(role.jobTitle);
    const isConfidential =
      !companyNorm || companyNorm === 'confidential' || companyNorm === 'undisclosed';

    const compositeKey = isConfidential
      ? `conf::${titleNorm}::${normalizeForDedup(role.sourceFirmName)}`
      : `${companyNorm}::${titleNorm}`;

    const urlKey = role.applicationUrl.toLowerCase().replace(/\/$/, '');
    const existingKeyFromUrl = urlKey ? byUrl.get(urlKey) : undefined;
    const matchKey = byKey.has(compositeKey) ? compositeKey : existingKeyFromUrl;

    if (matchKey && byKey.has(matchKey)) {
      deduplicatedCount += 1;
      const existing = byKey.get(matchKey)!;
      if (SOURCE_PRIORITY[role.sourceType] > SOURCE_PRIORITY[existing.sourceType]) {
        byKey.set(matchKey, {
          ...role,
          deduplicatedFrom: [...(existing.deduplicatedFrom ?? []), existing.sourceType],
        });
      } else {
        existing.deduplicatedFrom = [...(existing.deduplicatedFrom ?? []), role.sourceType];
      }
      continue;
    }

    byKey.set(compositeKey, role);
    if (urlKey) byUrl.set(urlKey, compositeKey);
  }

  const deduped = Array.from(byKey.values()).sort((a, b) => {
    const priorityDiff = SOURCE_PRIORITY[b.sourceType] - SOURCE_PRIORITY[a.sourceType];
    if (priorityDiff !== 0) return priorityDiff;
    return b.datePosted.localeCompare(a.datePosted);
  });

  return { roles: deduped, deduplicatedCount };
}

function selectTopStandouts(roles: FinanceRole[]): FinanceRole[] {
  if (roles.length === 0) return [];
  const scored = roles.map((role) => {
    let score = 0;
    if (role.isStandout) score += 4;
    if (role.sourceType === 'Company Website') score += 3;
    else if (role.sourceType === 'Executive Search Firm') score += 2;
    if (/\b(cfo|chief financial officer)\b/i.test(role.jobTitle)) score += 3;
    else if (/\b(head of finance|finance director|vp|svp|group controller)\b/i.test(role.jobTitle)) {
      score += 2;
    }
    if (role.dateVerified) score += 2;
    if (role.companyName !== 'Confidential') score += 1;
    if (role.location !== 'Mumbai (Unspecified)') score += 1;
    return { role, score };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ role }) => ({
      ...role,
      isStandout: true,
      standoutReason:
        role.standoutReason ||
        `${role.jobTitle} mandate at ${role.companyName} (${role.location}) sourced via ${role.sourceFirmName}.`,
    }));
}

async function createGroundedSearchWithFallback(ai: GoogleGenAI, prompt: string) {
  // Single consolidated grounded request minimizes quota usage vs 3 parallel calls
  const attempts: Array<{ model: string; delayMs: number }> = [
    { model: 'gemini-helium', delayMs: 0 },
    { model: 'gemini-3.5-flash-lite', delayMs: 1200 },
  ];

  let lastError: unknown;
  for (const attempt of attempts) {
    if (attempt.delayMs > 0) {
      await sleep(attempt.delayMs);
    }
    try {
      return await ai.interactions.create({
        model: attempt.model,
        input: prompt,
        tools: [{ type: 'google_search' }],
        store: false,
      });
    } catch (err) {
      lastError = err;
      if (isAuthKeyError(err)) {
        break;
      }
      if (!isQuotaOrRateLimitError(err)) {
        break;
      }
    }
  }
  throw lastError;
}

export async function executeResearchSearch(input: {
  roleFocus?: unknown;
  microMarket?: unknown;
  extraKeywords?: unknown;
  bypassCache?: boolean;
}): Promise<ResearchResponse> {
  const roleFocus =
    typeof input.roleFocus === 'string' && input.roleFocus.trim()
      ? input.roleFocus.trim()
      : 'All Senior Finance';
  const microMarket =
    typeof input.microMarket === 'string' && input.microMarket.trim()
      ? input.microMarket.trim()
      : 'All Mumbai MMR';
  const extraKeywords =
    typeof input.extraKeywords === 'string' ? input.extraKeywords.trim().slice(0, 120) : '';

  const cacheKey = `${roleFocus.toLowerCase()}::${microMarket.toLowerCase()}::${extraKeywords.toLowerCase()}`;
  const cached = searchCache.get(cacheKey);
  if (!input.bypassCache && cached && cached.expiresAt > Date.now()) {
    return cached.payload;
  }

  const ai = getAiClient();
  const todayIso = getTodayIso();
  const cutoffIso = getDateDaysAgoIso(30);

  const locationClause =
    microMarket === 'All Mumbai MMR'
      ? 'Mumbai Metropolitan Region (Mumbai, Navi Mumbai, Thane; prioritizing BKC, Lower Parel, Nariman Point, Worli, Andheri East, Powai, Goregaon, Malad)'
      : `${microMarket}, Mumbai Metropolitan Region`;

  const roleClause =
    roleFocus === 'All Senior Finance'
      ? 'CFO, Chief Financial Officer, Head of Finance, VP Finance, Finance Director, Financial Controller, Group Controller'
      : roleFocus;

  const prompt = `You are an expert Executive Recruitment Research Agent specializing in senior finance leadership in Mumbai, India.
Today's date is ${todayIso}. The 30-day window is STRICTLY ${cutoffIso} to ${todayIso}.

TASK: Use Google Search right now to find 12 to 18 active, verifiable senior finance openings in Mumbai across ALL THREE source categories:
1. "Company Website" — Direct employer career portals of corporates, conglomerates, banks/NBFCs, MNCs, and startups in Mumbai (e.g., Tata, Reliance, Mahindra, L&T, Adani, Godrej, JSW, HDFC, ICICI, Kotak, Axis, pharma, SaaS, FMCG).
2. "Executive Search Firm" — Active mandates listed on portals of firms like Michael Page India, Page Executive, Korn Ferry, Spencer Stuart, Egon Zehnder, Russell Reynolds, Randstad India, ABC Consultants, Stanton Chase, Heidrick & Struggles, Native, Robert Walters. Use "Confidential" for blind mandates.
3. "Job Portal" — Active senior listings on LinkedIn Jobs, Naukri.com, IIMJobs, Foundit, Hirist, and Indeed India.

TARGET PARAMETERS:
- Roles: ${roleClause}
- Location: ${locationClause}
${extraKeywords ? `- Additional keywords: ${extraKeywords}` : ''}

STRICT ANTI-HALLUCINATION RULES:
1. ONLY include REAL job listings actually returned by Google Search in this turn.
2. NEVER invent URLs, company names, compensation numbers, or dates.
3. For applicationUrl, use the EXACT real URL from the Google Search result.
4. For datePosted, use exact YYYY-MM-DD if clearly verified, or the verified relative timeframe shown (e.g., "2 days ago", "5 days ago", "1 week ago"). If undated on a live board, write "Active (Date Unlisted)".
5. Skip any role clearly older than 30 days (before ${cutoffIso}).
6. Deduplicate: if the same role appears on both a job portal and the company's career site, keep the "Company Website" listing.
7. Output a valid JSON array ONLY (no prose before or after).

JSON schema for each item:
{
  "jobTitle": "Exact title from the posting",
  "companyName": "Hiring organization name, or \\"Confidential\\" if blind search",
  "industry": "Sector e.g. Financial Services, Manufacturing, SaaS, Pharma, FMCG, Infrastructure, PE/VC",
  "location": "Specific Mumbai micro-market (BKC, Lower Parel, Nariman Point, Worli, Andheri East, Powai, Goregaon, Malad, Navi Mumbai, Thane) or \\"Mumbai (Unspecified)\\"",
  "sourceType": "Company Website" | "Executive Search Firm" | "Job Portal",
  "sourceFirmName": "Specific platform or firm e.g. Michael Page India, IIMJobs, Adani Careers, LinkedIn",
  "datePosted": "YYYY-MM-DD or verified relative timeframe e.g. 3 days ago",
  "experienceCompensation": "Min years experience and CTC if disclosed, else e.g. 12-15 years · Not Disclosed",
  "keyRequirements": [
    "Mandatory qualification bullet (e.g., CA, CPA, MBA Finance)",
    "Strategic experience bullet (e.g., IPO readiness, M&A, fundraising, FP&A, Ind-AS/IFRS, ERP)",
    "Preferred industry background bullet"
  ],
  "applicationUrl": "Exact verified https URL from Google Search results",
  "isStandout": false,
  "standoutReason": "One crisp sentence if this is a standout senior mandate, else empty string"
}`;

  let interaction;
  try {
    interaction = await createGroundedSearchWithFallback(ai, prompt);
  } catch (err) {
    if (isQuotaOrRateLimitError(err)) {
      const rateErr = new Error(
        'Gemini API quota or rate limit (429) has been reached for the current API key. Wait for the quota to reset or update your billing-enabled GEMINI_API_KEY in Settings > Secrets (or your hosting environment variables).'
      ) as Error & { status?: number; rateLimited?: boolean };
      rateErr.status = 429;
      rateErr.rateLimited = true;
      throw rateErr;
    }
    if (isAuthKeyError(err)) {
      const keyErr = new Error(
        'Gemini API key was rejected or lacks permission. Please verify GEMINI_API_KEY in Settings > Secrets.'
      ) as Error & { status?: number };
      keyErr.status = 403;
      throw keyErr;
    }
    throw err;
  }

  const citations = extractCitations(
    interaction as unknown as { steps?: Array<Record<string, unknown>> },
    'Job Portal'
  );
  const items = extractJsonArray(interaction.output_text ?? '');
  const warnings: string[] = [];

  if (items.length === 0) {
    warnings.push(
      'The live search returned citations but no structured job array. Try broadening the role focus or Mumbai micro-market.'
    );
  }

  const normalized: FinanceRole[] = [];
  for (let i = 0; i < items.length; i++) {
    const raw = items[i] as Record<string, unknown>;
    const jobTitle = typeof raw.jobTitle === 'string' ? raw.jobTitle.trim() : '';
    const companyName = typeof raw.companyName === 'string' ? raw.companyName.trim() : 'Confidential';
    const rawUrl = typeof raw.applicationUrl === 'string' ? sanitizeHttpUrl(raw.applicationUrl) : '';
    if (!jobTitle) continue;

    let verifiedUrl = rawUrl;
    let citationTitle: string | undefined;
    if (!verifiedUrl && citations.length > 0) {
      const match = citations.find((c) => {
        const t = (c.title || '').toLowerCase();
        return (
          (companyName !== 'Confidential' && t.includes(companyName.toLowerCase())) ||
          t.includes(jobTitle.toLowerCase().split(' ')[0])
        );
      });
      if (match) {
        verifiedUrl = match.url;
        citationTitle = match.title;
      }
    } else if (verifiedUrl) {
      const match = citations.find((c) => c.url === verifiedUrl);
      if (match) citationTitle = match.title;
    }

    if (!verifiedUrl) continue;

    const resolvedUrl = await resolveRedirectUrl(verifiedUrl);
    const inferredFallback = inferSourceTypeFromUrl(resolvedUrl, 'Job Portal');
    const sourceType = normalizeSourceType(raw.sourceType, inferredFallback);

    const keyRequirements = Array.isArray(raw.keyRequirements)
      ? raw.keyRequirements
          .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
          .map((b) => b.trim())
          .slice(0, 4)
      : typeof raw.keyRequirements === 'string'
        ? raw.keyRequirements
            .split(/\n|•|-/)
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 4)
        : [];

    const datePostedRaw =
      typeof raw.datePosted === 'string' ? raw.datePosted.trim() : 'Active (Date Unlisted)';
    const dateVerified =
      /^\d{4}-\d{2}-\d{2}$/.test(datePostedRaw) ||
      /today|yesterday|\d+\s*(day|week|hour)s?\s*ago/i.test(datePostedRaw);

    normalized.push({
      id: `${sourceType.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}-${i}`,
      jobTitle,
      companyName: companyName || 'Confidential',
      industry:
        typeof raw.industry === 'string' && raw.industry.trim()
          ? raw.industry.trim()
          : 'Financial Services / Corporate',
      location:
        typeof raw.location === 'string' && raw.location.trim()
          ? raw.location.trim()
          : 'Mumbai (Unspecified)',
      sourceType,
      sourceFirmName:
        typeof raw.sourceFirmName === 'string' && raw.sourceFirmName.trim()
          ? raw.sourceFirmName.trim()
          : sourceType,
      datePosted: datePostedRaw,
      experienceCompensation:
        typeof raw.experienceCompensation === 'string' && raw.experienceCompensation.trim()
          ? raw.experienceCompensation.trim()
          : 'Not Disclosed',
      keyRequirements:
        keyRequirements.length > 0
          ? keyRequirements
          : ['Senior finance leadership qualification required (CA / CPA / MBA Finance)'],
      applicationUrl: resolvedUrl,
      citationTitle,
      isStandout: Boolean(raw.isStandout),
      standoutReason: typeof raw.standoutReason === 'string' ? raw.standoutReason.trim() : '',
      dateVerified,
    });
  }

  const { roles: dedupedRoles, deduplicatedCount } = deduplicateRoles(normalized);
  const topStandouts = selectTopStandouts(dedupedRoles);
  const standoutIds = new Set(topStandouts.map((s) => s.id));
  const enrichedRoles = dedupedRoles.map((r) => ({
    ...r,
    isStandout: standoutIds.has(r.id) ? true : r.isStandout,
  }));

  const payload: ResearchResponse = {
    roles: enrichedRoles,
    summary: {
      total: enrichedRoles.length,
      companyWebsite: enrichedRoles.filter((r) => r.sourceType === 'Company Website').length,
      executiveSearchFirm: enrichedRoles.filter((r) => r.sourceType === 'Executive Search Firm')
        .length,
      jobPortal: enrichedRoles.filter((r) => r.sourceType === 'Job Portal').length,
      deduplicatedCount,
    },
    topStandouts,
    groundedSources: Array.from(new Map(citations.map((c) => [c.url, c])).values()),
    searchedAt: new Date().toISOString(),
    dateWindowStart: cutoffIso,
    dateWindowEnd: todayIso,
    warnings,
  };

  if (enrichedRoles.length > 0) {
    searchCache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      payload,
    });
  }

  return payload;
}
