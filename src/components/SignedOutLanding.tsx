import { FileSpreadsheet, Globe, ShieldCheck } from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';

interface SignedOutLandingProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
}

export function SignedOutLanding({
  onSignIn,
  isSigningIn,
  notice,
}: SignedOutLandingProps) {
  const currentMonthYear = new Date().toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="w-full border-b border-[#E2E8F0] bg-white">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <span className="font-display text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0">
            FinExec Mumbai
          </span>
          <nav className="hidden md:flex items-center gap-6 text-sm text-[#475569]">
            <a href="#coverage" className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0">
              Coverage
            </a>
            <a href="#format" className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0">
              Sheet Format
            </a>
            <a href="#access" className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0">
              Data Access
            </a>
          </nav>
          <div className="shrink-0">
            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0F172A] rounded-md hover:bg-[#1E293B] transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {isSigningIn ? 'Connecting...' : 'Connect Google'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-16 md:py-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center">
            <p className="text-xs font-mono text-[#475569] mb-4">
              Mumbai Metropolitan Region · Last 30 Days
            </p>
            <h1 className="font-display text-[clamp(2.25rem,4vw,3.5rem)] font-bold leading-[1.08] tracking-tight text-[#0F172A] text-balance max-w-2xl">
              Senior finance leadership research, directly in Google Sheets
            </h1>
            <p className="mt-6 text-base leading-relaxed text-[#475569] max-w-[60ch]">
              Run verified web searches across company career portals, executive search mandates,
              and major Indian job boards for CFO, Head of Finance, VP Finance, Finance Director,
              and Financial Controller openings in Mumbai — then export a formatted, deduplicated
              spreadsheet straight to your Google Drive.
            </p>

            <div className="mt-8 flex flex-col sm:flex-row sm:items-center gap-4">
              <GoogleSignInButton
                onClick={onSignIn}
                disabled={isSigningIn}
                label={isSigningIn ? 'Connecting account...' : 'Sign in with Google'}
              />
              <span className="text-xs text-[#64748B]">
                Creates spreadsheets titled Mumbai Senior Finance Roles - {currentMonthYear}
              </span>
            </div>

            {notice && (
              <div
                role="alert"
                className="mt-5 px-4 py-3 text-sm text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-md max-w-xl"
              >
                {notice}
              </div>
            )}
          </div>

          <div
            id="access"
            className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-lg p-8 flex flex-col justify-between"
          >
            <div>
              <h2 className="font-display text-lg font-semibold text-[#0F172A]">
                What connecting enables
              </h2>
              <p className="mt-2 text-sm text-[#64748B]">
                Authentication uses only the minimum permissions needed to build and view the
                spreadsheets created by this app.
              </p>

              <div className="mt-6 divide-y divide-[#F1F5F9]">
                <div className="py-4 flex items-start gap-3">
                  <Globe className="w-4 h-4 text-[#1E3A8A] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-[#0F172A]">Live 3-source web search</p>
                    <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                      Searches corporate career sites, executive search firms, and job portals for
                      roles active within the last 30 days.
                    </p>
                  </div>
                </div>

                <div className="py-4 flex items-start gap-3">
                  <FileSpreadsheet className="w-4 h-4 text-[#1E3A8A] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-[#0F172A]">Google Sheets & Google Drive</p>
                    <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                      Creates new spreadsheets with a frozen bold header row, wrapped requirement
                      summaries, clickable application formulas, and a live source breakdown tab.
                    </p>
                  </div>
                </div>

                <div className="py-4 flex items-start gap-3">
                  <ShieldCheck className="w-4 h-4 text-[#1E3A8A] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-[#0F172A]">Session-only access token</p>
                    <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                      Credentials stay in memory only and are cleared automatically when you sign
                      out. Existing Drive files remain untouched.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-[#E2E8F0] text-xs text-[#64748B] font-mono tabular-nums">
              10 required columns · Company Website prioritized on deduplication
            </div>
          </div>
        </div>

        <section
          id="coverage"
          className="mt-16 pt-12 border-t border-[#E2E8F0] grid grid-cols-1 md:grid-cols-3 gap-8"
        >
          <div>
            <p className="text-xs font-mono text-[#64748B]">01. Primary Source</p>
            <h3 className="mt-2 font-display text-base font-semibold text-[#0F172A]">
              Company Career Portals
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#475569]">
              Prioritized first during deduplication across conglomerates, banks, NBFCs, MNCs,
              and funded startups across BKC, Lower Parel, Nariman Point, Worli, and Andheri East.
            </p>
          </div>
          <div>
            <p className="text-xs font-mono text-[#64748B]">02. Secondary Source</p>
            <h3 className="mt-2 font-display text-base font-semibold text-[#0F172A]">
              Executive Search Firms
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#475569]">
              Covers active mandates from Michael Page, Korn Ferry, Spencer Stuart, Egon Zehnder,
              Russell Reynolds, Randstad, ABC Consultants, Stanton Chase, and Heidrick & Struggles.
            </p>
          </div>
          <div>
            <p className="text-xs font-mono text-[#64748B]">03. Tertiary Source</p>
            <h3 className="mt-2 font-display text-base font-semibold text-[#0F172A]">
              Senior Job Portals
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#475569]">
              Captures recent listings across LinkedIn Jobs, Naukri Executive, IIMJobs, Foundit,
              and Hirist, flagging only verified URLs and recent posting activity.
            </p>
          </div>
        </section>

        <section id="format" className="mt-14 pt-10 border-t border-[#E2E8F0]">
          <h2 className="font-display text-base font-semibold text-[#0F172A]">
            Standardized 10-column spreadsheet schema
          </h2>
          <p className="mt-3 text-xs leading-relaxed text-[#475569] font-mono">
            Job Title · Company Name · Industry / Sector · Specific Location · Source Type ·
            Source / Firm Name · Date Posted · Experience / Compensation · Key Requirements Summary ·
            Direct Application URL (=HYPERLINK)
          </p>
        </section>
      </main>
    </div>
  );
}
