import { useState } from 'react';
import { X } from 'lucide-react';
import type { FinanceRole, SourceType } from '../types';

interface AddRoleModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAdd: (role: FinanceRole) => void;
}

const LOCATIONS = [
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
  'Mumbai (Unspecified)',
];

export function AddRoleModal({ isOpen, onClose, onAdd }: AddRoleModalProps) {
  const [jobTitle, setJobTitle] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [industry, setIndustry] = useState('');
  const [location, setLocation] = useState('BKC');
  const [sourceType, setSourceType] = useState<SourceType>('Executive Search Firm');
  const [sourceFirmName, setSourceFirmName] = useState('');
  const [datePosted, setDatePosted] = useState(new Date().toISOString().slice(0, 10));
  const [experienceCompensation, setExperienceCompensation] = useState('');
  const [requirementsText, setRequirementsText] = useState('');
  const [applicationUrl, setApplicationUrl] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!jobTitle.trim() || !applicationUrl.trim()) {
      setError('Job title and a valid application URL are required.');
      return;
    }
    try {
      const parsed = new URL(applicationUrl.trim());
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        setError('URL must start with https:// or http://');
        return;
      }
    } catch {
      setError('Please enter a valid application URL (e.g., https://...).');
      return;
    }

    const bullets = requirementsText
      .split('\n')
      .map((line) => line.replace(/^[-•*]\s*/, '').trim())
      .filter(Boolean);

    onAdd({
      id: `manual-${Date.now()}`,
      jobTitle: jobTitle.trim(),
      companyName: companyName.trim() || 'Confidential',
      industry: industry.trim() || 'Financial Services',
      location,
      sourceType,
      sourceFirmName: sourceFirmName.trim() || sourceType,
      datePosted: datePosted.trim() || new Date().toISOString().slice(0, 10),
      experienceCompensation: experienceCompensation.trim() || 'Not Disclosed',
      keyRequirements:
        bullets.length > 0 ? bullets : ['Senior finance leadership qualification required'],
      applicationUrl: applicationUrl.trim(),
      dateVerified: true,
    });

    setJobTitle('');
    setCompanyName('');
    setIndustry('');
    setSourceFirmName('');
    setExperienceCompensation('');
    setRequirementsText('');
    setApplicationUrl('');
    setError(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/45 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-role-title"
    >
      <div className="bg-white border border-[#E2E8F0] rounded-lg w-full max-w-xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
          <h2 id="add-role-title" className="font-display text-base font-semibold text-[#0F172A]">
            Add verified role manually
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#64748B] hover:text-[#0F172A] rounded"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 space-y-4">
          {error && (
            <div className="px-3 py-2 text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Job title *</label>
              <input
                type="text"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                placeholder="e.g. Chief Financial Officer"
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Company name</label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Leave blank for Confidential"
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">
                Industry / Sector
              </label>
              <input
                type="text"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                placeholder="e.g. NBFC, Manufacturing, SaaS"
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">
                Mumbai location
              </label>
              <select
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-md bg-white focus:outline-none focus:border-[#1E3A8A]"
              >
                {LOCATIONS.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Source type</label>
              <select
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as SourceType)}
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-md bg-white focus:outline-none focus:border-[#1E3A8A]"
              >
                <option value="Company Website">Company Website</option>
                <option value="Executive Search Firm">Executive Search Firm</option>
                <option value="Job Portal">Job Portal</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">
                Source / firm name
              </label>
              <input
                type="text"
                value={sourceFirmName}
                onChange={(e) => setSourceFirmName(e.target.value)}
                placeholder="e.g. Michael Page"
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">Date posted</label>
              <input
                type="text"
                value={datePosted}
                onChange={(e) => setDatePosted(e.target.value)}
                placeholder="YYYY-MM-DD"
                className="w-full px-3 py-2 text-sm font-mono border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">
                Experience / Compensation
              </label>
              <input
                type="text"
                value={experienceCompensation}
                onChange={(e) => setExperienceCompensation(e.target.value)}
                placeholder="e.g. 15+ yrs · Not Disclosed"
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1">
                Direct application URL *
              </label>
              <input
                type="url"
                value={applicationUrl}
                onChange={(e) => setApplicationUrl(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#334155] mb-1">
              Key requirements (one bullet per line)
            </label>
            <textarea
              rows={3}
              value={requirementsText}
              onChange={(e) => setRequirementsText(e.target.value)}
              placeholder={'Qualified CA with 15+ years experience\nIPO readiness and fundraising exposure\nPreferred FMCG or NBFC sector background'}
              className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:border-[#1E3A8A]"
            />
          </div>

          <div className="pt-3 border-t border-[#E2E8F0] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-[#334155] bg-white border border-[#CBD5E1] rounded-md hover:bg-[#F1F5F9]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0F172A] rounded-md hover:bg-[#1E293B]"
            >
              Add to research list
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
