import { useEffect, useState } from 'react';
import { ArrowRight, Building2, Clock, FilePlus2, Search, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type {
  ClaimSummary,
  LocationZone,
  MatchItem,
  RecoveryItem,
  ReportSummary,
  UserProfile,
} from '../types/smartfind.ts';
import { formatRelativeTime, StatusText } from '../components/StatusText.tsx';
import type { AppRoute } from '../components/TopBar.tsx';

interface DashboardPageProps {
  currentUser: UserProfile;
  locations: LocationZone[];
  onNavigate: (route: AppRoute) => void;
}

export function DashboardPage({ currentUser, locations, onNavigate }: DashboardPageProps) {
  const [myReports, setMyReports] = useState<ReportSummary[]>([]);
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [claims, setClaims] = useState<ClaimSummary[]>([]);
  const [recoveries, setRecoveries] = useState<RecoveryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<{ reports: ReportSummary[] }>('/reports?mine=true'),
      apiFetch<{ matches: MatchItem[] }>('/matches'),
      apiFetch<{ claims: ClaimSummary[] }>('/claims'),
      apiFetch<{ recoveries: RecoveryItem[] }>('/recoveries'),
    ])
      .then(([repRes, matRes, clmRes, recRes]) => {
        setMyReports(repRes.reports);
        setMatches(matRes.matches);
        setClaims(clmRes.claims);
        setRecoveries(recRes.recoveries);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load workspace summary.');
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-28 bg-[#131317] border border-zinc-800 rounded-xl p-6 text-sm text-zinc-400">
          Loading dashboard summary...
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-24 bg-[#131317] border border-zinc-800 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  const activeReportsCount = myReports.filter((r) => r.status === 'ACTIVE').length;
  const openVerificationsCount = claims.filter(
    (c) => c.status === 'SUBMITTED' || c.status === 'UNDER_REVIEW' || c.status === 'MORE_INFO_REQUESTED',
  ).length;
  const scheduledRecoveriesCount = recoveries.filter((r) => r.status !== 'COMPLETED').length;

  return (
    <div className="space-y-8">
      {/* Obsidian Header Band */}
      <section className="bg-[#0f0f12] border border-zinc-800 text-zinc-100 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div>
          <div className="text-xs font-mono text-teal-400 font-semibold">
            {currentUser.role} WORKSPACE · {currentUser.department || 'Northbridge Campus Member'}
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold text-white">
            Welcome back, {currentUser.name}
          </h1>
          <p className="mt-1 text-sm text-zinc-300 max-w-2xl">
            Monitor submitted lost and found reports, inspect similarity-ranked leads, complete blind verification questions, and schedule verified desk handovers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('report-lost')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Report Lost</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('report-found')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#18181b] border border-zinc-700 hover:border-teal-500/60 hover:bg-[#222228] text-zinc-100 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap transition-colors"
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Report Found</span>
          </button>
          {(currentUser.role === 'STAFF' || currentUser.role === 'ADMIN') && (
            <button
              type="button"
              onClick={() => onNavigate('staff')}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#18181b] border border-zinc-700 hover:border-teal-500/60 hover:bg-[#222228] text-zinc-100 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap transition-colors"
            >
              <span>Staff Desk</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </section>

      {error && (
        <div className="p-4 bg-red-950/60 border border-red-800/70 rounded-lg text-sm text-red-200" role="alert">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('browse')}
          className="text-left bg-[#131317] border border-zinc-800 hover:border-teal-500/60 rounded-xl p-5 transition-colors cursor-pointer"
        >
          <div className="text-xs text-zinc-400">My Submitted Reports</div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-white">
            {myReports.length}
          </div>
          <div className="mt-1 text-xs text-teal-400 font-medium tabular-nums">
            {activeReportsCount} active in registry
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('matches')}
          className="text-left bg-[#131317] border border-zinc-800 hover:border-teal-500/60 rounded-xl p-5 transition-colors cursor-pointer"
        >
          <div className="text-xs text-zinc-400">Ranked Candidate Matches</div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-white">
            {matches.length}
          </div>
          <div className="mt-1 text-xs text-teal-400 font-semibold">
            Review leads & scores →
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('claims')}
          className="text-left bg-[#131317] border border-zinc-800 hover:border-teal-500/60 rounded-xl p-5 transition-colors cursor-pointer"
        >
          <div className="text-xs text-zinc-400">Verification Claims</div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-white">
            {claims.length}
          </div>
          <div className="mt-1 text-xs text-zinc-300 tabular-nums">
            {openVerificationsCount} awaiting review/action
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('claims')}
          className="text-left bg-[#131317] border border-zinc-800 hover:border-teal-500/60 rounded-xl p-5 transition-colors cursor-pointer"
        >
          <div className="text-xs text-zinc-400">Recovery Pickups</div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-white">
            {recoveries.length}
          </div>
          <div className="mt-1 text-xs text-zinc-300 tabular-nums">
            {scheduledRecoveriesCount} pending handover
          </div>
        </button>
      </div>

      {/* 4-Stage Recovery Pipeline Tracker */}
      <section className="bg-[#131317] border border-zinc-800 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <h2 className="font-display text-base font-semibold text-white">
            4-Stage Recovery Lifecycle Tracker
          </h2>
          <span className="text-xs text-zinc-400 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-teal-400" aria-hidden="true" />
            <span>Staff sign-off required before physical release</span>
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {[
            {
              step: '01 · Report Intake',
              count: myReports.length,
              desc: 'Public search fields indexed; private verification cues masked.',
              route: 'report-lost' as AppRoute,
            },
            {
              step: '02 · Candidate Ranking',
              count: matches.length,
              desc: 'Missing-aware image, text, category, zone, and time scoring.',
              route: 'matches' as AppRoute,
            },
            {
              step: '03 · Blind Verification',
              count: claims.length,
              desc: 'Claimant answers neutral cue questions; zero answer leakage.',
              route: 'claims' as AppRoute,
            },
            {
              step: '04 · Desk Handover',
              count: recoveries.length,
              desc: 'One-time SF collection token & campus photo ID check.',
              route: 'claims' as AppRoute,
            },
          ].map((stage) => (
            <button
              key={stage.step}
              type="button"
              onClick={() => onNavigate(stage.route)}
              className="text-left p-4 rounded-lg border border-zinc-800 bg-[#0c0c0f] hover:border-teal-500/50 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono font-semibold text-zinc-100">{stage.step}</span>
                <span className="font-mono tabular-nums font-bold text-teal-400">{stage.count}</span>
              </div>
              <p className="mt-1.5 text-zinc-400 leading-relaxed">{stage.desc}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Recovery Collection Tokens */}
      {recoveries.length > 0 && (
        <section className="bg-[#131317] border border-zinc-800 rounded-xl p-6">
          <h2 className="font-display text-base font-semibold text-white">
            Scheduled & Approved Desk Handovers
          </h2>
          <div className="mt-4 divide-y divide-zinc-800">
            {recoveries.map((rec) => (
              <div key={rec.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-white">
                    {rec.itemTitle || `Recovery #${rec.id}`}
                  </div>
                  <div className="mt-0.5 text-xs text-zinc-400">
                    {rec.handoverLocationName} ({rec.handoverZoneCode})
                    {rec.deskHours ? ` · ${rec.deskHours}` : ''}
                    {rec.collectionCode && (
                      <>
                        {' · '}Collection Code:{' '}
                        <span className="font-mono font-semibold text-teal-400">
                          {rec.collectionCode}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <StatusText status={rec.status} />
                  <button
                    type="button"
                    onClick={() => onNavigate('claims')}
                    className="text-xs font-semibold text-teal-400 hover:text-teal-300 hover:underline cursor-pointer transition-colors"
                  >
                    Manage Pickup
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* My Reports & Campus Custody Desks */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-8 bg-[#131317] border border-zinc-800 rounded-xl p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-white">My Lost & Found Reports</h2>
            <button
              type="button"
              onClick={() => onNavigate('report-lost')}
              className="text-xs font-semibold text-teal-400 hover:text-teal-300 hover:underline cursor-pointer transition-colors"
            >
              + New Report
            </button>
          </div>

          {myReports.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm text-zinc-400">You have not submitted any lost or found reports yet.</p>
              <div className="mt-4 flex justify-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('report-lost')}
                  className="px-4 py-2 bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  Report Lost Item
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('report-found')}
                  className="px-4 py-2 bg-[#18181b] border border-zinc-700 hover:border-teal-500/60 hover:bg-[#222228] text-zinc-100 text-xs font-semibold rounded-lg cursor-pointer transition-colors"
                >
                  Report Found Item
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-zinc-800 text-xs text-zinc-400">
                    <th className="py-2.5 font-medium">Report</th>
                    <th className="py-2.5 font-medium">Type</th>
                    <th className="py-2.5 font-medium">Category · Zone</th>
                    <th className="py-2.5 font-medium">Incident</th>
                    <th className="py-2.5 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80">
                  {myReports.map((r) => (
                    <tr key={r.id} className="hover:bg-[#18181b]/80 transition-colors">
                      <td className="py-3 font-medium text-white">{r.item.title}</td>
                      <td className="py-3 font-mono text-xs text-zinc-300">{r.reportType}</td>
                      <td className="py-3 text-xs text-zinc-300">
                        {r.category.name} · <span className="font-mono text-teal-400">{r.location.zoneCode}</span>
                      </td>
                      <td className="py-3 text-xs text-zinc-400 tabular-nums">
                        {formatRelativeTime(r.incidentAt)}
                      </td>
                      <td className="py-3 text-right">
                        <StatusText status={r.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Campus Custody Desk Quick Directory */}
        <section className="xl:col-span-4 bg-[#131317] border border-zinc-800 rounded-xl p-6">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-base font-semibold text-white">
              Custody Desk Hours
            </h2>
            <span className="font-mono text-xs text-zinc-400">{locations.length} zones</span>
          </div>
          <div className="divide-y divide-zinc-800/80 text-xs">
            {locations.slice(0, 6).map((loc) => (
              <div key={loc.id} className="py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-zinc-100 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
                    <span>{loc.name}</span>
                  </span>
                  <span className="font-mono font-semibold text-teal-400">{loc.zoneCode}</span>
                </div>
                <div className="mt-0.5 pl-5 text-zinc-400 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-zinc-500 shrink-0" aria-hidden="true" />
                  <span>{loc.deskHours || '24/7 Campus Drop'}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
