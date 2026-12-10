import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../lib/api.ts';
import type { ClaimSummary, MatchItem, RecoveryItem, WorkflowRunItem } from '../types/smartfind.ts';
import { StatusText } from '../components/StatusText.tsx';
import type { AppRoute } from '../components/TopBar.tsx';

interface StaffConsolePageProps {
  onNavigate: (route: AppRoute) => void;
  onOpenClaim: (claimId: number) => void;
}

export function StaffConsolePage({ onNavigate, onOpenClaim }: StaffConsolePageProps) {
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [claims, setClaims] = useState<ClaimSummary[]>([]);
  const [recoveries, setRecoveries] = useState<RecoveryItem[]>([]);
  const [workflowRuns, setWorkflowRuns] = useState<WorkflowRunItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [activeRecoveryId, setActiveRecoveryId] = useState<number | null>(null);
  const [recipientName, setRecipientName] = useState('');
  const [idMethod, setIdMethod] = useState('Campus Photo ID Verified');
  const [collectionCodeInput, setCollectionCodeInput] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mRes, cRes, rRes, wRes] = await Promise.all([
        apiFetch<{ matches: MatchItem[] }>('/matches'),
        apiFetch<{ claims: ClaimSummary[] }>('/claims'),
        apiFetch<{ recoveries: RecoveryItem[] }>('/recoveries'),
        apiFetch<{ workflowRuns: WorkflowRunItem[] }>('/workflow-runs'),
      ]);
      setMatches(mRes.matches);
      setClaims(cRes.claims);
      setRecoveries(rRes.recoveries);
      setWorkflowRuns(wRes.workflowRuns);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load staff desk queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCompleteHandover = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeRecoveryId) return;
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/recoveries/${activeRecoveryId}/complete`, {
        method: 'POST',
        body: JSON.stringify({
          handedOverToName: recipientName,
          idCheckMethod: idMethod,
          collectionCode: collectionCodeInput || undefined,
        }),
      });
      setActiveRecoveryId(null);
      setRecipientName('');
      setCollectionCodeInput('');
      setMessage('Physical handover verified and case closed in audit log.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Handover completion failed.');
    }
  };

  if (loading) {
    return <div className="h-64 bg-[#131317] border border-zinc-800 rounded-xl animate-pulse" />;
  }

  const pendingMatches = matches.filter(
    (m) => m.status === 'SUGGESTED' || m.status === 'STAFF_REVIEW',
  );
  const claimsNeedingReview = claims.filter(
    (c) => c.status === 'UNDER_REVIEW' || c.status === 'SUBMITTED',
  );
  const pendingRecoveries = recoveries.filter(
    (r) => r.status === 'PENDING_SCHEDULE' || r.status === 'SCHEDULED',
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">
          Staff Verification & <span className="text-teal-400">Handover Desk</span>
        </h1>
        <p className="mt-1 text-sm text-zinc-300">
          Triage AI-ranked candidate leads, evaluate blind ownership claims, and sign off physical desk releases.
        </p>
      </div>

      {error && (
        <div className="p-4 bg-red-950/60 border border-red-800/70 rounded-lg text-sm text-red-200">
          {error}
        </div>
      )}
      {message && (
        <div className="p-4 bg-teal-950/50 border border-teal-800/70 rounded-lg text-sm text-teal-200">
          {message}
        </div>
      )}

      {/* Triage Queue Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#131317] border border-zinc-800 rounded-xl p-5">
          <div className="text-xs text-zinc-400">Matches Awaiting Triage</div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-white">
            {pendingMatches.length}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('matches')}
            className="mt-2 text-xs font-semibold text-teal-400 hover:text-teal-300 hover:underline cursor-pointer transition-colors"
          >
            Review Candidate Matches →
          </button>
        </div>

        <div className="bg-[#131317] border border-zinc-800 rounded-xl p-5">
          <div className="text-xs text-zinc-400">Claims Pending Rubric Decision</div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-white">
            {claimsNeedingReview.length}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('claims')}
            className="mt-2 text-xs font-semibold text-teal-400 hover:text-teal-300 hover:underline cursor-pointer transition-colors"
          >
            Open Verification Queue →
          </button>
        </div>

        <div className="bg-[#131317] border border-zinc-800 rounded-xl p-5">
          <div className="text-xs text-zinc-400">Desk Handovers Ready</div>
          <div className="mt-2 font-mono tabular-nums text-2xl font-bold text-teal-400">
            {pendingRecoveries.length}
          </div>
        </div>
      </div>

      {/* Claims Pending Staff Rubric */}
      <section className="bg-[#131317] border border-zinc-800 rounded-xl p-6">
        <h2 className="font-display text-base font-semibold text-white">
          Claims Awaiting Staff Evaluation
        </h2>
        {claimsNeedingReview.length === 0 ? (
          <p className="mt-3 text-sm text-zinc-400">No claims currently awaiting staff rubric review.</p>
        ) : (
          <div className="mt-4 divide-y divide-zinc-800">
            {claimsNeedingReview.map((c) => (
              <div key={c.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-white">
                    Claim #{c.id} · {c.foundTitle}
                  </div>
                  <div className="text-xs text-zinc-400">
                    Claimant: {c.claimantName} ({c.claimantEmail}) · Match Score:{' '}
                    <span className="font-mono tabular-nums text-teal-400 font-semibold">{c.matchScore?.toFixed(1)}%</span>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <StatusText status={c.status} />
                  <button
                    type="button"
                    onClick={() => onOpenClaim(c.id)}
                    className="px-3.5 py-1.5 bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    Evaluate Responses
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Desk Handovers Table */}
      <section className="bg-[#131317] border border-zinc-800 rounded-xl p-6 space-y-4">
        <h2 className="font-display text-base font-semibold text-white">
          Desk Recovery & Physical Handover Queue
        </h2>

        {recoveries.length === 0 ? (
          <p className="text-sm text-zinc-400">No approved recovery handovers yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-800 text-xs text-zinc-400">
                  <th className="py-2.5 font-medium">ID</th>
                  <th className="py-2.5 font-medium">Item</th>
                  <th className="py-2.5 font-medium">Desk Zone</th>
                  <th className="py-2.5 font-medium">Collection Code</th>
                  <th className="py-2.5 font-medium">Status</th>
                  <th className="py-2.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {recoveries.map((r) => (
                  <tr key={r.id} className="hover:bg-[#18181b]/80 transition-colors">
                    <td className="py-3 font-mono text-xs text-zinc-400">#{r.id}</td>
                    <td className="py-3 font-medium text-white">{r.itemTitle}</td>
                    <td className="py-3 text-xs text-zinc-300">
                      {r.handoverZoneCode} · {r.handoverLocationName}
                    </td>
                    <td className="py-3 font-mono text-xs font-semibold text-teal-400">
                      {r.collectionCode}
                    </td>
                    <td className="py-3">
                      <StatusText status={r.status} />
                    </td>
                    <td className="py-3 text-right">
                      {r.status !== 'COMPLETED' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveRecoveryId(r.id);
                            setCollectionCodeInput(r.collectionCode || '');
                          }}
                          className="px-3 py-1.5 bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                        >
                          Verify ID & Hand Over
                        </button>
                      ) : (
                        <span className="text-xs text-zinc-400">
                          Released to {r.handedOverToName}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {activeRecoveryId && (
          <form onSubmit={handleCompleteHandover} className="p-5 bg-[#0c0c0f] border border-zinc-700 rounded-xl space-y-4">
            <div className="text-sm font-semibold text-white">
              Complete Physical Handover (#{activeRecoveryId})
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                placeholder="Claimant full name on ID"
                className="px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <input
                type="text"
                required
                value={idMethod}
                onChange={(e) => setIdMethod(e.target.value)}
                placeholder="ID verification method"
                className="px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <input
                type="text"
                value={collectionCodeInput}
                onChange={(e) => setCollectionCodeInput(e.target.value)}
                placeholder="Collection code (SF-...)"
                className="px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 font-mono focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div className="flex items-center gap-3">
              <button
                type="submit"
                className="px-4 py-2 bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Confirm Physical Release & Close Case
              </button>
              <button
                type="button"
                onClick={() => setActiveRecoveryId(null)}
                className="px-3 py-2 text-xs text-zinc-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Bounded Agentic Workflow Stage Log */}
      <section className="bg-[#131317] border border-zinc-800 rounded-xl p-6">
        <h2 className="font-display text-base font-semibold text-white">
          Bounded Agentic Workflow Orchestration Log
        </h2>
        <p className="mt-1 text-xs text-zinc-400">
          Tracks automated intake, candidate ranking, verification drafting, and mandatory human-in-the-loop gates.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-800 text-zinc-400">
                <th className="py-2 font-medium">Trigger</th>
                <th className="py-2 font-medium">Current Stage</th>
                <th className="py-2 font-medium">Human Gate</th>
                <th className="py-2 font-medium">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80">
              {workflowRuns.slice(0, 10).map((w) => (
                <tr key={w.id} className="hover:bg-[#18181b]/80 transition-colors">
                  <td className="py-2.5 font-mono text-teal-400">{w.triggerType}</td>
                  <td className="py-2.5 font-medium text-white">{w.currentStage}</td>
                  <td className="py-2.5 font-mono text-amber-300">{w.gateStatus}</td>
                  <td className="py-2.5 text-zinc-300">{w.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
