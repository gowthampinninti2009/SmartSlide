import { useCallback, useEffect, useState } from 'react';
import { EyeOff, Info } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { MatchItem, UserProfile } from '../types/smartfind.ts';
import { StatusText } from '../components/StatusText.tsx';

interface MatchesPageProps {
  currentUser: UserProfile;
  onOpenClaim: (claimId: number) => void;
}

export function MatchesPage({ currentUser, onOpenClaim }: MatchesPageProps) {
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const isStaff = currentUser.role === 'STAFF' || currentUser.role === 'ADMIN';

  const loadMatches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = statusFilter !== 'ALL' ? `?status=${statusFilter}` : '';
      const res = await apiFetch<{ matches: MatchItem[] }>(`/matches${qs}`);
      setMatches(res.matches);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load candidate matches.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadMatches();
  }, [loadMatches]);

  const handleTransition = async (matchId: number, status: string) => {
    setBusyId(matchId);
    setError(null);
    try {
      await apiFetch(`/matches/${matchId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadMatches();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update match status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleStartClaim = async (matchId: number) => {
    setBusyId(matchId);
    setError(null);
    try {
      const res = await apiFetch<{ claim: { id: number } }>(`/matches/${matchId}/claims`, {
        method: 'POST',
      });
      onOpenClaim(res.claim.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not initiate claim.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Ranked Candidate <span className="text-teal-400">Matches</span>
          </h1>
          <p className="mt-1 text-sm text-zinc-300">
            Similarity scores are strictly ranking leads, never proof of ownership. Missing images dynamically renormalize active signal weights.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#131317] border border-zinc-800 rounded-lg self-start">
          {['ALL', 'SUGGESTED', 'STAFF_REVIEW', 'VERIFICATION_OPEN', 'CONFIRMED', 'DISMISSED'].map(
            (st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-teal-700 text-white'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                {st === 'ALL' ? 'All' : st.replace(/_/g, ' ')}
              </button>
            ),
          )}
        </div>
      </div>

      {/* Scoring Formula & Safeguard Note */}
      <div className="bg-[#131317] border border-zinc-800 rounded-xl p-4 flex items-start gap-3 text-xs text-zinc-300">
        <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <span className="font-semibold text-white">Missing-Data-Aware Scoring Formula:</span>{' '}
          Base weights are Image (<span className="font-mono text-teal-400">0.35</span>), Text (<span className="font-mono text-teal-400">0.30</span>), Category (<span className="font-mono text-teal-400">0.15</span>), Location (<span className="font-mono text-teal-400">0.10</span>), Time (<span className="font-mono text-teal-400">0.10</span>). When either report lacks a photo, weights automatically renormalize across available signals so text-only lost reports are never penalized.
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-950/60 border border-red-800/70 rounded-lg text-sm text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-48 bg-[#131317] border border-zinc-800 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : matches.length === 0 ? (
        <div className="bg-[#131317] border border-zinc-800 rounded-xl p-12 text-center">
          <p className="text-base font-semibold text-white">No candidate matches in this view</p>
          <p className="mt-1 text-sm text-zinc-400">
            Candidate pairs appear automatically when lost and found reports match on category, location, time, text, or photos.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {matches.map((m) => (
            <article key={m.id} className="bg-[#131317] border border-zinc-800 rounded-xl overflow-hidden">
              {/* Header Bar */}
              <div className="bg-[#18181b] border-b border-zinc-800 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-xs font-semibold text-zinc-200">
                    MATCH #{m.id}
                  </span>
                  <span aria-hidden="true" className="text-zinc-600">/</span>
                  <span className="font-mono tabular-nums text-lg font-bold text-teal-400">
                    {m.totalScore.toFixed(1)}%
                  </span>
                  <span aria-hidden="true" className="text-zinc-600">·</span>
                  <StatusText status={m.confidenceTier} />
                  <span aria-hidden="true" className="text-zinc-600">·</span>
                  <StatusText status={m.status} />
                </div>

                <div className="text-xs font-mono text-zinc-400">
                  Signals: {m.availableSignals.join(', ')} ({m.modelName})
                </div>
              </div>

              <div className="p-6 space-y-5">
                {/* Side-by-side Lost vs Found */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="p-4 bg-[#0c0c0f] border border-zinc-800 rounded-lg space-y-2">
                    <div className="flex items-center justify-between text-xs text-zinc-400">
                      <span className="font-mono font-semibold text-amber-400">
                        LOST REPORT #{m.lostReport.id}
                      </span>
                      <span className="font-mono">{m.lostReport.zoneCode} · {m.lostReport.locationName}</span>
                    </div>
                    <div className="text-sm font-semibold text-white">{m.lostReport.title}</div>
                    <div className="text-xs text-zinc-400">
                      {m.lostReport.brand || 'Unbranded'} · {m.lostReport.colour || 'Unspecified colour'} · {new Date(m.lostReport.incidentAt).toLocaleString()}
                    </div>
                    <p className="text-xs text-zinc-300 leading-relaxed">{m.lostReport.publicDescription}</p>
                    {m.lostReport.imageUrl && (
                      <img
                        src={m.lostReport.imageUrl}
                        alt={m.lostReport.title}
                        referrerPolicy="no-referrer"
                        className="mt-2 h-28 w-40 object-cover rounded-lg border border-zinc-700"
                      />
                    )}
                  </div>

                  <div className="p-4 bg-[#0c0c0f] border border-zinc-800 rounded-lg space-y-2">
                    <div className="flex items-center justify-between text-xs text-zinc-400">
                      <span className="font-mono font-semibold text-teal-400">
                        FOUND REPORT #{m.foundReport.id}
                      </span>
                      <span className="font-mono">{m.foundReport.zoneCode} · {m.foundReport.locationName}</span>
                    </div>
                    <div className="text-sm font-semibold text-white">{m.foundReport.title}</div>
                    <div className="text-xs text-zinc-400">
                      {m.foundReport.brand || 'Unbranded'} · {m.foundReport.colour || 'Unspecified colour'} · Custody: {m.foundReport.custodyStatus}
                    </div>
                    <p className="text-xs text-zinc-300 leading-relaxed">{m.foundReport.publicDescription}</p>
                    {m.foundReport.imageUrl ? (
                      <img
                        src={m.foundReport.imageUrl}
                        alt={m.foundReport.title}
                        referrerPolicy="no-referrer"
                        className="mt-2 h-28 w-40 object-cover rounded-lg border border-zinc-700"
                      />
                    ) : m.foundReport.hasImage ? (
                      <div className="mt-2 inline-flex items-center gap-2 text-xs text-zinc-300 bg-[#18181b] border border-zinc-700 rounded px-3 py-1.5">
                        <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                        <span>Found photo masked until Staff verification approval</span>
                      </div>
                    ) : (
                      <div className="mt-2 text-xs text-zinc-400">No photo attached to found report</div>
                    )}
                  </div>
                </div>

                {/* Component Score Breakdown with Visual Signal Bars */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  {[
                    { key: 'image', label: 'Image', val: m.imageScore },
                    { key: 'text', label: 'Text', val: m.textScore },
                    { key: 'category', label: 'Category', val: m.categoryScore },
                    { key: 'location', label: 'Location', val: m.locationScore },
                    { key: 'time', label: 'Time', val: m.timeScore },
                  ].map((sig) => {
                    const weight = m.appliedWeights[sig.key];
                    const pct = sig.val !== null ? Math.min(100, Math.max(0, sig.val)) : 0;
                    return (
                      <div key={sig.key} className="p-3 border border-zinc-800 rounded-lg bg-[#0c0c0f]">
                        <div className="flex items-center justify-between text-xs text-zinc-400">
                          <span>{sig.label}</span>
                          <span className="font-mono tabular-nums">
                            {weight ? `w=${(weight * 100).toFixed(0)}%` : 'omitted'}
                          </span>
                        </div>
                        <div className="mt-1 font-mono tabular-nums text-base font-bold text-white">
                          {sig.val !== null ? `${sig.val.toFixed(1)}%` : 'N/A'}
                        </div>
                        <div className="mt-2 h-1.5 w-full bg-zinc-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              sig.val === null ? 'bg-zinc-700' : pct >= 70 ? 'bg-teal-500' : pct >= 45 ? 'bg-amber-500' : 'bg-zinc-500'
                            }`}
                            style={{ width: `${sig.val === null ? 0 : pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Match Reasons */}
                <div className="text-xs text-zinc-300 space-y-1">
                  <div className="font-semibold text-white">Scoring Rationale</div>
                  <ul className="list-disc pl-5 space-y-0.5 text-zinc-300">
                    {m.matchReasons.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>

                {/* Actions */}
                <div className="pt-4 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-zinc-400">
                    Claims on this match:{' '}
                    <span className="font-mono tabular-nums font-semibold text-white">{m.claimsCount}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    {isStaff && m.status === 'SUGGESTED' && (
                      <button
                        type="button"
                        disabled={busyId === m.id}
                        onClick={() => handleTransition(m.id, 'STAFF_REVIEW')}
                        className="px-3.5 py-2 border border-zinc-700 bg-[#18181b] hover:border-teal-500/60 hover:bg-[#222228] text-zinc-100 text-xs font-semibold rounded-lg cursor-pointer transition-colors"
                      >
                        Move to Staff Review
                      </button>
                    )}
                    {isStaff && (m.status === 'SUGGESTED' || m.status === 'STAFF_REVIEW') && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === m.id}
                          onClick={() => handleTransition(m.id, 'VERIFICATION_OPEN')}
                          className="px-4 py-2 bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                        >
                          Promote to Verification Open
                        </button>
                        <button
                          type="button"
                          disabled={busyId === m.id}
                          onClick={() => handleTransition(m.id, 'DISMISSED')}
                          className="px-3.5 py-2 border border-red-800/80 text-red-300 hover:bg-red-950/60 text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          Dismiss False Positive
                        </button>
                      </>
                    )}

                    {m.myClaimId ? (
                      <button
                        type="button"
                        onClick={() => onOpenClaim(m.myClaimId!)}
                        className="px-4 py-2 bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        Open My Claim ({m.myClaimStatus?.replace(/_/g, ' ')})
                      </button>
                    ) : (
                      (m.status === 'VERIFICATION_OPEN' || (isStaff && m.status === 'STAFF_REVIEW')) && (
                        <button
                          type="button"
                          disabled={busyId === m.id}
                          onClick={() => handleStartClaim(m.id)}
                          className="px-4 py-2 bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                        >
                          Start Ownership Claim
                        </button>
                      )
                    )}
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
