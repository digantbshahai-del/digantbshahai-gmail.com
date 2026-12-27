import { useState } from 'react';
import { X, FileSpreadsheet } from 'lucide-react';
import type { FinanceRole } from '../types';

interface ExportSheetModalProps {
  isOpen: boolean;
  defaultTitle: string;
  roles: FinanceRole[];
  isExporting: boolean;
  onClose: () => void;
  onConfirm: (title: string) => void;
}

export function ExportSheetModal({
  isOpen,
  defaultTitle,
  roles,
  isExporting,
  onClose,
  onConfirm,
}: ExportSheetModalProps) {
  const [title, setTitle] = useState(defaultTitle);

  if (!isOpen) return null;

  const companyWebsite = roles.filter((r) => r.sourceType === 'Company Website').length;
  const executiveSearchFirm = roles.filter((r) => r.sourceType === 'Executive Search Firm').length;
  const jobPortal = roles.filter((r) => r.sourceType === 'Job Portal').length;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/45 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-sheet-title"
    >
      <div className="bg-white border border-[#E2E8F0] rounded-lg w-full max-w-lg shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-4 h-4 text-[#1E3A8A]" />
            <h2
              id="export-sheet-title"
              className="font-display text-base font-semibold text-[#0F172A]"
            >
              Create Google Sheet
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isExporting}
            className="p-1 text-[#64748B] hover:text-[#0F172A] rounded transition-colors disabled:opacity-50"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-5 space-y-5">
          <p className="text-sm text-[#475569]">
            This will create a new spreadsheet in your Google Drive populated with{' '}
            <span className="font-semibold text-[#0F172A] tabular-nums">{roles.length}</span>{' '}
            selected Mumbai senior finance role{roles.length === 1 ? '' : 's'}. No existing files
            will be modified.
          </p>

          <div>
            <label
              htmlFor="sheet-title-input"
              className="block text-xs font-medium text-[#334155] mb-1.5"
            >
              Spreadsheet title
            </label>
            <input
              id="sheet-title-input"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={isExporting}
              className="w-full px-3 py-2 text-sm text-[#0F172A] bg-white border border-[#CBD5E1] rounded-md focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A]"
            />
          </div>

          <div className="border-t border-b border-[#E2E8F0] py-3 grid grid-cols-3 gap-4 text-xs">
            <div>
              <p className="text-[#64748B]">Company Website</p>
              <p className="mt-1 font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
                {companyWebsite}
              </p>
            </div>
            <div>
              <p className="text-[#64748B]">Executive Search</p>
              <p className="mt-1 font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
                {executiveSearchFirm}
              </p>
            </div>
            <div>
              <p className="text-[#64748B]">Job Portal</p>
              <p className="mt-1 font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
                {jobPortal}
              </p>
            </div>
          </div>

          <div className="text-xs text-[#64748B] space-y-1">
            <p className="font-medium text-[#334155]">Included formatting:</p>
            <p>
              Bold frozen row 1 with exact 10 columns · Text wrapping enabled · Calibrated column
              widths · Live <span className="font-mono">=HYPERLINK(&quot;URL&quot;, &quot;Apply Here&quot;)</span> formulas ·
              Second <span className="font-mono">Source Summary</span> tab with <span className="font-mono">COUNTIF</span> formulas
            </p>
          </div>
        </div>

        <div className="px-6 py-4 bg-[#F8FAFC] border-t border-[#E2E8F0] flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isExporting}
            className="px-4 py-2 text-xs font-medium text-[#334155] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F1F5F9] transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(title.trim() || defaultTitle)}
            disabled={isExporting || roles.length === 0}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#0F172A] rounded-md hover:bg-[#1E293B] transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            {isExporting ? 'Creating Google Sheet...' : 'Create and populate sheet'}
          </button>
        </div>
      </div>
    </div>
  );
}
