import { useCallback, useEffect, useMemo, useState } from 'react';
import { Clock, EyeOff, RotateCcw, Search, Shield, Sparkles, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { Category, LocationZone, ReportSummary, UserProfile } from '../types/smartfind.ts';
import { formatRelativeTime, StatusText } from '../components/StatusText.tsx';

interface BrowsePageProps {
  currentUser: UserProfile | null;
  categories: Category[];
  locations: LocationZone[];
  onRefreshMatches?: () => void;
}

export function BrowsePage({
  currentUser,
  categories,
  locations,
  onRefreshMatches,
}: BrowsePageProps) {
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'LOST' | 'FOUND'>('ALL');
  const [categoryId, setCategoryId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [statusFilter, setStatusFilter] = useState('ACTIVE');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'title'>('newest');

  const [selectedReportId, setSelectedReportId] = useState<number | null>(null);
  const [detail, setDetail] = useState<(ReportSummary & { images?: Array<{ id: number; url: string; exifStripped: boolean }> }) | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('limit', '50');
      if (q.trim()) params.set('q', q.trim());
      if (typeFilter !== 'ALL') params.set('type', typeFilter);
      if (categoryId) params.set('categoryId', categoryId);
      if (locationId) params.set('locationId', locationId);
      if (statusFilter) params.set('status', statusFilter);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);

      const res = await apiFetch<{ reports: ReportSummary[] }>(`/reports?${params.toString()}`);
      setReports(res.reports);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load registry.');
    } finally {
      setLoading(false);
    }
  }, [q, typeFilter, categoryId, locationId, statusFilter, dateFrom, dateTo]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  useEffect(() => {
    if (selectedReportId === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedReportId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedReportId]);

  const sortedReports = useMemo(() => {
    const copy = [...reports];
    if (sortBy === 'oldest') {
      copy.sort((a, b) => new Date(a.incidentAt).getTime() - new Date(b.incidentAt).getTime());
    } else if (sortBy === 'title') {
      copy.sort((a, b) => a.item.title.localeCompare(b.item.title));
    } else {
      copy.sort((a, b) => new Date(b.incidentAt).getTime() - new Date(a.incidentAt).getTime());
    }
    return copy;
  }, [reports, sortBy]);

  const hasActiveFilters =
    Boolean(q) || typeFilter !== 'ALL' || Boolean(categoryId) || Boolean(locationId) || statusFilter !== 'ACTIVE' || Boolean(dateFrom) || Boolean(dateTo);

  const resetFilters = () => {
    setQ('');
    setTypeFilter('ALL');
    setCategoryId('');
    setLocationId('');
    setStatusFilter('ACTIVE');
    setDateFrom('');
    setDateTo('');
  };

  const openDetail = async (id: number) => {
    setSelectedReportId(id);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    setActionMsg(null);
    try {
      const res = await apiFetch<{
        report: ReportSummary & { images?: Array<{ id: number; url: string; exifStripped: boolean }> };
      }>(`/reports/${id}`);
      setDetail(res.report);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Failed to load report detail.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleRunMatching = async (reportId: number) => {
    setActionMsg(null);
    try {
      const res = await apiFetch<{ count: number }>(`/matching/run/${reportId}`, {
        method: 'POST',
      });
      setActionMsg(`Matching complete: ${res.count} candidate match(es) ranked.`);
      onRefreshMatches?.();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Matching failed.');
    }
  };

  const handleMergeDuplicate = async (duplicateId: number, primaryId: number) => {
    try {
      await apiFetch('/admin/reports/merge-duplicate', {
        method: 'POST',
        body: JSON.stringify({ duplicateReportId: duplicateId, primaryReportId: primaryId }),
      });
      setActionMsg(`Report #${duplicateId} linked as duplicate of #${primaryId}.`);
      loadReports();
      if (selectedReportId) openDetail(selectedReportId);
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Duplicate merge failed.');
    }
  };

  const handleWithdraw = async (reportId: number) => {
    try {
      await apiFetch(`/reports/${reportId}/withdraw`, { method: 'POST' });
      setActionMsg('Report withdrawn.');
      setSelectedReportId(null);
      loadReports();
    } catch (err) {
      setActionMsg(err instanceof Error ? err.message : 'Withdraw failed.');
    }
  };

  const isStaff = currentUser?.role === 'STAFF' || currentUser?.role === 'ADMIN';

  return (
    <div className="max-w-7xl mx-auto px-6 py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            Browse & <span className="text-teal-400">Search Registry</span>
          </h1>
          <p className="mt-1 text-sm text-zinc-300">
            Showing <span className="font-mono tabular-nums font-semibold text-white">{sortedReports.length}</span> record(s). Found-item photos and private verification cues remain masked publicly.
          </p>
        </div>

        <div className="flex items-center gap-3 self-start">
          <div className="flex items-center gap-1 p-1 bg-[#131317] border border-zinc-800 rounded-lg">
            {(['ALL', 'LOST', 'FOUND'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  typeFilter === t
                    ? 'bg-teal-700 text-white'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                {t === 'ALL' ? 'All Reports' : t === 'LOST' ? 'Lost Items' : 'Found Items'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Quick Category Filter Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setCategoryId('')}
          className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            categoryId === ''
              ? 'bg-teal-700 border-teal-600 text-white'
              : 'bg-[#131317] border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-white'
          }`}
        >
          All Categories
        </button>
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCategoryId(String(c.id))}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              categoryId === String(c.id)
                ? 'bg-teal-700 border-teal-600 text-white'
                : 'bg-[#131317] border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-white'
            }`}
          >
            {c.name}
          </button>
        ))}
      </div>

      {/* Multi-Facet Search & Filter Bar */}
      <div className="bg-[#131317] border border-zinc-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="lg:col-span-2 relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" aria-hidden="true" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search item name, brand, colour..."
            className="w-full pl-9 pr-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>

        <select
          value={locationId}
          onChange={(e) => setLocationId(e.target.value)}
          aria-label="Filter by location zone"
          className="px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
        >
          <option value="">All Campus Zones</option>
          {locations.map((z) => (
            <option key={z.id} value={z.id}>
              {z.zoneCode} — {z.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
          className="px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
        >
          <option value="">Any Status</option>
          <option value="ACTIVE">Active</option>
          <option value="IN_RECOVERY">In Recovery</option>
          <option value="CLOSED">Closed</option>
          <option value="DUPLICATE">Duplicate</option>
        </select>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'newest' | 'oldest' | 'title')}
          aria-label="Sort reports"
          className="px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
        >
          <option value="newest">Newest Incident First</option>
          <option value="oldest">Oldest Incident First</option>
          <option value="title">Title (A–Z)</option>
        </select>

        <div className="flex items-center gap-1.5">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="From date"
            title="From date"
            className="w-full min-w-0 px-2 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-xs text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="To date"
            title="To date"
            className="w-full min-w-0 px-2 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-xs text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              title="Reset all filters"
              className="p-2 bg-[#18181b] border border-zinc-700 rounded-lg text-zinc-300 hover:text-white hover:border-teal-500/60 cursor-pointer shrink-0 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" aria-live="polite" className="p-4 bg-red-950/60 border border-red-800/70 rounded-lg text-sm text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-56 bg-[#131317] border border-zinc-800 rounded-xl p-5 animate-pulse">
              <div className="h-4 w-1/3 bg-zinc-800 rounded mb-3" />
              <div className="h-5 w-3/4 bg-zinc-800 rounded mb-2" />
              <div className="h-16 w-full bg-zinc-800/60 rounded" />
            </div>
          ))}
        </div>
      ) : sortedReports.length === 0 ? (
        <div className="bg-[#131317] border border-zinc-800 rounded-xl p-12 text-center">
          <p className="text-base font-semibold text-white">No matching reports found</p>
          <p className="mt-1 text-sm text-zinc-400">
            Adjust your search keywords, category, date range, or campus zone filters.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-4 px-4 py-2 bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {sortedReports.map((rep) => (
            <button
              key={rep.id}
              type="button"
              onClick={() => openDetail(rep.id)}
              className="text-left bg-[#131317] border border-zinc-800 hover:border-teal-500/60 rounded-xl overflow-hidden transition-colors flex flex-col cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
            >
              {rep.imageUrl ? (
                <div className="h-44 w-full bg-[#0a0a0d] overflow-hidden border-b border-zinc-800">
                  <img
                    src={rep.imageUrl}
                    alt={rep.item.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : rep.imageMasked ? (
                <div className="h-44 w-full bg-[#0f0f12] border-b border-zinc-800 flex flex-col items-center justify-center p-4 text-center">
                  <EyeOff className="w-6 h-6 text-teal-400 mb-2" aria-hidden="true" />
                  <div className="text-xs font-semibold text-zinc-100">Found Photo Protected</div>
                  <div className="text-xs text-zinc-400 mt-0.5">
                    Withheld from public browse to prevent claim fishing
                  </div>
                </div>
              ) : null}

              <div className="p-5 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                    <span className={`font-mono font-semibold ${rep.reportType === 'LOST' ? 'text-amber-400' : 'text-teal-400'}`}>
                      {rep.reportType} · #{rep.id}
                    </span>
                    <StatusText status={rep.status} />
                  </div>

                  <h3 className="mt-2 font-display text-base font-semibold text-white line-clamp-1">
                    {rep.item.title}
                  </h3>

                  <div className="mt-1 text-xs text-zinc-400 flex items-center gap-1.5 flex-wrap">
                    <span>{rep.category.name}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-zinc-300">{rep.location.zoneCode}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatRelativeTime(rep.incidentAt)}</span>
                  </div>

                  <p className="mt-3 text-sm text-zinc-300 line-clamp-2">
                    {rep.item.publicDescription}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-zinc-800/80 flex items-center justify-between text-xs text-zinc-400">
                  <span>
                    {rep.item.brand || 'Unbranded'}
                    {rep.item.colour ? ` · ${rep.item.colour}` : ''}
                  </span>
                  <span className="text-teal-400 font-semibold">Inspect record →</span>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Detailed Inspection Modal */}
      {selectedReportId !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="browse-modal-title"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-[#131317] border border-zinc-700 rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl shadow-black/70">
            <div className="bg-[#0f0f12] px-6 py-4 text-white border-b border-zinc-800 flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-mono text-teal-400 font-semibold">
                  {detail ? `${detail.reportType} REPORT #${detail.id}` : `REPORT #${selectedReportId}`}
                </div>
                <h2 id="browse-modal-title" className="mt-1 font-display text-xl font-bold">
                  {detail ? detail.item.title : 'Loading report...'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReportId(null)}
                className="p-1.5 text-zinc-300 hover:text-white rounded-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                aria-label="Close detail"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailError ? (
              <div className="p-8 space-y-4">
                <div className="p-4 bg-red-950/60 border border-red-800/70 rounded-lg text-sm text-red-200">
                  {detailError}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setSelectedReportId(null)}
                    className="px-4 py-2 text-xs font-medium text-zinc-300 hover:text-white cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : detailLoading || !detail ? (
              <div className="p-12 text-center text-sm text-zinc-400">Loading details...</div>
            ) : (
              <div className="p-6 space-y-5">
                {actionMsg && (
                  <div className="p-3 bg-teal-950/50 border border-teal-800/70 rounded-lg text-xs text-teal-200">
                    {actionMsg}
                  </div>
                )}

                {detail.images && detail.images.length > 0 ? (
                  <div className="rounded-lg overflow-hidden border border-zinc-800 bg-[#0a0a0d]">
                    <img
                      src={detail.images[0].url}
                      alt={detail.item.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-64 object-cover"
                    />
                    <div className="px-3 py-2 bg-[#18181b] border-t border-zinc-800 text-xs text-zinc-300 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5">
                        <Shield className="w-3.5 h-3.5 text-teal-400" />
                        <span>EXIF GPS metadata stripped server-side</span>
                      </span>
                      <span className="font-mono text-zinc-400">Signed URL active</span>
                    </div>
                  </div>
                ) : detail.imageMasked ? (
                  <div className="p-4 bg-[#18181b] border border-zinc-700 rounded-lg text-xs text-zinc-300 flex items-center gap-2.5">
                    <EyeOff className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>
                      Found-item photograph is withheld from public view to ensure claimants prove ownership independently.
                    </span>
                  </div>
                ) : null}

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm bg-[#0c0c0f] p-4 rounded-lg border border-zinc-800">
                  <div>
                    <div className="text-xs text-zinc-400">Category</div>
                    <div className="font-medium text-white">{detail.category.name}</div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-400">Campus Zone</div>
                    <div className="font-medium text-white">
                      <span className="font-mono text-teal-400">{detail.location.zoneCode}</span> · {detail.location.name}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-400">Incident Timestamp</div>
                    <div className="font-mono text-xs text-zinc-200 tabular-nums mt-0.5">
                      {new Date(detail.incidentAt).toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-400">Brand / Colour</div>
                    <div className="font-medium text-white">
                      {detail.item.brand || '—'} / {detail.item.colour || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-400">Custody Desk</div>
                    <div className="font-medium text-white">{detail.custodyStatus}</div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-400">Desk Hours</div>
                    <div className="text-xs text-zinc-300 inline-flex items-center gap-1 mt-0.5">
                      <Clock className="w-3 h-3 text-zinc-400" />
                      <span>{detail.location.deskHours || '24/7 Drop'}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-medium text-zinc-400">Public Description</span>
                    <StatusText status={detail.status} />
                  </div>
                  <p className="text-sm text-zinc-200 leading-relaxed">{detail.item.publicDescription}</p>
                </div>

                {detail.item.privateAttributes && detail.item.privateAttributes.length > 0 && (
                  <div className="p-4 bg-[#18181b] border border-zinc-700 rounded-lg">
                    <div className="text-xs font-semibold text-teal-400 mb-2">
                      Private Distinguishing Attributes (Owner & Staff Access Logged)
                    </div>
                    <dl className="space-y-1.5 text-xs">
                      {detail.item.privateAttributes.map((attr, idx) => (
                        <div key={idx} className="flex justify-between gap-4 border-b border-zinc-700/70 pb-1 last:border-0 last:pb-0">
                          <dt className="text-zinc-300 font-medium">{attr.label}</dt>
                          <dd className="text-white font-mono text-right">{attr.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}

                {isStaff && detail.potentialDuplicates && detail.potentialDuplicates.length > 0 && (
                  <div className="p-4 bg-amber-950/50 border border-amber-800/70 rounded-lg">
                    <div className="text-xs font-semibold text-amber-300 mb-2">
                      Potential Duplicate Reports Detected (Same Type)
                    </div>
                    <div className="space-y-2">
                      {detail.potentialDuplicates.map((dup) => (
                        <div key={dup.id} className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-amber-200">
                            #{dup.id} · {dup.title} ({dup.zoneCode}) —{' '}
                            <span className="font-mono tabular-nums">{dup.similarity.toFixed(0)}%</span> overlap
                          </span>
                          <button
                            type="button"
                            onClick={() => handleMergeDuplicate(dup.id, detail.id)}
                            className="px-2.5 py-1 bg-[#131317] border border-amber-700 rounded text-amber-200 font-medium hover:bg-amber-900/60 cursor-pointer"
                          >
                            Link Duplicate
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-4 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    {currentUser && detail.status === 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() => handleRunMatching(detail.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Run AI Candidate Matching</span>
                      </button>
                    )}
                    {detail.isOwner && detail.status === 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() => handleWithdraw(detail.id)}
                        className="px-3.5 py-2 bg-[#18181b] border border-zinc-700 text-zinc-200 hover:bg-zinc-800 text-xs font-medium rounded-lg cursor-pointer"
                      >
                        Withdraw Report
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedReportId(null)}
                    className="px-4 py-2 text-xs font-medium text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
