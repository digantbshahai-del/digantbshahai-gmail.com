import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import type {
  FinanceRole,
  GroundedSource,
  ResearchResponse,
  SourceType,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const SOURCE_PRIORITY: Record<SourceType, number> = {
  'Company Website': 3,
  'Executive Search Firm': 2,
  'Job Portal': 1,
};

const VALID_SOURCE_TYPES: SourceType[] = [
  'Company Website',
  'Executive Search Firm',
  'Job Portal',
];

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function getDateDaysAgoIso(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function getDefaultSheetTitle(): string {
  const now = new Date();
  const monthYear = now.toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return `Mumbai Senior Finance Roles - ${monthYear}`;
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
  if (lower.includes('portal') || lower.includes('linkedin') || lower.includes('naukri') || lower.includes('iimjobs')) {
    return 'Job Portal';
  }
  return VALID_SOURCE_TYPES.includes(raw as SourceType) ? (raw as SourceType) : fallback;
}

function sanitizeHttpUrl(raw: string | undefined): string {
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

function escapeFormulaString(value: string): string {
  return value.replace(/"/g, '""');
}

function escapeSheetValue(value: string): string {
  const trimmed = value.trim();
  // Prevent accidental formula injection on untrusted text cells
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

function extractJsonArray(text: string): unknown[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  // Strip optional markdown code fences
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    const parsed = JSON.parse(candidate);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { roles?: unknown[] }).roles)) {
      return (parsed as { roles: unknown[] }).roles;
    }
  } catch {
    // Fallback: slice outermost JSON array brackets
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

function extractCitations(interaction: { steps?: Array<Record<string, unknown>> }, sourceType: SourceType): GroundedSource[] {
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
    const timer = setTimeout(() => controller.abort(), 3500);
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
    // Keep original valid redirect URL if HEAD times out or blocks bots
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

function deduplicateRoles(roles: FinanceRole[]): { roles: FinanceRole[]; deduplicatedCount: number } {
  const byKey = new Map<string, FinanceRole>();
  let deduplicatedCount = 0;

  // Also deduplicate exact URLs
  const byUrl = new Map<string, string>();

  for (const role of roles) {
    const companyNorm = normalizeForDedup(role.companyName);
    const titleNorm = normalizeForDedup(role.jobTitle);
    const isConfidential = !companyNorm || companyNorm === 'confidential' || companyNorm === 'undisclosed';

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

async function runCategorySearch(params: {
  sourceType: SourceType;
  roleFocus: string;
  microMarket: string;
  extraKeywords: string;
  todayIso: string;
  cutoffIso: string;
}): Promise<{ roles: FinanceRole[]; citations: GroundedSource[]; warning?: string }> {
  const { sourceType, roleFocus, microMarket, extraKeywords, todayIso, cutoffIso } = params;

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
  const rawText = interaction.output_text ?? '';
  const items = extractJsonArray(rawText);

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

    // Cross-reference with actual grounded citation URLs if rawUrl is missing or not valid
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

    const datePostedRaw = typeof raw.datePosted === 'string' ? raw.datePosted.trim() : 'Active (Date Unlisted)';
    const dateVerified =
      /^\d{4}-\d{2}-\d{2}$/.test(datePostedRaw) ||
      /today|yesterday|\d+\s*(day|week|hour)s?\s*ago/i.test(datePostedRaw);

    normalized.push({
      id: `${sourceType.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}-${i}`,
      jobTitle,
      companyName: companyName || 'Confidential',
      industry: typeof raw.industry === 'string' && raw.industry.trim() ? raw.industry.trim() : 'Financial Services / Corporate',
      location: typeof raw.location === 'string' && raw.location.trim() ? raw.location.trim() : 'Mumbai (Unspecified)',
      sourceType: normalizeSourceType(raw.sourceType, sourceType),
      sourceFirmName: typeof raw.sourceFirmName === 'string' && raw.sourceFirmName.trim() ? raw.sourceFirmName.trim() : sourceType,
      datePosted: datePostedRaw,
      experienceCompensation:
        typeof raw.experienceCompensation === 'string' && raw.experienceCompensation.trim()
          ? raw.experienceCompensation.trim()
          : 'Not Disclosed',
      keyRequirements: keyRequirements.length > 0 ? keyRequirements : ['Senior finance leadership qualification required (CA / CPA / MBA Finance)'],
      applicationUrl: resolvedUrl,
      citationTitle,
      isStandout: Boolean(raw.isStandout),
      standoutReason: typeof raw.standoutReason === 'string' ? raw.standoutReason.trim() : '',
      dateVerified,
    });
  }

  return { roles: normalized, citations };
}

function selectTopStandouts(roles: FinanceRole[]): FinanceRole[] {
  if (roles.length === 0) return [];
  const scored = roles.map((role) => {
    let score = 0;
    if (role.isStandout) score += 4;
    if (role.sourceType === 'Company Website') score += 3;
    else if (role.sourceType === 'Executive Search Firm') score += 2;
    if (/\b(cfo|chief financial officer)\b/i.test(role.jobTitle)) score += 3;
    else if (/\b(head of finance|finance director|vp|svp|group controller)\b/i.test(role.jobTitle)) score += 2;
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

async function createAndFormatSpreadsheet(params: {
  accessToken: string;
  title: string;
  roles: FinanceRole[];
}): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  rowCount: number;
  summary: { companyWebsite: number; executiveSearchFirm: number; jobPortal: number };
}> {
  const { accessToken, title, roles } = params;
  const authHeader = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
  };

  // 1. Create spreadsheet with two explicit sheets so tab titles are guaranteed
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: authHeader,
    body: JSON.stringify({
      properties: {
        title: title.trim() || getDefaultSheetTitle(),
        locale: 'en_IN',
      },
      sheets: [
        {
          properties: {
            title: 'Senior Finance Roles',
            index: 0,
            gridProperties: {
              rowCount: Math.max(roles.length + 10, 40),
              columnCount: 10,
              frozenRowCount: 1,
            },
          },
        },
        {
          properties: {
            title: 'Source Summary',
            index: 1,
            gridProperties: {
              rowCount: 20,
              columnCount: 4,
              frozenRowCount: 1,
            },
          },
        },
      ],
    }),
  });

  if (!createRes.ok) {
    const errText = await createRes.text();
    const err = new Error(`Google Sheets creation failed (${createRes.status}): ${errText}`);
    (err as Error & { status?: number }).status = createRes.status;
    throw err;
  }

  const created = (await createRes.json()) as {
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  };

  const spreadsheetId = created.spreadsheetId;
  const spreadsheetUrl = created.spreadsheetUrl;
  const mainSheet = created.sheets?.[0]?.properties;
  const summarySheet = created.sheets?.[1]?.properties;
  const mainSheetId = mainSheet?.sheetId ?? 0;
  const mainSheetTitle = mainSheet?.title ?? 'Senior Finance Roles';
  const summarySheetId = summarySheet?.sheetId ?? 1;
  const summarySheetTitle = summarySheet?.title ?? 'Source Summary';

  // 2. Build exact 10-column rows
  const headers = [
    'Job Title',
    'Company Name',
    'Industry / Sector',
    'Specific Location',
    'Source Type',
    'Source / Firm Name',
    'Date Posted',
    'Experience / Compensation',
    'Key Requirements Summary',
    'Direct Application URL',
  ];

  const dataRows = roles.map((role) => {
    const bullets = role.keyRequirements.map((req) => `• ${req.replace(/^•\s*/, '')}`).join('\n');
    const cleanUrl = sanitizeHttpUrl(role.applicationUrl);
    const linkFormula = cleanUrl
      ? `=HYPERLINK("${escapeFormulaString(cleanUrl)}", "Apply Here")`
      : 'Not Available';

    return [
      escapeSheetValue(role.jobTitle),
      escapeSheetValue(role.companyName),
      escapeSheetValue(role.industry),
      escapeSheetValue(role.location),
      escapeSheetValue(role.sourceType),
      escapeSheetValue(role.sourceFirmName),
      escapeSheetValue(role.datePosted),
      escapeSheetValue(role.experienceCompensation),
      escapeSheetValue(bullets),
      linkFormula,
    ];
  });

  const mainRange = `'${mainSheetTitle}'!A1:J${dataRows.length + 1}`;
  const valuesRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(mainRange)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: authHeader,
      body: JSON.stringify({
        values: [headers, ...dataRows],
      }),
    }
  );

  if (!valuesRes.ok) {
    const errText = await valuesRes.text();
    const err = new Error(`Failed writing job rows (${valuesRes.status}): ${errText}`);
    (err as Error & { status?: number }).status = valuesRes.status;
    throw err;
  }

  // Write live Source Summary tab with COUNTIF formulas
  const summaryRows = [
    ['Source Type', 'Verified Roles Found', 'Share of Total', 'Priority Rule'],
    [
      'Company Website',
      `=COUNTIF('${mainSheetTitle}'!E2:E${dataRows.length + 1}, "Company Website")`,
      `=IF(B5>0, B2/B5, 0)`,
      'Primary (preferred on dedup)',
    ],
    [
      'Executive Search Firm',
      `=COUNTIF('${mainSheetTitle}'!E2:E${dataRows.length + 1}, "Executive Search Firm")`,
      `=IF(B5>0, B3/B5, 0)`,
      'Secondary',
    ],
    [
      'Job Portal',
      `=COUNTIF('${mainSheetTitle}'!E2:E${dataRows.length + 1}, "Job Portal")`,
      `=IF(B5>0, B4/B5, 0)`,
      'Tertiary',
    ],
    ['Total Verified Roles', '=SUM(B2:B4)', '=IF(B5>0, SUM(C2:C4), 0)', `Generated ${getTodayIso()}`],
  ];

  const summaryRange = `'${summarySheetTitle}'!A1:D5`;
  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(summaryRange)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: authHeader,
      body: JSON.stringify({ values: summaryRows }),
    }
  );

  // 3. Apply formatting: bold dark navy frozen header, text wrap, borders, alternating rows, link style, calibrated widths
  const columnWidths = [240, 190, 165, 160, 165, 175, 125, 195, 420, 130];
  const requests: Array<Record<string, unknown>> = [
    // Bold dark header row (A1:J1)
    {
      repeatCell: {
        range: { sheetId: mainSheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 10 },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.059, green: 0.09, blue: 0.165 }, // #0F172A
            textFormat: {
              foregroundColor: { red: 1, green: 1, blue: 1 },
              bold: true,
              fontFamily: 'DM Sans',
              fontSize: 10,
            },
            horizontalAlignment: 'LEFT',
            verticalAlignment: 'MIDDLE',
            wrapStrategy: 'WRAP',
            padding: { top: 8, bottom: 8, left: 10, right: 10 },
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy,padding)',
      },
    },
    // Header row height
    {
      updateDimensionProperties: {
        range: { sheetId: mainSheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1 },
        properties: { pixelSize: 40 },
        fields: 'pixelSize',
      },
    },
    // Wrap text + top align on all data rows
    {
      repeatCell: {
        range: {
          sheetId: mainSheetId,
          startRowIndex: 1,
          endRowIndex: dataRows.length + 1,
          startColumnIndex: 0,
          endColumnIndex: 10,
        },
        cell: {
          userEnteredFormat: {
            wrapStrategy: 'WRAP',
            verticalAlignment: 'TOP',
            textFormat: {
              fontFamily: 'DM Sans',
              fontSize: 10,
              foregroundColor: { red: 0.059, green: 0.09, blue: 0.165 },
            },
            padding: { top: 8, bottom: 8, left: 10, right: 10 },
          },
        },
        fields: 'userEnteredFormat(wrapStrategy,verticalAlignment,textFormat,padding)',
      },
    },
    // Column J Apply Here link formatting
    {
      repeatCell: {
        range: {
          sheetId: mainSheetId,
          startRowIndex: 1,
          endRowIndex: dataRows.length + 1,
          startColumnIndex: 9,
          endColumnIndex: 10,
        },
        cell: {
          userEnteredFormat: {
            horizontalAlignment: 'CENTER',
            textFormat: {
              fontFamily: 'DM Sans',
              fontSize: 10,
              bold: true,
              foregroundColor: { red: 0.118, green: 0.227, blue: 0.541 }, // #1E3A8A
              underline: true,
            },
          },
        },
        fields: 'userEnteredFormat(horizontalAlignment,textFormat)',
      },
    },
    // Basic Filter on table
    {
      setBasicFilter: {
        filter: {
          range: {
            sheetId: mainSheetId,
            startRowIndex: 0,
            endRowIndex: dataRows.length + 1,
            startColumnIndex: 0,
            endColumnIndex: 10,
          },
        },
      },
    },
    // Subtle hairline borders
    {
      updateBorders: {
        range: {
          sheetId: mainSheetId,
          startRowIndex: 0,
          endRowIndex: dataRows.length + 1,
          startColumnIndex: 0,
          endColumnIndex: 10,
        },
        top: { style: 'SOLID', color: { red: 0.886, green: 0.91, blue: 0.941 } },
        bottom: { style: 'SOLID', color: { red: 0.886, green: 0.91, blue: 0.941 } },
        innerHorizontal: { style: 'SOLID', color: { red: 0.886, green: 0.91, blue: 0.941 } },
        innerVertical: { style: 'SOLID', color: { red: 0.945, green: 0.961, blue: 0.976 } },
        left: { style: 'SOLID', color: { red: 0.886, green: 0.91, blue: 0.941 } },
        right: { style: 'SOLID', color: { red: 0.886, green: 0.91, blue: 0.941 } },
      },
    },
    // Summary tab header formatting
    {
      repeatCell: {
        range: { sheetId: summarySheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 4 },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.059, green: 0.09, blue: 0.165 },
            textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true, fontFamily: 'DM Sans', fontSize: 10 },
            verticalAlignment: 'MIDDLE',
            padding: { top: 8, bottom: 8, left: 10, right: 10 },
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat,verticalAlignment,padding)',
      },
    },
    // Percentage format for Share column in Summary tab
    {
      repeatCell: {
        range: { sheetId: summarySheetId, startRowIndex: 1, endRowIndex: 5, startColumnIndex: 2, endColumnIndex: 3 },
        cell: {
          userEnteredFormat: {
            numberFormat: { type: 'PERCENT', pattern: '0.0%' },
          },
        },
        fields: 'userEnteredFormat.numberFormat',
      },
    },
    // Bold total row in Summary tab
    {
      repeatCell: {
        range: { sheetId: summarySheetId, startRowIndex: 4, endRowIndex: 5, startColumnIndex: 0, endColumnIndex: 4 },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.945, green: 0.961, blue: 0.976 },
            textFormat: { bold: true },
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat.bold)',
      },
    },
    // Summary tab column widths
    ...[210, 160, 130, 220].map((pixelSize, index) => ({
      updateDimensionProperties: {
        range: { sheetId: summarySheetId, dimension: 'COLUMNS', startIndex: index, endIndex: index + 1 },
        properties: { pixelSize },
        fields: 'pixelSize',
      },
    })),
    // Main tab column widths
    ...columnWidths.map((pixelSize, index) => ({
      updateDimensionProperties: {
        range: { sheetId: mainSheetId, dimension: 'COLUMNS', startIndex: index, endIndex: index + 1 },
        properties: { pixelSize },
        fields: 'pixelSize',
      },
    })),
  ];

  // Subtle alternating row shading on main sheet
  for (let i = 0; i < dataRows.length; i++) {
    if (i % 2 === 1) {
      requests.push({
        repeatCell: {
          range: {
            sheetId: mainSheetId,
            startRowIndex: i + 1,
            endRowIndex: i + 2,
            startColumnIndex: 0,
            endColumnIndex: 10,
          },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 0.973, green: 0.98, blue: 0.988 }, // #F8FAFC
            },
          },
          fields: 'userEnteredFormat.backgroundColor',
        },
      });
    }
  }

  await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    headers: authHeader,
    body: JSON.stringify({ requests }),
  });

  const companyWebsite = roles.filter((r) => r.sourceType === 'Company Website').length;
  const executiveSearchFirm = roles.filter((r) => r.sourceType === 'Executive Search Firm').length;
  const jobPortal = roles.filter((r) => r.sourceType === 'Job Portal').length;

  return {
    spreadsheetId,
    spreadsheetUrl,
    title: created.properties?.title || title,
    rowCount: roles.length,
    summary: { companyWebsite, executiveSearchFirm, jobPortal },
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, today: getTodayIso() });
  });

  // Live 3-source grounded web research endpoint
  app.post('/api/research/search', async (req, res) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'GEMINI_API_KEY is not configured. Check your Settings > Secrets panel.',
      });
      return;
    }

    const roleFocus =
      typeof req.body?.roleFocus === 'string' && req.body.roleFocus.trim()
        ? req.body.roleFocus.trim()
        : 'All Senior Finance';
    const microMarket =
      typeof req.body?.microMarket === 'string' && req.body.microMarket.trim()
        ? req.body.microMarket.trim()
        : 'All Mumbai MMR';
    const extraKeywords =
      typeof req.body?.extraKeywords === 'string' ? req.body.extraKeywords.trim().slice(0, 120) : '';

    const todayIso = getTodayIso();
    const cutoffIso = getDateDaysAgoIso(30);

    try {
      const results = await Promise.allSettled(
        VALID_SOURCE_TYPES.map((sourceType) =>
          runCategorySearch({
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
        res.status(502).json({
          error: `Live search failed across all sources. ${warnings.join(' | ')}`,
        });
        return;
      }

      const { roles: dedupedRoles, deduplicatedCount } = deduplicateRoles(allRoles);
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
          executiveSearchFirm: enrichedRoles.filter((r) => r.sourceType === 'Executive Search Firm').length,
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

      res.json(payload);
    } catch (err) {
      console.error('Research search error:', err);
      const message = err instanceof Error ? err.message : 'Unexpected server error during research search.';
      res.status(500).json({ error: message });
    }
  });

  // Create and populate formatted Google Sheet using user's OAuth Bearer token
  app.post('/api/research/export-sheet', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Google sign-in token. Please sign in again.' });
      return;
    }
    const accessToken = authHeader.slice(7).trim();
    if (!accessToken) {
      res.status(401).json({ error: 'Empty access token. Please sign in again.' });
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
      const status = (err as Error & { status?: number }).status || 500;
      const message = err instanceof Error ? err.message : 'Failed to create Google Sheet.';
      res.status(status === 401 ? 401 : status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  // List spreadsheets created by this app from user's Google Drive (drive.file)
  app.get('/api/research/sheets', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const accessToken = authHeader.slice(7).trim();

    try {
      const q = encodeURIComponent(
        "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false"
      );
      const fields = encodeURIComponent('files(id,name,webViewLink,createdTime,modifiedTime)');
      const driveRes = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${q}&fields=${fields}&orderBy=modifiedTime%20desc&pageSize=25`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );

      if (!driveRes.ok) {
        const errText = await driveRes.text();
        res.status(driveRes.status === 401 ? 401 : 502).json({
          error: `Google Drive lookup failed (${driveRes.status}): ${errText}`,
        });
        return;
      }

      const data = (await driveRes.json()) as { files?: unknown[] };
      res.json({ files: data.files ?? [] });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load saved sheets.';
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
