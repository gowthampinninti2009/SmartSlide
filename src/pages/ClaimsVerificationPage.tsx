import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { ClaimDetailResponse, ClaimSummary, UserProfile } from '../types/smartfind.ts';
import { StatusText } from '../components/StatusText.tsx';

interface ClaimsVerificationPageProps {
  currentUser: UserProfile;
  initialClaimId: number | null;
}

export function ClaimsVerificationPage({
  currentUser,
  initialClaimId,
}: ClaimsVerificationPageProps) {
  const [claims, setClaims] = useState<ClaimSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(initialClaimId);
  const [detail, setDetail] = useState<ClaimDetailResponse | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Claimant answer inputs
  const [answers, setAnswers] = useState<Record<number, string>>({});

  // Staff custom question
  const [newQuestionText, setNewQuestionText] = useState('');
  const [newExpectedRef, setNewExpectedRef] = useState('');

  // Staff decision inputs
  const [staffRating, setStaffRating] = useState<'CONSISTENT' | 'INCONCLUSIVE' | 'INCONSISTENT'>('CONSISTENT');
  const [decision, setDecision] = useState<'APPROVED' | 'MORE_INFO_REQUESTED' | 'REJECTED'>('APPROVED');
  const [decisionReason, setDecisionReason] = useState('');

  // Recovery schedule input
  const [scheduleTime, setScheduleTime] = useState(() => {
    const d = new Date(Date.now() + 24 * 3600 * 1000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });

  const isStaff = currentUser.role === 'STAFF' || currentUser.role === 'ADMIN';

  const loadClaims = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await apiFetch<{ claims: ClaimSummary[] }>('/claims');
      setClaims(res.claims);
      setSelectedId((prev) => prev ?? (res.claims[0]?.id ?? null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load claims.');
    } finally {
      setLoadingList(false);
    }
  }, []);

  const loadDetail = useCallback(async (id: number) => {
    setLoadingDetail(true);
    setDetail(null);
    setError(null);
    try {
      const res = await apiFetch<ClaimDetailResponse>(`/claims/${id}`);
      setDetail(res);
      const initAnswers: Record<number, string> = {};
      for (const q of res.questions) {
        initAnswers[q.id] = q.response?.responseText ?? '';
      }
      setAnswers(initAnswers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load claim detail.');
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    loadClaims();
  }, [loadClaims]);

  useEffect(() => {
    if (initialClaimId) setSelectedId(initialClaimId);
  }, [initialClaimId]);

  useEffect(() => {
    if (selectedId) loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const handleSubmitAnswers = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setError(null);
    setMessage(null);
    try {
      const payload = detail.questions.map((q) => ({
        questionId: q.id,
        responseText: answers[q.id] ?? '',
      }));
      await apiFetch(`/claims/${detail.claim.id}/responses`, {
        method: 'POST',
        body: JSON.stringify({ answers: payload }),
      });
      setMessage('Verification responses submitted for mandatory Staff rubric review.');
      await Promise.all([loadClaims(), loadDetail(detail.claim.id)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit responses.');
    }
  };

  const handleAddQuestion = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setError(null);
    try {
      await apiFetch(`/claims/${detail.claim.id}/questions`, {
        method: 'POST',
        body: JSON.stringify({
          questionText: newQuestionText,
          expectedAnswerRef: newExpectedRef,
        }),
      });
      setNewQuestionText('');
      setNewExpectedRef('');
      setMessage('Custom blind verification question added.');
      await loadDetail(detail.claim.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add question.');
    }
  };

  const handleStaffDecision = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setError(null);
    setMessage(null);
    try {
      await apiFetch(`/claims/${detail.claim.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          staffRating,
          reason: decisionReason,
        }),
      });
      setDecisionReason('');
      setMessage(`Claim decision recorded: ${decision} (${staffRating}).`);
      await Promise.all([loadClaims(), loadDetail(detail.claim.id)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit staff decision.');
    }
  };

  const handleSchedulePickup = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail?.recovery) return;
    setError(null);
    const parsedSchedule = new Date(scheduleTime);
    if (Number.isNaN(parsedSchedule.getTime())) {
      setError('Please select a valid pickup date and time.');
      return;
    }
    try {
      await apiFetch(`/recoveries/${detail.recovery.id}/schedule`, {
        method: 'POST',
        body: JSON.stringify({
          scheduledAt: parsedSchedule.toISOString(),
        }),
      });
      setMessage('Desk pickup appointment scheduled.');
      await Promise.all([loadClaims(), loadDetail(detail.claim.id)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to schedule pickup.');
    }
  };

  const getStepIndex = (status: string): number => {
    if (status === 'DRAFT' || status === 'SUBMITTED' || status === 'MORE_INFO_REQUESTED') return 1;
    if (status === 'UNDER_REVIEW') return 2;
    if (status === 'APPROVED' || status === 'REJECTED') return 3;
    return 0;
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#0f0f12] border border-zinc-800 text-white rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-mono text-teal-400 font-semibold">
            STEP 03 · BLIND OWNERSHIP VERIFICATION
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold">
            Ownership Verification & Claims
          </h1>
          <p className="mt-1 text-sm text-zinc-300 max-w-2xl">
            Claimants answer neutral questions derived from private report details. Expected answers remain strictly hidden from claimants, and only Staff can authorize release.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-zinc-200 bg-[#18181b] border border-zinc-700 rounded-lg px-3.5 py-2.5 shrink-0">
          <Lock className="w-4 h-4 text-teal-400 shrink-0" aria-hidden="true" />
          <span>Zero expected-answer exposure</span>
        </div>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Claims Sidebar List */}
        <div className="lg:col-span-4 bg-[#131317] border border-zinc-800 rounded-xl divide-y divide-zinc-800 overflow-hidden">
          <div className="px-4 py-3 bg-[#0f0f12] text-xs font-semibold text-white">
            Active & Past Claims ({claims.length})
          </div>
          {loadingList ? (
            <div className="p-6 text-xs text-zinc-400">Loading claims...</div>
          ) : claims.length === 0 ? (
            <div className="p-6 text-xs text-zinc-400">
              No claims initiated yet. Promote or select a candidate match to begin verification.
            </div>
          ) : (
            claims.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedId(c.id)}
                className={`w-full text-left p-4 transition-colors cursor-pointer ${
                  selectedId === c.id ? 'bg-teal-950/45' : 'hover:bg-[#18181b]/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`font-mono text-xs font-semibold ${selectedId === c.id ? 'text-teal-300' : 'text-teal-400'}`}>
                    CLAIM #{c.id}
                  </span>
                  <StatusText status={c.status} />
                </div>
                <div className="mt-1.5 text-sm font-semibold text-white truncate">
                  {c.foundTitle || `Match #${c.matchId}`}
                </div>
                <div className="mt-1 text-xs text-zinc-400">
                  {c.categoryName} · {c.foundZone}
                </div>
              </button>
            ))
          )}
        </div>

        {/* Claim Detail & Verification Form */}
        <div className="lg:col-span-8">
          {!selectedId || loadingDetail || !detail ? (
            <div className="bg-[#131317] border border-zinc-800 rounded-xl p-10 text-center text-sm text-zinc-400">
              {!selectedId
                ? 'Select a claim to inspect or complete verification.'
                : loadingDetail
                  ? 'Loading claim details...'
                  : 'Unable to load claim details.'}
            </div>
          ) : (
            <div className="bg-[#131317] border border-zinc-800 rounded-xl p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800 pb-4">
                <div>
                  <div className="text-xs font-mono text-zinc-400">
                    CLAIM #{detail.claim.id} · MATCH #{detail.match.id} ({detail.match.totalScore.toFixed(1)}% score)
                  </div>
                  <h2 className="mt-1 font-display text-lg font-bold text-white">
                    {detail.foundItem.title}
                  </h2>
                  <div className="mt-0.5 text-xs text-zinc-400">
                    {detail.foundItem.categoryName} · {detail.foundItem.locationName} · Custody: {detail.foundItem.custodyStatus}
                  </div>
                </div>
                <StatusText status={detail.claim.status} />
              </div>

              {/* Claim Lifecycle Progress Bar */}
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-2 text-xs">
                  {[
                    { idx: 1, label: '01. Blind Answers' },
                    { idx: 2, label: '02. Staff Rubric Review' },
                    { idx: 3, label: detail.claim.status === 'REJECTED' ? '03. Claim Closed' : '03. Desk Handover' },
                  ].map((step) => {
                    const currentStep = getStepIndex(detail.claim.status);
                    const reached = currentStep >= step.idx;
                    const isRejectedEnd = step.idx === 3 && detail.claim.status === 'REJECTED';
                    return (
                      <div key={step.idx} className="space-y-1.5">
                        <div
                          className={`h-1.5 rounded-full ${
                            isRejectedEnd
                              ? 'bg-red-500'
                              : reached
                                ? 'bg-teal-500'
                                : 'bg-zinc-800'
                          }`}
                        />
                        <div
                          className={`font-mono ${
                            reached ? 'font-semibold text-teal-400' : 'text-zinc-500'
                          }`}
                        >
                          {step.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Staff AI Hybrid Overlap Advisory Box */}
              {isStaff && detail.claim.aiOverlapSummary && (
                <div className="p-4 bg-[#0c0c0f] border border-zinc-800 rounded-lg space-y-2">
                  <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-teal-400" aria-hidden="true" />
                    <span>AI Hybrid Overlap Helper (Advisory Only — Staff Decision Mandatory)</span>
                  </div>
                  <p className="text-xs text-zinc-300">{detail.claim.aiOverlapSummary.summary}</p>
                  {detail.claim.aiOverlapSummary.overlapPoints.length > 0 && (
                    <div className="text-xs text-teal-300">
                      Overlap: {detail.claim.aiOverlapSummary.overlapPoints.join(' · ')}
                    </div>
                  )}
                  {detail.claim.aiOverlapSummary.discrepancyPoints.length > 0 && (
                    <div className="text-xs text-amber-300">
                      Discrepancies: {detail.claim.aiOverlapSummary.discrepancyPoints.join(' · ')}
                    </div>
                  )}
                </div>
              )}

              {/* Blind Questions & Responses */}
              <form onSubmit={handleSubmitAnswers} className="space-y-4">
                <h3 className="text-sm font-semibold text-white">
                  Blind Ownership Verification Questions
                </h3>
                {detail.questions.map((q, idx) => (
                  <div key={q.id} className="p-4 bg-[#0c0c0f] border border-zinc-800 rounded-lg space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor={`q-${q.id}`} className="text-sm font-medium text-zinc-100">
                        {idx + 1}. {q.questionText}
                      </label>
                      <span className="font-mono text-xs text-zinc-400">{q.sourceType}</span>
                    </div>

                    {isStaff && q.expectedAnswerRef && (
                      <div className="p-2.5 bg-teal-950/40 border border-teal-800/70 rounded text-xs text-teal-200">
                        Staff Reference (Hidden from Claimant):{' '}
                        <span className="font-mono font-semibold text-teal-100">{q.expectedAnswerRef}</span>
                      </div>
                    )}

                    {detail.claim.claimantId === currentUser.id &&
                    (detail.claim.status === 'DRAFT' ||
                      detail.claim.status === 'SUBMITTED' ||
                      detail.claim.status === 'MORE_INFO_REQUESTED') ? (
                      <textarea
                        id={`q-${q.id}`}
                        required
                        rows={2}
                        value={answers[q.id] ?? ''}
                        onChange={(e) =>
                          setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                        }
                        placeholder="Provide specific details from memory (never enter PINs or passwords)..."
                        className="w-full px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    ) : (
                      <div className="p-3 bg-[#18181b] rounded text-sm text-zinc-200">
                        {q.response ? q.response.responseText : 'Awaiting claimant response'}
                      </div>
                    )}
                  </div>
                ))}

                {detail.questions.length > 0 &&
                  detail.claim.claimantId === currentUser.id &&
                  (detail.claim.status === 'DRAFT' ||
                    detail.claim.status === 'SUBMITTED' ||
                    detail.claim.status === 'MORE_INFO_REQUESTED') && (
                    <button
                      type="submit"
                      className="px-5 py-2.5 bg-teal-700 hover:bg-teal-600 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                    >
                      Submit Verification Answers
                    </button>
                  )}
              </form>

              {/* Staff Custom Question & Rubric Decision */}
              {isStaff &&
                (detail.claim.status === 'SUBMITTED' ||
                  detail.claim.status === 'UNDER_REVIEW' ||
                  detail.claim.status === 'MORE_INFO_REQUESTED') && (
                  <div className="pt-5 border-t border-zinc-800 space-y-6">
                    <form onSubmit={handleAddQuestion} className="p-4 bg-[#0c0c0f] border border-zinc-800 rounded-lg space-y-3">
                      <div className="text-xs font-semibold text-white">
                        Add Staff Custom Blind Question
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          required
                          value={newQuestionText}
                          onChange={(e) => setNewQuestionText(e.target.value)}
                          placeholder="Neutral question for claimant"
                          className="px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                        <input
                          type="text"
                          required
                          value={newExpectedRef}
                          onChange={(e) => setNewExpectedRef(e.target.value)}
                          placeholder="Staff expected answer reference"
                          className="px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                      <button
                        type="submit"
                        className="px-3.5 py-1.5 bg-[#18181b] border border-zinc-700 hover:border-teal-500/60 hover:bg-[#222228] text-xs font-semibold text-zinc-100 rounded-lg cursor-pointer transition-colors"
                      >
                        Add Question
                      </button>
                    </form>

                    {detail.claim.status === 'UNDER_REVIEW' && (
                      <form onSubmit={handleStaffDecision} className="p-5 bg-[#0c0c0f] border border-zinc-700 rounded-xl space-y-4">
                        <div className="text-sm font-semibold text-white">
                          Mandatory Staff Rubric Decision
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-medium text-zinc-300 mb-1">
                              Evidence Consistency Rating
                            </label>
                            <select
                              value={staffRating}
                              onChange={(e) =>
                                setStaffRating(
                                  e.target.value as 'CONSISTENT' | 'INCONCLUSIVE' | 'INCONSISTENT',
                                )
                              }
                              className="w-full px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                            >
                              <option value="CONSISTENT">Consistent with Private Cues</option>
                              <option value="INCONCLUSIVE">Inconclusive — Needs Clarification</option>
                              <option value="INCONSISTENT">Inconsistent / Mismatch</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-zinc-300 mb-1">
                              Claim Decision
                            </label>
                            <select
                              value={decision}
                              onChange={(e) =>
                                setDecision(
                                  e.target.value as 'APPROVED' | 'MORE_INFO_REQUESTED' | 'REJECTED',
                                )
                              }
                              className="w-full px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                            >
                              <option value="APPROVED">Approve & Open Handover</option>
                              <option value="MORE_INFO_REQUESTED">Request More Evidence</option>
                              <option value="REJECTED">Reject Claim</option>
                            </select>
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-zinc-300 mb-1">
                            Logged Staff Rationale
                          </label>
                          <textarea
                            required
                            minLength={5}
                            rows={2}
                            value={decisionReason}
                            onChange={(e) => setDecisionReason(e.target.value)}
                            placeholder="Document comparison against private cues for the immutable audit trail..."
                            className="w-full px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
                          />
                        </div>
                        <button
                          type="submit"
                          className="px-5 py-2.5 bg-teal-700 hover:bg-teal-600 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                        >
                          Record Staff Decision
                        </button>
                      </form>
                    )}
                  </div>
                )}

              {/* Recovery & Handover Card once Approved */}
              {detail.recovery && (
                <div className="p-5 bg-teal-950/40 border border-teal-800/70 rounded-xl space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold text-white">
                      Approved Desk Handover
                    </div>
                    <StatusText status={detail.recovery.status} />
                  </div>
                  <div className="text-xs text-zinc-200 space-y-1">
                    <div>
                      Collection Token:{' '}
                      <span className="font-mono font-bold text-sm text-teal-300">
                        {detail.recovery.collectionCode}
                      </span>
                    </div>
                    <div>
                      Custody Desk: {detail.foundItem.locationName}{' '}
                      {detail.foundItem.deskHours ? `(${detail.foundItem.deskHours})` : ''}
                    </div>
                    {detail.recovery.scheduledAt && (
                      <div>
                        Scheduled Pickup:{' '}
                        <span className="font-mono text-white">
                          {new Date(detail.recovery.scheduledAt).toLocaleString()}
                        </span>
                      </div>
                    )}
                  </div>

                  {detail.recovery.status === 'PENDING_SCHEDULE' && (
                    <form onSubmit={handleSchedulePickup} className="pt-2 flex flex-wrap items-center gap-3">
                      <input
                        type="datetime-local"
                        required
                        value={scheduleTime}
                        onChange={(e) => setScheduleTime(e.target.value)}
                        className="px-3 py-1.5 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-xs text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                      <button
                        type="submit"
                        className="px-4 py-1.5 bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        Book Desk Pickup
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
