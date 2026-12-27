import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { AddRoleModal } from './components/AddRoleModal';
import { ExportExcelModal } from './components/ExportExcelModal';
import { ResearchTable, type SortField } from './components/ResearchTable';
import type {
  ExportedWorkbook,
  FinanceRole,
  GroundedSource,
  ResearchResponse,
  SourceType,
} from './types';

type ActiveView = 'research' | 'standouts' | 'exports' | 'sources';

const ROLE_FOCUS_OPTIONS = [
  'All Senior Finance',
  'Chief Financial Officer (CFO)',
  'Head of Finance / VP Finance',
  'Finance Director',
  'Financial Controller / Group Controller',
];

const MICRO_MARKETS = [
  'All Mumbai MMR',
  'BKC',
  'Lower Parel',
  'Nariman Point',
  'Worli',
  'Andheri East',
  'Powai',
  'Goregaon',
  'Malad',
  'Navi Mumbai',
  'Thane',
];

const SOURCE_FILTERS: Array<'All' | SourceType> = [
  'All',
  'Company Website',
  'Executive Search Firm',
  'Job Portal',
];

const EXPORTS_STORAGE_KEY = 'finexec_mumbai_excel_exports';

function getDefaultWorkbookTitle(): string {
  const now = new Date();
  const monthYear = now.toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
  });
  return `Mumbai Senior Finance Roles - ${monthYear}`;
}

function loadExportHistory(): ExportedWorkbook[] {
  try {
    const raw = window.localStorage.getItem(EXPORTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ExportedWorkbook[]) : [];
  } catch {
    return [];
  }
}

function persistExportHistory(items: ExportedWorkbook[]) {
  try {
    window.localStorage.setItem(EXPORTS_STORAGE_KEY, JSON.stringify(items.slice(0, 20)));
  } catch {
    // Ignore storage quota errors
  }
}

function downloadCsv(roles: FinanceRole[], title: string) {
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

  const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;

  const rows = roles.map((r) => [
    r.jobTitle,
    r.companyName,
    r.industry,
    r.location,
    r.sourceType,
    r.sourceFirmName,
    r.datePosted,
    r.experienceCompensation,
    r.keyRequirements.map((b) => `• ${b}`).join('\n'),
    r.applicationUrl,
  ]);

  const csvContent = [headers, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${title.replace(/[^a-zA-Z0-9\-_ ]/g, '').trim() || 'mumbai-finance-roles'}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('research');

  // Research controls
  const [roleFocus, setRoleFocus] = useState(ROLE_FOCUS_OPTIONS[0]);
  const [microMarket, setMicroMarket] = useState(MICRO_MARKETS[0]);
  const [sourceFilter, setSourceFilter] = useState<'All' | SourceType>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<SortField>('sourceType');
  const [sortAsc, setSortAsc] = useState(true);

  // Research results
  const [roles, setRoles] = useState<FinanceRole[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [groundedSources, setGroundedSources] = useState<GroundedSource[]>([]);
  const [topStandouts, setTopStandouts] = useState<FinanceRole[]>([]);
  const [deduplicatedCount, setDeduplicatedCount] = useState(0);
  const [dateWindow, setDateWindow] = useState<{ start: string; end: string } | null>(null);
  const [lastSearchedAt, setLastSearchedAt] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Excel export state
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastExport, setLastExport] = useState<ExportedWorkbook | null>(null);
  const [exportHistory, setExportHistory] = useState<ExportedWorkbook[]>(() =>
    loadExportHistory()
  );

  const [isAddRoleOpen, setIsAddRoleOpen] = useState(false);

  const defaultWorkbookTitle = useMemo(() => getDefaultWorkbookTitle(), []);

  const handleRunSearch = async () => {
    setIsSearching(true);
    setSearchError(null);
    setWarnings([]);
    try {
      const res = await fetch('/api/research/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roleFocus, microMarket }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 429 || data.rateLimited) {
          throw new Error(
            data.error ||
              'Search quota reached (429). Please check your billing plan in Settings > Secrets, or wait briefly and retry.'
          );
        }
        throw new Error(data.error || 'Live search failed. Please try again.');
      }
      const payload = data as ResearchResponse;
      setRoles(payload.roles);
      setSelectedIds(new Set(payload.roles.map((r) => r.id)));
      setGroundedSources(payload.groundedSources);
      setTopStandouts(payload.topStandouts);
      setDeduplicatedCount(payload.summary.deduplicatedCount);
      setDateWindow({ start: payload.dateWindowStart, end: payload.dateWindowEnd });
      setLastSearchedAt(payload.searchedAt);
      setWarnings(payload.warnings);
      setActiveView('research');
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Live search failed.');
    } finally {
      setIsSearching(false);
    }
  };

  const selectedRoles = useMemo(
    () => roles.filter((r) => selectedIds.has(r.id)),
    [roles, selectedIds]
  );

  const downloadExcelWorkbook = async (
    title: string,
    rolesToExport: FinanceRole[],
    recordInHistory = true
  ) => {
    setIsExporting(true);
    setExportError(null);
    try {
      const res = await fetch('/api/research/export-excel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, roles: rolesToExport }),
      });

      if (!res.ok) {
        let message = 'Failed to generate Excel workbook.';
        try {
          const errData = await res.json();
          if (errData?.error) message = errData.error;
        } catch {
          // Use default message
        }
        throw new Error(message);
      }

      const blob = await res.blob();
      const safeName = `${
        title.replace(/[^a-zA-Z0-9\-_ ]/g, '').trim() || defaultWorkbookTitle
      }.xlsx`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = safeName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      if (recordInHistory) {
        const record: ExportedWorkbook = {
          id: `xlsx-${Date.now()}`,
          title,
          filename: safeName,
          exportedAt: new Date().toISOString(),
          rowCount: rolesToExport.length,
          summary: {
            companyWebsite: rolesToExport.filter((r) => r.sourceType === 'Company Website').length,
            executiveSearchFirm: rolesToExport.filter(
              (r) => r.sourceType === 'Executive Search Firm'
            ).length,
            jobPortal: rolesToExport.filter((r) => r.sourceType === 'Job Portal').length,
          },
          roles: rolesToExport,
        };
        setLastExport(record);
        setExportHistory((prev) => {
          const next = [record, ...prev].slice(0, 20);
          persistExportHistory(next);
          return next;
        });
      }
      setIsExportModalOpen(false);
    } catch (err) {
      setIsExportModalOpen(false);
      setExportError(err instanceof Error ? err.message : 'Failed to generate Excel workbook.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleRemoveExportHistory = (id: string) => {
    setExportHistory((prev) => {
      const next = prev.filter((item) => item.id !== id);
      persistExportHistory(next);
      return next;
    });
  };

  const filteredAndSortedRoles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = roles.filter((r) => {
      if (sourceFilter !== 'All' && r.sourceType !== sourceFilter) return false;
      if (!q) return true;
      return (
        r.jobTitle.toLowerCase().includes(q) ||
        r.companyName.toLowerCase().includes(q) ||
        r.industry.toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q) ||
        r.sourceFirmName.toLowerCase().includes(q) ||
        r.keyRequirements.some((req) => req.toLowerCase().includes(q))
      );
    });

    const sourceRank: Record<SourceType, number> = {
      'Company Website': 1,
      'Executive Search Firm': 2,
      'Job Portal': 3,
    };

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'sourceType') {
        cmp = sourceRank[a.sourceType] - sourceRank[b.sourceType];
      } else {
        cmp = a[sortField].localeCompare(b[sortField]);
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [roles, sourceFilter, searchQuery, sortField, sortAsc]);

  const counts = useMemo(
    () => ({
      total: roles.length,
      companyWebsite: roles.filter((r) => r.sourceType === 'Company Website').length,
      executiveSearchFirm: roles.filter((r) => r.sourceType === 'Executive Search Firm').length,
      jobPortal: roles.filter((r) => r.sourceType === 'Job Portal').length,
    }),
    [roles]
  );

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleSelectAll = () => {
    const visibleIds = filteredAndSortedRoles.map((r) => r.id);
    const allChecked = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allChecked) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleRemoveRole = (id: string) => {
    setRoles((prev) => prev.filter((r) => r.id !== id));
    setTopStandouts((prev) => prev.filter((r) => r.id !== id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const handleAddRole = (role: FinanceRole) => {
    setRoles((prev) => [role, ...prev]);
    setSelectedIds((prev) => new Set([role.id, ...prev]));
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="w-full bg-white border-b border-[#E2E8F0] sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveView('research');
            }}
            className="font-display text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0"
          >
            FinExec Mumbai
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm">
            {(
              [
                ['research', 'Research Desk'],
                ['standouts', 'Standouts'],
                ['exports', 'Excel Exports'],
                ['sources', 'Sources'],
              ] as const
            ).map(([view, label]) => (
              <button
                key={view}
                type="button"
                onClick={() => setActiveView(view)}
                className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                  activeView === view
                    ? 'text-[#0F172A] font-semibold border-[#0F172A]'
                    : 'text-[#64748B] font-medium border-transparent hover:text-[#0F172A]'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => {
                setExportError(null);
                setIsExportModalOpen(true);
              }}
              disabled={selectedRoles.length === 0 || isExporting}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#166534] rounded-md hover:bg-[#14532D] transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export Excel</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-8 space-y-6">
        {/* Mobile nav bar */}
        <div className="flex md:hidden items-center gap-2 overflow-x-auto pb-1">
          {(
            [
              ['research', 'Research Desk'],
              ['standouts', 'Standouts'],
              ['exports', 'Excel Exports'],
              ['sources', 'Sources'],
            ] as const
          ).map(([view, label]) => (
            <button
              key={view}
              type="button"
              onClick={() => setActiveView(view)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                activeView === view
                  ? 'bg-[#0F172A] text-white'
                  : 'bg-white border border-[#E2E8F0] text-[#475569]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Workspace heading */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-[#E2E8F0]">
          <div>
            <p className="text-xs font-mono text-[#64748B]">
              {dateWindow
                ? `Verified Window: ${dateWindow.start} to ${dateWindow.end}`
                : 'Last 30 Days · Mumbai Metropolitan Region'}
              {lastSearchedAt ? ` · Updated ${new Date(lastSearchedAt).toLocaleTimeString()}` : ''}
            </p>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#0F172A]">
              {activeView === 'research' && 'Mumbai Senior Finance Research Desk'}
              {activeView === 'standouts' && 'Top 3 Standout Leadership Roles'}
              {activeView === 'exports' && 'Downloaded Excel Workbooks'}
              {activeView === 'sources' && 'Grounded Web Citations'}
            </h1>
          </div>
          <p className="text-xs text-[#64748B]">
            10-column Excel (.xlsx) workbook with live COUNTIF summary tab
          </p>
        </div>

        {/* Export success banner */}
        {lastExport && (
          <div className="bg-white border border-[#BBF7D0] rounded-lg px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-[#16A34A] mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-[#0F172A]">
                  Downloaded {lastExport.filename}
                </p>
                <p className="mt-0.5 text-xs text-[#475569] font-mono tabular-nums">
                  {lastExport.rowCount} roles exported · Company Website:{' '}
                  {lastExport.summary.companyWebsite} · Executive Search Firm:{' '}
                  {lastExport.summary.executiveSearchFirm} · Job Portal:{' '}
                  {lastExport.summary.jobPortal}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => downloadExcelWorkbook(lastExport.title, lastExport.roles, false)}
              disabled={isExporting}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#166534] rounded-md hover:bg-[#14532D] transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download again</span>
            </button>
          </div>
        )}

        {exportError && (
          <div
            role="alert"
            className="px-4 py-3 text-sm text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-md"
          >
            {exportError}
          </div>
        )}

        {/* KPI strip */}
        <div className="bg-white border border-[#E2E8F0] rounded-lg grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-[#E2E8F0]">
          <div className="px-5 py-4">
            <p className="text-xs text-[#64748B]">Verified Roles</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
              {counts.total}
            </p>
          </div>
          <div className="px-5 py-4">
            <p className="text-xs text-[#64748B]">Company Website</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-[#166534] tabular-nums">
              {counts.companyWebsite}
            </p>
          </div>
          <div className="px-5 py-4">
            <p className="text-xs text-[#64748B]">Executive Search Firm</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-[#1E3A8A] tabular-nums">
              {counts.executiveSearchFirm}
            </p>
          </div>
          <div className="px-5 py-4">
            <p className="text-xs text-[#64748B]">Job Portal</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-[#334155] tabular-nums">
              {counts.jobPortal}
            </p>
          </div>
          <div className="px-5 py-4 col-span-2 lg:col-span-1">
            <p className="text-xs text-[#64748B]">Selected / Deduplicated</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
              {selectedRoles.length}
              <span className="text-sm font-normal text-[#64748B]"> / {deduplicatedCount}</span>
            </p>
          </div>
        </div>

        {/* RESEARCH DESK VIEW */}
        {activeView === 'research' && (
          <div className="space-y-4">
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 space-y-3">
              <div className="flex flex-col xl:flex-row xl:items-center gap-3">
                <div className="flex flex-wrap items-center gap-3 flex-1">
                  <select
                    value={roleFocus}
                    onChange={(e) => setRoleFocus(e.target.value)}
                    aria-label="Target role focus"
                    className="px-3 py-2 text-xs font-medium text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
                  >
                    {ROLE_FOCUS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>

                  <select
                    value={microMarket}
                    onChange={(e) => setMicroMarket(e.target.value)}
                    aria-label="Mumbai micro-market"
                    className="px-3 py-2 text-xs font-medium text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
                  >
                    {MICRO_MARKETS.map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={handleRunSearch}
                    disabled={isSearching}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#1E3A8A] rounded-md hover:bg-[#1E40AF] transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSearching ? 'animate-spin' : ''}`} />
                    <span>{isSearching ? 'Searching 3 sources...' : 'Run 30-day search'}</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAddRoleOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#334155] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add role</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadCsv(selectedRoles, defaultWorkbookTitle)}
                    disabled={selectedRoles.length === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#334155] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] transition-colors disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download CSV</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-[#F1F5F9]">
                <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-md overflow-x-auto">
                  {SOURCE_FILTERS.map((filter) => (
                    <button
                      key={filter}
                      type="button"
                      onClick={() => setSourceFilter(filter)}
                      className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                        sourceFilter === filter
                          ? 'bg-white text-[#0F172A] shadow-sm'
                          : 'text-[#64748B] hover:text-[#0F172A]'
                      }`}
                    >
                      {filter}
                    </button>
                  ))}
                </div>

                <div className="relative w-full md:w-72">
                  <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter title, company, sector..."
                    className="w-full pl-9 pr-3 py-1.5 text-xs text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
                  />
                </div>
              </div>
            </div>

            {searchError && (
              <div
                role="alert"
                className="px-4 py-3.5 text-sm text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <p className="font-medium">Unable to complete live search</p>
                  <p className="text-xs text-[#991B1B]/90 leading-relaxed">{searchError}</p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={handleRunSearch}
                    disabled={isSearching}
                    className="px-3 py-1.5 text-xs font-semibold text-[#991B1B] bg-white border border-[#FCA5A5] rounded hover:bg-[#FEE2E2] transition-colors whitespace-nowrap"
                  >
                    Retry search
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddRoleOpen(true)}
                    className="text-xs font-medium text-[#991B1B] underline whitespace-nowrap"
                  >
                    Add role manually
                  </button>
                </div>
              </div>
            )}

            {warnings.length > 0 && (
              <div className="px-4 py-3 text-xs text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-md space-y-1">
                {warnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
              </div>
            )}

            {isSearching ? (
              <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
                <div className="px-5 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between text-xs text-[#475569]">
                  <span>
                    Searching Company Career Portals, Executive Search Firms, and Job Portals...
                  </span>
                  <span className="font-mono">Deduplicating & verifying links</span>
                </div>
                <div className="divide-y divide-[#F1F5F9]">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div key={idx} className="px-5 py-4 flex items-center gap-4 animate-pulse">
                      <div className="w-4 h-4 bg-[#E2E8F0] rounded" />
                      <div className="h-4 bg-[#E2E8F0] rounded w-1/4" />
                      <div className="h-4 bg-[#F1F5F9] rounded w-1/6" />
                      <div className="h-4 bg-[#F1F5F9] rounded w-1/6" />
                      <div className="h-4 bg-[#E2E8F0] rounded w-1/6" />
                      <div className="h-4 bg-[#F1F5F9] rounded flex-1" />
                    </div>
                  ))}
                </div>
              </div>
            ) : roles.length === 0 ? (
              <div className="bg-white border border-[#E2E8F0] rounded-lg px-6 py-16 text-center">
                <h2 className="font-display text-lg font-semibold text-[#0F172A]">
                  Search Mumbai senior finance openings
                </h2>
                <p className="mt-2 text-sm text-[#475569] max-w-xl mx-auto leading-relaxed">
                  Run three parallel live web searches across company career portals, executive
                  search firms, and job portals for CFO, Head of Finance, VP Finance, Finance
                  Director, and Financial Controller roles posted within the last 30 days. Export
                  results directly as a formatted Excel (.xlsx) workbook.
                </p>
                <div className="mt-6 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handleRunSearch}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F172A] rounded-md hover:bg-[#1E293B] transition-colors"
                  >
                    <Search className="w-4 h-4" />
                    <span>Run 30-day Mumbai search</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAddRoleOpen(true)}
                    className="px-4 py-2.5 text-sm font-medium text-[#334155] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F8FAFC] transition-colors"
                  >
                    Add role manually
                  </button>
                </div>
              </div>
            ) : filteredAndSortedRoles.length === 0 ? (
              <div className="bg-white border border-[#E2E8F0] rounded-lg px-6 py-12 text-center">
                <p className="text-sm text-[#475569]">No roles match the current filter criteria.</p>
                <button
                  type="button"
                  onClick={() => {
                    setSourceFilter('All');
                    setSearchQuery('');
                  }}
                  className="mt-3 text-xs font-medium text-[#1E3A8A] hover:underline"
                >
                  Clear filters
                </button>
              </div>
            ) : (
              <ResearchTable
                roles={filteredAndSortedRoles}
                selectedIds={selectedIds}
                onToggleSelect={handleToggleSelect}
                onToggleSelectAll={handleToggleSelectAll}
                onRemoveRole={handleRemoveRole}
                sortField={sortField}
                sortAsc={sortAsc}
                onSort={handleSort}
              />
            )}
          </div>
        )}

        {/* STANDOUTS VIEW */}
        {activeView === 'standouts' && (
          <div>
            {topStandouts.length === 0 ? (
              <div className="bg-white border border-[#E2E8F0] rounded-lg px-6 py-14 text-center">
                <p className="text-sm text-[#475569]">
                  Run a live Mumbai search first to surface the top 3 standout leadership mandates.
                </p>
                <button
                  type="button"
                  onClick={handleRunSearch}
                  disabled={isSearching}
                  className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-[#0F172A] rounded-md hover:bg-[#1E293B]"
                >
                  Run 30-day search
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {topStandouts.map((role, idx) => (
                  <article
                    key={role.id}
                    className="bg-white border border-[#E2E8F0] rounded-lg p-6 flex flex-col justify-between"
                  >
                    <div>
                      <p className="text-xs font-mono text-[#64748B]">
                        0{idx + 1}. {role.sourceType} · {role.datePosted}
                      </p>
                      <h2 className="mt-2 font-display text-lg font-semibold text-[#0F172A] leading-snug">
                        {role.jobTitle}
                      </h2>
                      <p className="mt-1 text-sm text-[#334155]">
                        {role.companyName} · {role.location}
                      </p>
                      <p className="mt-1 text-xs text-[#64748B] tabular-nums">
                        {role.industry} · {role.experienceCompensation}
                      </p>

                      {role.standoutReason && (
                        <p className="mt-4 text-xs leading-relaxed text-[#1E3A8A]">
                          {role.standoutReason}
                        </p>
                      )}

                      <ul className="mt-4 pt-4 border-t border-[#F1F5F9] space-y-1.5 text-xs text-[#475569] list-disc pl-4">
                        {role.keyRequirements.map((req, rIdx) => (
                          <li key={rIdx} className="leading-relaxed">
                            {req}
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-6 pt-4 border-t border-[#E2E8F0] flex items-center justify-between gap-3">
                      <span className="text-xs text-[#64748B] truncate">{role.sourceFirmName}</span>
                      <a
                        href={role.applicationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E3A8A] hover:underline whitespace-nowrap shrink-0"
                      >
                        <span>Apply Here</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* EXCEL EXPORTS HISTORY VIEW */}
        {activeView === 'exports' && (
          <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8F0]">
              <h2 className="font-display text-sm font-semibold text-[#0F172A]">
                Recent Excel (.xlsx) downloads on this device
              </h2>
              <p className="text-xs text-[#64748B]">
                Each saved entry keeps a snapshot so you can re-download the formatted workbook
                anytime.
              </p>
            </div>

            {exportHistory.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm text-[#475569]">No Excel workbooks exported yet.</p>
                <p className="mt-1 text-xs text-[#64748B]">
                  Run a search on the Research Desk and click &quot;Export Excel&quot; to download
                  your first report.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#F1F5F9]">
                {exportHistory.map((item) => (
                  <div
                    key={item.id}
                    className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F8FAFC] transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <FileSpreadsheet className="w-4 h-4 text-[#166534] mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#0F172A] truncate">
                          {item.filename}
                        </p>
                        <p className="text-xs font-mono text-[#64748B] tabular-nums">
                          {new Date(item.exportedAt).toLocaleString()} · {item.rowCount} roles ·
                          Company: {item.summary.companyWebsite} · Search:{' '}
                          {item.summary.executiveSearchFirm} · Portal: {item.summary.jobPortal}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => downloadExcelWorkbook(item.title, item.roles, false)}
                        disabled={isExporting}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#166534] hover:underline whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download .xlsx</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveExportHistory(item.id)}
                        className="p-1 text-[#94A3B8] hover:text-[#DC2626] transition-colors rounded"
                        aria-label={`Remove ${item.filename} from history`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* GROUNDED CITATIONS VIEW */}
        {activeView === 'sources' && (
          <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8F0]">
              <h2 className="font-display text-sm font-semibold text-[#0F172A]">
                Verified Google Search citations from this session
              </h2>
              <p className="text-xs text-[#64748B]">
                Direct source URLs returned during your latest 3-source search run.
              </p>
            </div>
            {groundedSources.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-[#475569]">
                No citations yet. Run a live search from the Research Desk.
              </div>
            ) : (
              <div className="divide-y divide-[#F1F5F9]">
                {groundedSources.map((src) => (
                  <div
                    key={src.url}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[#F8FAFC]"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0F172A] truncate">
                        {src.title || src.url}
                      </p>
                      <p className="text-xs text-[#64748B] truncate font-mono">
                        {src.sourceType} · {src.url}
                      </p>
                    </div>
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#1E3A8A] hover:underline whitespace-nowrap shrink-0"
                    >
                      <span>Visit</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      <ExportExcelModal
        isOpen={isExportModalOpen}
        defaultTitle={defaultWorkbookTitle}
        roles={selectedRoles}
        isExporting={isExporting}
        onClose={() => setIsExportModalOpen(false)}
        onConfirm={(title) => downloadExcelWorkbook(title, selectedRoles, true)}
      />

      <AddRoleModal
        isOpen={isAddRoleOpen}
        onClose={() => setIsAddRoleOpen(false)}
        onAdd={handleAddRole}
      />
    </div>
  );
}
