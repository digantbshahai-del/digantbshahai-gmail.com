export type SourceType =
  | 'Company Website'
  | 'Executive Search Firm'
  | 'Job Portal';

export interface FinanceRole {
  id: string;
  jobTitle: string;
  companyName: string;
  industry: string;
  location: string;
  sourceType: SourceType;
  sourceFirmName: string;
  datePosted: string;
  experienceCompensation: string;
  keyRequirements: string[];
  applicationUrl: string;
  citationTitle?: string;
  isStandout?: boolean;
  standoutReason?: string;
  deduplicatedFrom?: SourceType[];
  dateVerified?: boolean;
}

export interface GroundedSource {
  url: string;
  title?: string;
  sourceType: SourceType;
}

export interface SourceSummary {
  total: number;
  companyWebsite: number;
  executiveSearchFirm: number;
  jobPortal: number;
  deduplicatedCount: number;
}

export interface ResearchResponse {
  roles: FinanceRole[];
  summary: SourceSummary;
  topStandouts: FinanceRole[];
  groundedSources: GroundedSource[];
  searchedAt: string;
  dateWindowStart: string;
  dateWindowEnd: string;
  warnings: string[];
}

export interface ExportedWorkbook {
  id: string;
  title: string;
  filename: string;
  exportedAt: string;
  rowCount: number;
  summary: {
    companyWebsite: number;
    executiveSearchFirm: number;
    jobPortal: number;
  };
  roles: FinanceRole[];
}

export type ResearchSearchParams = {
  roleFocus: string;
  microMarket: string;
  extraKeywords?: string;
};
