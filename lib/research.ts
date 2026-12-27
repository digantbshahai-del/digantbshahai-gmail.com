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
  sourceType: SourceType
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
                  sourceType,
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

async function runCategorySearch(params: {
  ai: GoogleGenAI;
  sourceType: SourceType;
  roleFocus: string;
  microMarket: string;
  extraKeywords: string;
  todayIso: string;
  cutoffIso: string;
}): Promise<{ roles: FinanceRole[]; citations: GroundedSource[]; warning?: string }> {
  const { ai, sourceType, roleFocus, microMarket, extraKeywords, todayIso, cutoffIso } = params;

  const locationClause =
    microMarket === 'All Mumbai MMR'
      ? 'Mumbai Metropolitan Region (Mumbai, Navi Mumbai, Thane; prioritizing BKC, Lower Parel, Nariman Point, Worli, Andheri East, Powai, Goregaon, Malad)'
      : `${microMarket}, Mumbai Metropolitan Region`;

  const roleClause =
    roleFocus === 'All Senior Finance'
      ? 'CFO, Chief Financial Officer, Head of Finance, VP Finance, Finance Director, Financial Controller, Group Controller'
      : roleFocus;

  const sourceInstructions: Record<SourceType, string> = {
    'Company Website':
      'Search DIRECT company career portals of major corporates, conglomerates, banks/NBFCs, MNCs, and funded startups operating in Mumbai (e.g., Tata Group, Reliance, Mahindra, L&T, Adani, Godrej, JSW, HDFC Bank, ICICI Bank, Kotak, Axis, pharma, SaaS, FMCG). Only include listings hosted directly on employer career websites or ATS portals (Workday, SuccessFactors, Greenhouse, Lever, SmartRecruiters, etc.).',
    'Executive Search Firm':
      'Search active senior finance mandates on executive search and recruitment firm portals operating in Mumbai (e.g., Michael Page India, Page Executive, Korn Ferry, Spencer Stuart, Egon Zehnder, Russell Reynolds, Randstad India, ABC Consultants, Stanton Chase, Heidrick & Struggles, Native, Robert Walters, Antal). For blind/confidential mandates use "Confidential" as companyName.',
    'Job Portal':
      'Search active senior finance job postings in Mumbai on LinkedIn Jobs, Naukri.com (Executive/Senior), IIMJobs, Foundit, Hirist, and Indeed India. Focus on specific real job postings or active filtered role pages that show clear recent activity.',
  };

  const prompt = `You are an expert Executive Recruitment Research Agent specializing in senior finance leadership in Mumbai, India.
Today's date is ${todayIso}. The 30-day window is STRICTLY ${cutoffIso} to ${todayIso}.

TASK: Use Google Search right now to find active, verifiable senior finance openings for:
- Source category: ${sourceType}
- Target roles: ${roleClause}
- Location: ${locationClause}
${extraKeywords ? `- Additional keywords: ${extraKeywords}` : ''}

SOURCE FOCUS:
${sourceInstructions[sourceType]}

STRICT ANTI-HALLUCINATION RULES:
1. ONLY include REAL job listings actually returned by Google Search in this turn.
2. NEVER invent URLs, company names, compensation numbers, or dates.
3. For applicationUrl, use the EXACT real URL from the Google Search result.
4. For datePosted, use exact YYYY-MM-DD if clearly verified, or the verified relative timeframe shown on the listing (e.g., "2 days ago", "5 days ago", "1 week ago"). If no date is shown, only include if the posting is clearly active on a live board and write "Active (Date Unlisted)".
5. Skip any role clearly older than 30 days (before ${cutoffIso}).
6. Return 5 to 8 strong, distinct Mumbai roles as a JSON array ONLY (no prose before or after).

JSON object schema for each array item:
{
  "jobTitle": "Exact title from the posting",
  "companyName": "Hiring organization name, or \\"Confidential\\" if blind search",
  "industry": "Sector e.g. Financial Services, Manufacturing, SaaS, Pharma, FMCG, Infrastructure, Maritime/Logistics, PE/VC",
  "location": "Specific Mumbai micro-market (BKC, Lower Parel, Nariman Point, Worli, Andheri East, Powai, Goregaon, Malad, Navi Mumbai, Thane) or \\"Mumbai (Unspecified)\\"",
  "sourceType": "${sourceType}",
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
  "standoutReason": "One crisp sentence if this role is a standout senior mandate, else empty string"
}`;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: prompt,
    tools: [{ type: 'google_search' }],
    store: false,
  });

  const citations = extractCitations(
    interaction as unknown as { steps?: Array<Record<string, unknown>> },
    sourceType
  );
  const items = extractJsonArray(interaction.output_text ?? '');

  if (items.length === 0) {
    return {
      roles: [],
      citations,
      warning: `No structured openings extracted for ${sourceType}.`,
    };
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
      sourceType: normalizeSourceType(raw.sourceType, sourceType),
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

  return { roles: normalized, citations };
}

export async function executeResearchSearch(input: {
  roleFocus?: unknown;
  microMarket?: unknown;
  extraKeywords?: unknown;
}): Promise<ResearchResponse> {
  const ai = getAiClient();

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

  const todayIso = getTodayIso();
  const cutoffIso = getDateDaysAgoIso(30);

  const results = await Promise.allSettled(
    VALID_SOURCE_TYPES.map((sourceType) =>
      runCategorySearch({
        ai,
        sourceType,
        roleFocus,
        microMarket,
        extraKeywords,
        todayIso,
        cutoffIso,
      })
    )
  );

  const allRoles: FinanceRole[] = [];
  const allCitations: GroundedSource[] = [];
  const warnings: string[] = [];

  results.forEach((result, idx) => {
    const sourceName = VALID_SOURCE_TYPES[idx];
    if (result.status === 'fulfilled') {
      allRoles.push(...result.value.roles);
      allCitations.push(...result.value.citations);
      if (result.value.warning) warnings.push(result.value.warning);
    } else {
      const msg = result.reason instanceof Error ? result.reason.message : String(result.reason);
      warnings.push(`${sourceName} search failed: ${msg}`);
    }
  });

  if (allRoles.length === 0 && warnings.length === VALID_SOURCE_TYPES.length) {
    const err = new Error(`Live search failed across all sources. ${warnings.join(' | ')}`);
    (err as Error & { status?: number }).status = 502;
    throw err;
  }

  const { roles: dedupedRoles, deduplicatedCount } = deduplicateRoles(allRoles);
  const topStandouts = selectTopStandouts(dedupedRoles);
  const standoutIds = new Set(topStandouts.map((s) => s.id));
  const enrichedRoles = dedupedRoles.map((r) => ({
    ...r,
    isStandout: standoutIds.has(r.id) ? true : r.isStandout,
  }));

  return {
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
    groundedSources: Array.from(new Map(allCitations.map((c) => [c.url, c])).values()),
    searchedAt: new Date().toISOString(),
    dateWindowStart: cutoffIso,
    dateWindowEnd: todayIso,
    warnings,
  };
}
