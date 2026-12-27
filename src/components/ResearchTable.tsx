import { Fragment, useState } from 'react';
import {
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Trash2,
} from 'lucide-react';
import type { FinanceRole } from '../types';

export type SortField =
  | 'jobTitle'
  | 'companyName'
  | 'location'
  | 'sourceType'
  | 'datePosted';

interface ResearchTableProps {
  roles: FinanceRole[];
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: () => void;
  onRemoveRole: (id: string) => void;
  sortField: SortField;
  sortAsc: boolean;
  onSort: (field: SortField) => void;
}

export function ResearchTable({
  roles,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  onRemoveRole,
  sortField,
  sortAsc,
  onSort,
}: ResearchTableProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const allSelected = roles.length > 0 && roles.every((r) => selectedIds.has(r.id));

  const renderSortHeader = (label: string, field: SortField, widthClass?: string) => (
    <th
      scope="col"
      className={`px-3 py-2.5 text-left text-xs font-medium text-[#475569] whitespace-nowrap select-none ${widthClass ?? ''}`}
    >
      <button
        type="button"
        onClick={() => onSort(field)}
        className="inline-flex items-center gap-1 hover:text-[#0F172A] transition-colors"
      >
        <span>{label}</span>
        <ArrowUpDown
          className={`w-3 h-3 ${
            sortField === field ? 'text-[#0F172A]' : 'text-[#94A3B8]'
          }`}
        />
        <span className="sr-only">
          {sortField === field ? (sortAsc ? 'ascending' : 'descending') : ''}
        </span>
      </button>
    </th>
  );

  return (
    <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1220px] border-collapse text-sm">
          <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0]">
            <tr>
              <th scope="col" className="w-10 px-3 py-2.5 text-center">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={onToggleSelectAll}
                  aria-label="Select all visible roles"
                  className="w-3.5 h-3.5 rounded border-[#CBD5E1] text-[#0F172A] focus:ring-[#1E3A8A]"
                />
              </th>
              <th scope="col" className="w-8 px-1 py-2.5" aria-label="Expand details" />
              {renderSortHeader('Job Title', 'jobTitle', 'min-w-[210px]')}
              {renderSortHeader('Company', 'companyName', 'min-w-[155px]')}
              <th
                scope="col"
                className="px-3 py-2.5 text-left text-xs font-medium text-[#475569] whitespace-nowrap min-w-[135px]"
              >
                Industry
              </th>
              {renderSortHeader('Location', 'location', 'min-w-[125px]')}
              {renderSortHeader('Source Type', 'sourceType', 'min-w-[145px]')}
              <th
                scope="col"
                className="px-3 py-2.5 text-left text-xs font-medium text-[#475569] whitespace-nowrap min-w-[135px]"
              >
                Source / Firm
              </th>
              {renderSortHeader('Date Posted', 'datePosted', 'min-w-[115px]')}
              <th
                scope="col"
                className="px-3 py-2.5 text-left text-xs font-medium text-[#475569] whitespace-nowrap min-w-[165px]"
              >
                Exp. / Comp.
              </th>
              <th
                scope="col"
                className="px-3 py-2.5 text-right text-xs font-medium text-[#475569] whitespace-nowrap w-[125px]"
              >
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F5F9]">
            {roles.map((role) => {
              const isExpanded = expandedId === role.id;
              const isSelected = selectedIds.has(role.id);

              return (
                <Fragment key={role.id}>
                  <tr
                    className={`transition-colors ${
                      isSelected ? 'bg-[#F8FAFC]/80 hover:bg-[#F1F5F9]/70' : 'hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <td className="px-3 py-3 text-center align-top">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelect(role.id)}
                        aria-label={`Select ${role.jobTitle} at ${role.companyName}`}
                        className="w-3.5 h-3.5 mt-0.5 rounded border-[#CBD5E1] text-[#0F172A] focus:ring-[#1E3A8A]"
                      />
                    </td>
                    <td className="px-1 py-3 align-top">
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : role.id)}
                        className="p-0.5 text-[#64748B] hover:text-[#0F172A] rounded"
                        aria-expanded={isExpanded}
                        aria-label={isExpanded ? 'Hide requirements summary' : 'View requirements summary'}
                      >
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </button>
                    </td>
                    <td className="px-3 py-3 align-top">
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : role.id)}
                        className="text-left font-medium text-[#0F172A] hover:text-[#1E3A8A] transition-colors leading-snug"
                      >
                        {role.jobTitle}
                      </button>
                      {role.isStandout && (
                        <p className="mt-0.5 text-[11px] font-medium text-[#1E3A8A]">
                          Standout mandate
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top text-[#334155]">
                      {role.companyName}
                    </td>
                    <td className="px-3 py-3 align-top text-[#475569] text-xs leading-snug">
                      {role.industry}
                    </td>
                    <td className="px-3 py-3 align-top text-[#334155] text-xs whitespace-nowrap">
                      {role.location}
                    </td>
                    <td className="px-3 py-3 align-top text-xs whitespace-nowrap">
                      <span
                        className={
                          role.sourceType === 'Company Website'
                            ? 'text-[#166534] font-medium'
                            : role.sourceType === 'Executive Search Firm'
                              ? 'text-[#1E3A8A] font-medium'
                              : 'text-[#475569]'
                        }
                      >
                        {role.sourceType}
                      </span>
                    </td>
                    <td className="px-3 py-3 align-top text-[#475569] text-xs leading-snug">
                      {role.sourceFirmName}
                    </td>
                    <td className="px-3 py-3 align-top font-mono text-xs text-[#334155] tabular-nums whitespace-nowrap">
                      {role.datePosted}
                    </td>
                    <td className="px-3 py-3 align-top text-xs text-[#475569] leading-snug tabular-nums">
                      {role.experienceCompensation}
                    </td>
                    <td className="px-3 py-3 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2.5">
                        <a
                          href={role.applicationUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#1E3A8A] hover:underline whitespace-nowrap"
                        >
                          <span>Apply</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <button
                          type="button"
                          onClick={() => onRemoveRole(role.id)}
                          className="p-1 text-[#94A3B8] hover:text-[#DC2626] transition-colors rounded"
                          aria-label={`Remove ${role.jobTitle}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>

                  {isExpanded && (
                    <tr className="bg-[#F8FAFC]">
                      <td colSpan={11} className="px-10 py-4 border-t border-[#E2E8F0]">
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                          <div className="lg:col-span-8">
                            <p className="text-xs font-medium text-[#334155] mb-2">
                              Key Requirements Summary (Column I)
                            </p>
                            <ul className="space-y-1.5 text-sm text-[#334155] list-disc pl-5">
                              {role.keyRequirements.map((req, idx) => (
                                <li key={idx} className="leading-relaxed">
                                  {req}
                                </li>
                              ))}
                            </ul>
                            {role.standoutReason && (
                              <p className="mt-3 text-xs text-[#1E3A8A]">
                                Mandate note: {role.standoutReason}
                              </p>
                            )}
                          </div>
                          <div className="lg:col-span-4 space-y-2 text-xs text-[#475569]">
                            <p className="font-medium text-[#334155]">Verification Details</p>
                            <p>
                              Direct URL:{' '}
                              <a
                                href={role.applicationUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[#1E3A8A] hover:underline break-all"
                              >
                                {role.applicationUrl}
                              </a>
                            </p>
                            {role.citationTitle && <p>Source title: {role.citationTitle}</p>}
                            {role.deduplicatedFrom && role.deduplicatedFrom.length > 0 && (
                              <p>
                                Deduplicated from: {role.deduplicatedFrom.join(', ')} (primary
                                listing retained)
                              </p>
                            )}
                            <p className="font-mono text-[#64748B]">
                              Sheet Formula: =HYPERLINK(&quot;...&quot;, &quot;Apply Here&quot;)
                            </p>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
