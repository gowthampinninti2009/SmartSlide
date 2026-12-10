import { ArrowRight, Building2, Clock, Lock, Search, ShieldCheck, UserCheck } from 'lucide-react';
import type { Category, LocationZone, UserProfile } from '../types/smartfind.ts';
import type { AppRoute } from '../components/TopBar.tsx';
import { BrandWordmark } from '../components/BrandWordmark.tsx';

interface LandingPageProps {
  currentUser: UserProfile | null;
  categories: Category[];
  locations: LocationZone[];
  onNavigate: (route: AppRoute) => void;
}

export function LandingPage({
  currentUser,
  categories,
  locations,
  onNavigate,
}: LandingPageProps) {
  return (
    <div className="min-h-screen sf-grid-backdrop text-zinc-100">
      {/* Obsidian Hero Showcase */}
      <section className="bg-[#0f0f12] text-zinc-100 border-b border-zinc-800">
        <div className="max-w-7xl mx-auto px-6 pt-12 pb-16 lg:pt-16 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-medium tracking-wide text-teal-400 mb-3">
                Institutional Lost & Found Registry · Human-Verified Recovery
              </p>
              <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-white leading-[1.1] text-balance">
                Reunite campus belongings without{' '}
                <span className="text-teal-400">exposing private details.</span>
              </h1>
              <p className="mt-5 text-base sm:text-lg text-zinc-300 leading-relaxed max-w-xl">
                SmartFind centralizes lost and found reports across campus custody desks, ranks candidate leads with missing-data-aware similarity scoring, and enforces blind ownership verification before physical handover.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => onNavigate(currentUser ? 'report-lost' : 'login')}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-600 rounded-lg transition-colors cursor-pointer"
                >
                  <span>Report a Lost Item</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('browse')}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-zinc-100 bg-[#18181b] border border-zinc-700 hover:border-teal-500/60 hover:bg-[#222228] rounded-lg transition-colors cursor-pointer"
                >
                  <Search className="w-4 h-4" aria-hidden="true" />
                  <span>Browse Active Registry</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-72 sm:h-96 lg:h-full min-h-[340px] rounded-xl overflow-hidden border border-zinc-800 bg-[#131317]">
                <img
                  src="/src/assets/images/hero_campus_atrium_1796881553766.jpg"
                  alt="University campus central reception and lost property verification desk"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#09090b]/95 via-[#0f0f12]/45 to-transparent flex items-end p-6">
                  <div className="text-white">
                    <div className="text-xs font-mono text-teal-400">
                      Northbridge Campus · {locations.length || 10} Custody Zones · {categories.length || 8} Item Categories
                    </div>
                    <div className="mt-1 text-base font-semibold">
                      AI ranks candidate leads. Staff verify proof and authorize desk release.
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Full-Width Proof Strip inside Hero Band */}
          <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 gap-6 bg-[#131317] border border-zinc-800 rounded-xl p-6">
            <div>
              <div className="font-mono tabular-nums text-2xl font-bold text-white">0–100</div>
              <div className="mt-1 text-xs text-zinc-300">
                Missing-data-aware weighted scoring across image, text, category, zone, and time
              </div>
            </div>
            <div>
              <div className="font-mono tabular-nums text-2xl font-bold text-teal-400">100% Masked</div>
              <div className="mt-1 text-xs text-zinc-300">
                Private cues and found-item photos withheld from public searchers
              </div>
            </div>
            <div>
              <div className="font-mono tabular-nums text-2xl font-bold text-white">4 Lifecycles</div>
              <div className="mt-1 text-xs text-zinc-300">
                Decoupled Report, Match, Claim, and Recovery state machines
              </div>
            </div>
            <div>
              <div className="font-mono tabular-nums text-2xl font-bold text-teal-400">Human Gate</div>
              <div className="mt-1 text-xs text-zinc-300">
                Mandatory Staff rubric approval and desk ID check before release
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Mechanism & Pipeline Section */}
      <section className="max-w-7xl mx-auto px-6 py-16">
        <div className="max-w-2xl">
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Structured intake to <span className="text-teal-400">auditable desk handover</span>
          </h2>
          <p className="mt-3 text-base text-zinc-300">
            Every stage separates public search metadata from confidential verification attributes so rightful owners recover items securely.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {[
            {
              num: '01. Structured Intake',
              title: 'Public & Private Split',
              desc: 'Reporters record category, campus zone, and 2–3 private distinguishing cues while EXIF GPS metadata is stripped from uploaded photos.',
            },
            {
              num: '02. Candidate Ranking',
              title: 'Missing-Aware Scoring',
              desc: 'When a lost report lacks an image, active weights dynamically renormalize across text, category, location, and time signals.',
            },
            {
              num: '03. Blind Verification',
              title: 'Zero Answer Leakage',
              desc: 'Claimants answer neutral ownership questions generated from private cues. Expected answers remain strictly visible only to reviewing staff.',
            },
            {
              num: '04. Desk Handover',
              title: 'Staff Sign-Off & Audit',
              desc: 'Approving one claim automatically rejects competing claims, issues a one-time collection token, and logs desk ID verification.',
            },
          ].map((card) => (
            <div
              key={card.num}
              className="rounded-xl bg-[#131317] border border-zinc-800 hover:border-zinc-700 transition-colors p-6"
            >
              <div className="text-xs font-mono text-teal-400 font-semibold">{card.num}</div>
              <h3 className="mt-2 font-display text-lg font-semibold text-white">{card.title}</h3>
              <p className="mt-2 text-sm text-zinc-300 leading-relaxed">{card.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Detailed Campus Custody Zones & Item Categories Directory */}
      <section className="border-t border-zinc-800 bg-[#0c0c0f] py-16">
        <div className="max-w-7xl mx-auto px-6 space-y-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-display text-xl font-bold text-white">
                    Campus Custody Zones & Desk Hours
                  </h2>
                  <p className="text-xs text-zinc-400 mt-1">
                    Items turned in across campus are logged by zone code and verified at designated reception or security desks.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('browse')}
                  className="text-xs font-semibold text-teal-400 hover:text-teal-300 hover:underline cursor-pointer shrink-0 transition-colors"
                >
                  Filter by zone →
                </button>
              </div>

              <div className="border border-zinc-800 bg-[#131317] rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#18181b] border-b border-zinc-800 text-zinc-300">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Zone Code</th>
                      <th className="py-2.5 px-4 font-medium">Custody Location</th>
                      <th className="py-2.5 px-4 font-medium">Operating Hours</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/80">
                    {locations.map((loc) => (
                      <tr key={loc.id} className="hover:bg-[#18181b]/80 transition-colors">
                        <td className="py-2.5 px-4 font-mono font-semibold text-teal-400">
                          {loc.zoneCode}
                        </td>
                        <td className="py-2.5 px-4 text-zinc-100 font-medium">
                          <span className="inline-flex items-center gap-2">
                            <Building2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
                            <span>{loc.name}</span>
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-zinc-300 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <Clock className="w-3 h-3 text-zinc-400" aria-hidden="true" />
                            <span>{loc.deskHours || '24/7 Campus Drop'}</span>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-5 space-y-4">
              <div>
                <h2 className="font-display text-xl font-bold text-white">
                  Tracked Item Categories & Cues
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  Each category prompts reporters for 2–3 non-public distinguishing cues used during blind ownership verification.
                </p>
              </div>

              <div className="border border-zinc-800 rounded-xl divide-y divide-zinc-800 bg-[#131317] overflow-hidden">
                {categories.map((cat) => (
                  <div key={cat.id} className="p-3.5 hover:bg-[#18181b]/70 transition-colors">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white">{cat.name}</span>
                      <span className="font-mono tabular-nums text-xs text-teal-400">
                        Threshold {cat.threshold}%
                      </span>
                    </div>
                    <p className="text-xs text-zinc-300 mt-0.5">{cat.description}</p>
                    {cat.promptHints.length > 0 && (
                      <div className="mt-1.5 text-xs text-zinc-400">
                        Private cues: {cat.promptHints.join(' · ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Decoupled State Governance Reference */}
          <div className="border-t border-zinc-800 pt-10">
            <h2 className="font-display text-xl font-bold text-white">
              Decoupled State Lifecycles & Safeguards
            </h2>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              <div className="p-4 border border-zinc-800 rounded-xl bg-[#131317]">
                <div className="font-mono font-semibold text-teal-400">1. Report Status</div>
                <div className="mt-1 font-mono text-zinc-200">
                  DRAFT → ACTIVE → IN_RECOVERY → CLOSED
                </div>
                <p className="mt-2 text-zinc-400">
                  Reports stay ACTIVE while multiple candidate matches or claims are evaluated.
                </p>
              </div>
              <div className="p-4 border border-zinc-800 rounded-xl bg-[#131317]">
                <div className="font-mono font-semibold text-teal-400">2. Match Status</div>
                <div className="mt-1 font-mono text-zinc-200">
                  SUGGESTED → STAFF_REVIEW → VERIFICATION_OPEN → CONFIRMED
                </div>
                <p className="mt-2 text-zinc-400">
                  Pair-level relevance tracking; dismissing one match preserves the parent report.
                </p>
              </div>
              <div className="p-4 border border-zinc-800 rounded-xl bg-[#131317]">
                <div className="font-mono font-semibold text-teal-400">3. Claim Status</div>
                <div className="mt-1 font-mono text-zinc-200">
                  SUBMITTED → UNDER_REVIEW → APPROVED | REJECTED
                </div>
                <p className="mt-2 text-zinc-400">
                  Approving one claimant automatically moves competing claims to REJECTED.
                </p>
              </div>
              <div className="p-4 border border-zinc-800 rounded-xl bg-[#131317]">
                <div className="font-mono font-semibold text-teal-400">4. Recovery Status</div>
                <div className="mt-1 font-mono text-zinc-200">
                  PENDING_SCHEDULE → SCHEDULED → COMPLETED
                </div>
                <p className="mt-2 text-zinc-400">
                  Requires one-time collection token and physical Staff ID check sign-off.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 border-t border-zinc-800 pt-10">
            <div className="flex items-start gap-3">
              <Lock className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-sm font-semibold text-white">PII & Secret Blocklist</div>
                <p className="mt-1 text-xs text-zinc-400">
                  Automated validators block PINs, passwords, SSNs, and payment card numbers from intake records.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <UserCheck className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-sm font-semibold text-white">Strict 3-Role Access</div>
                <p className="mt-1 text-xs text-zinc-400">
                  Isolated permissions for Standard Users (Claimant/Finder), Desk Staff verifiers, and Administrators.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-sm font-semibold text-white">Immutable Audit Trail</div>
                <p className="mt-1 text-xs text-zinc-400">
                  Every private attribute view, match override, claim rubric decision, and handover is logged permanently.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-zinc-800 bg-[#0f0f12] text-zinc-300 py-8">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <span className="flex items-center gap-1.5">
            <BrandWordmark className="text-xs" />
            <span>Institutional Lost & Found Platform</span>
          </span>
          <div className="flex items-center gap-6">
            <button type="button" onClick={() => onNavigate('browse')} className="hover:text-white cursor-pointer">
              Public Registry
            </button>
            <button type="button" onClick={() => onNavigate('login')} className="hover:text-white cursor-pointer">
              Staff & User Sign In
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
