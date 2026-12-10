import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../lib/api.ts';
import type {
  AdminMetrics,
  AuditEventItem,
  Category,
  LocationZone,
  UserProfile,
} from '../types/smartfind.ts';

interface AdminDashboardPageProps {
  categories: Category[];
  locations: LocationZone[];
  onMetaUpdated: () => void;
}

export function AdminDashboardPage({
  categories,
  locations,
  onMetaUpdated,
}: AdminDashboardPageProps) {
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditEventItem[]>([]);
  const [activeTab, setActiveTab] = useState<'overview' | 'users' | 'taxonomy' | 'audit'>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create Staff/User form
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'USER' | 'STAFF' | 'ADMIN'>('STAFF');

  // New location zone form
  const [zoneName, setZoneName] = useState('');
  const [zoneCode, setZoneCode] = useState('');
  const [deskHours, setDeskHours] = useState('');

  // New category form
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catHints, setCatHints] = useState('');

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mRes, uRes, aRes] = await Promise.all([
        apiFetch<AdminMetrics>('/admin/metrics'),
        apiFetch<{ users: UserProfile[] }>('/admin/users'),
        apiFetch<{ auditEvents: AuditEventItem[] }>('/admin/audit-events'),
      ]);
      setMetrics(mRes);
      setUsersList(uRes.users);
      setAuditLogs(aRes.auditEvents);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin console.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const handleRoleChange = async (userId: number, role: 'USER' | 'STAFF' | 'ADMIN', accountStatus?: 'ACTIVE' | 'SUSPENDED') => {
    setNotice(null);
    setError(null);
    try {
      await apiFetch(`/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role, accountStatus }),
      });
      setNotice('User role/status updated and logged in audit trail.');
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Role update failed.');
    }
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);
    try {
      await apiFetch('/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          email: newEmail,
          password: newPassword,
          role: newRole,
        }),
      });
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setNotice(`Created ${newRole} account successfully.`);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    }
  };

  const handleAddZone = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);
    try {
      await apiFetch('/admin/locations', {
        method: 'POST',
        body: JSON.stringify({ name: zoneName, zoneCode, deskHours: deskHours || undefined }),
      });
      setZoneName('');
      setZoneCode('');
      setDeskHours('');
      setNotice('Campus location zone added.');
      onMetaUpdated();
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add location zone.');
    }
  };

  const handleAddCategory = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setError(null);
    try {
      const hints = catHints
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await apiFetch('/admin/categories', {
        method: 'POST',
        body: JSON.stringify({
          name: catName,
          description: catDesc,
          promptHints: hints.length > 0 ? hints : ['Unique marking or accessory'],
        }),
      });
      setCatName('');
      setCatDesc('');
      setCatHints('');
      setNotice('Item category added.');
      onMetaUpdated();
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add category.');
    }
  };

  const handleRetentionPurge = async () => {
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch<{ closedReportsChecked: number; purgedImages: number }>(
        '/admin/retention-purge',
        { method: 'POST' },
      );
      setNotice(
        `Retention purge checked ${res.closedReportsChecked} closed report(s) >30 days old and purged ${res.purgedImages} image(s).`,
      );
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retention purge failed.');
    }
  };

  if (loading || !metrics) {
    return <div className="h-64 bg-[#131317] border border-zinc-800 rounded-xl animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Admin Operations, <span className="text-teal-400">Evaluation & Audit</span>
          </h1>
          <p className="mt-1 text-sm text-zinc-300">
            Manage users, staff roles, campus location zones, category thresholds, AI evaluation metrics, and immutable audit logs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#131317] border border-zinc-800 rounded-lg self-start">
          {(
            [
              ['overview', 'Metrics & Eval'],
              ['users', 'Users & Staff'],
              ['taxonomy', 'Zones & Categories'],
              ['audit', 'Audit History'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === id
                  ? 'bg-teal-700 text-white'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-950/60 border border-red-800/70 rounded-lg text-sm text-red-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-4 bg-teal-950/50 border border-teal-800/70 rounded-lg text-sm text-teal-200">
          {notice}
        </div>
      )}

      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Operational KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            {[
              { label: 'Total Lost', val: metrics.summary.totalLost },
              { label: 'Total Found', val: metrics.summary.totalFound },
              { label: 'Candidate Matches', val: metrics.summary.potentialMatches },
              { label: 'Pending Claims', val: metrics.summary.pendingClaims },
              { label: 'Recovered Items', val: metrics.summary.recoveredItems },
              { label: 'Recovery Rate', val: `${metrics.summary.recoveryRate}%`, highlight: true },
            ].map((kpi) => (
              <div key={kpi.label} className="bg-[#131317] border border-zinc-800 rounded-xl p-4">
                <div className="text-xs text-zinc-400">{kpi.label}</div>
                <div className={`mt-1.5 font-mono tabular-nums text-2xl font-bold ${kpi.highlight ? 'text-teal-400' : 'text-white'}`}>
                  {kpi.val}
                </div>
              </div>
            ))}
          </div>

          {/* Labelled Holdout AI Evaluation Report */}
          <section className="bg-[#131317] border border-zinc-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Labelled Evaluation Benchmark (Missing-Aware Hybrid Ranker)
                </h2>
                <p className="text-xs text-zinc-400">
                  Measured across {metrics.evaluation.labelledPositivePairs} labelled positive pairs and 5 hard negative campus edge cases.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRetentionPurge}
                className="px-3.5 py-2 border border-zinc-700 bg-[#18181b] hover:border-teal-500/60 hover:bg-[#222228] text-xs font-semibold text-zinc-100 rounded-lg cursor-pointer self-start transition-colors"
              >
                Run 30-Day Closed Retention Purge
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 border border-zinc-800 rounded-lg bg-[#0c0c0f]">
                <div className="text-xs text-zinc-400">Recall@5</div>
                <div className="mt-1 font-mono tabular-nums text-xl font-bold text-teal-400">
                  {metrics.evaluation.recallAt5}%
                </div>
              </div>
              <div className="p-4 border border-zinc-800 rounded-lg bg-[#0c0c0f]">
                <div className="text-xs text-zinc-400">Precision@5</div>
                <div className="mt-1 font-mono tabular-nums text-xl font-bold text-teal-400">
                  {metrics.evaluation.precisionAt5}%
                </div>
              </div>
              <div className="p-4 border border-zinc-800 rounded-lg bg-[#0c0c0f]">
                <div className="text-xs text-zinc-400">Top-1 Accuracy</div>
                <div className="mt-1 font-mono tabular-nums text-xl font-bold text-white">
                  {metrics.evaluation.top1Accuracy}%
                </div>
              </div>
              <div className="p-4 border border-zinc-800 rounded-lg bg-[#0c0c0f]">
                <div className="text-xs text-zinc-400">False-Positive Rate</div>
                <div className="mt-1 font-mono tabular-nums text-xl font-bold text-amber-400">
                  {metrics.evaluation.falsePositiveRate}%
                </div>
              </div>
            </div>
          </section>

          {/* Breakdown Tables */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-[#131317] border border-zinc-800 rounded-xl p-6">
              <h3 className="font-display text-sm font-semibold text-white">
                Report Volume by Category
              </h3>
              <table className="mt-3 w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-zinc-400">
                    <th className="py-2 font-medium">Category</th>
                    <th className="py-2 font-medium text-right">Lost</th>
                    <th className="py-2 font-medium text-right">Found</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80">
                  {metrics.byCategory.map((c) => (
                    <tr key={c.name} className="hover:bg-[#18181b]/80 transition-colors">
                      <td className="py-2 font-medium text-zinc-100">{c.name}</td>
                      <td className="py-2 text-right font-mono tabular-nums text-amber-300">{c.lost}</td>
                      <td className="py-2 text-right font-mono tabular-nums text-teal-300">{c.found}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="bg-[#131317] border border-zinc-800 rounded-xl p-6">
              <h3 className="font-display text-sm font-semibold text-white">
                Report Volume by Campus Zone
              </h3>
              <table className="mt-3 w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-zinc-400">
                    <th className="py-2 font-medium">Zone</th>
                    <th className="py-2 font-medium">Location Name</th>
                    <th className="py-2 font-medium text-right">Reports</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80">
                  {metrics.byZone.map((z) => (
                    <tr key={z.zoneCode} className="hover:bg-[#18181b]/80 transition-colors">
                      <td className="py-2 font-mono font-semibold text-teal-400">{z.zoneCode}</td>
                      <td className="py-2 text-zinc-100">{z.name}</td>
                      <td className="py-2 text-right font-mono tabular-nums text-zinc-300">{z.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </div>
      )}

      {activeTab === 'users' && (
        <div className="space-y-6">
          <form onSubmit={handleCreateUser} className="bg-[#131317] border border-zinc-800 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-white">
              Provision Staff or Standard User Account
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Full Name"
                className="px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <input
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="Email address"
                className="px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Password (8+ chars)"
                className="px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as 'USER' | 'STAFF' | 'ADMIN')}
                className="px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                <option value="STAFF">Staff (Desk Verifier)</option>
                <option value="USER">Standard User</option>
                <option value="ADMIN">Administrator</option>
              </select>
            </div>
            <button
              type="submit"
              className="px-4 py-2 bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
            >
              Create Account
            </button>
          </form>

          <section className="bg-[#131317] border border-zinc-800 rounded-xl p-6 overflow-x-auto">
            <h2 className="font-display text-base font-semibold text-white mb-4">
              Registered Users & Role Assignments ({usersList.length})
            </h2>
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-800 text-xs text-zinc-400">
                  <th className="py-2 font-medium">Name</th>
                  <th className="py-2 font-medium">Email</th>
                  <th className="py-2 font-medium">Role</th>
                  <th className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {usersList.map((u) => (
                  <tr key={u.id} className="hover:bg-[#18181b]/80 transition-colors">
                    <td className="py-2.5 font-medium text-white">{u.name}</td>
                    <td className="py-2.5 text-xs text-zinc-300">{u.email}</td>
                    <td className="py-2.5">
                      <select
                        value={u.role}
                        onChange={(e) =>
                          handleRoleChange(u.id, e.target.value as 'USER' | 'STAFF' | 'ADMIN')
                        }
                        aria-label={`Role for ${u.email}`}
                        className="px-2.5 py-1 bg-[#0a0a0d] border border-zinc-700 rounded text-xs text-zinc-100 font-mono focus:outline-none focus:ring-2 focus:ring-teal-500"
                      >
                        <option value="USER">USER</option>
                        <option value="STAFF">STAFF</option>
                        <option value="ADMIN">ADMIN</option>
                      </select>
                    </td>
                    <td className="py-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          handleRoleChange(
                            u.id,
                            u.role,
                            u.accountStatus === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                          )
                        }
                        className={`text-xs font-mono underline cursor-pointer ${
                          u.accountStatus === 'ACTIVE' ? 'text-teal-400 hover:text-teal-300' : 'text-red-400 hover:text-red-300'
                        }`}
                      >
                        {u.accountStatus}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}

      {activeTab === 'taxonomy' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-[#131317] border border-zinc-800 rounded-xl p-6 space-y-5">
            <h2 className="font-display text-base font-semibold text-white">
              Campus Location Zones ({locations.length})
            </h2>
            <form onSubmit={handleAddZone} className="space-y-3 p-4 bg-[#0c0c0f] border border-zinc-800 rounded-lg">
              <div className="text-xs font-semibold text-zinc-100">Add Location Zone</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={zoneCode}
                  onChange={(e) => setZoneCode(e.target.value)}
                  placeholder="Code (e.g. BIO-01)"
                  className="px-3 py-1.5 bg-[#0a0a0d] border border-zinc-700 rounded text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
                <input
                  type="text"
                  required
                  value={zoneName}
                  onChange={(e) => setZoneName(e.target.value)}
                  placeholder="Building / Desk Name"
                  className="sm:col-span-2 px-3 py-1.5 bg-[#0a0a0d] border border-zinc-700 rounded text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
              <input
                type="text"
                value={deskHours}
                onChange={(e) => setDeskHours(e.target.value)}
                placeholder="Desk Hours (optional)"
                className="w-full px-3 py-1.5 bg-[#0a0a0d] border border-zinc-700 rounded text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <button
                type="submit"
                className="px-4 py-1.5 bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Add Zone
              </button>
            </form>

            <div className="divide-y divide-zinc-800/80 text-xs">
              {locations.map((z) => (
                <div key={z.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-mono font-semibold text-teal-400">{z.zoneCode}</span>
                    {' · '}
                    <span className="text-zinc-100">{z.name}</span>
                  </div>
                  <span className="text-zinc-400">{z.deskHours || '24/7 Drop'}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-[#131317] border border-zinc-800 rounded-xl p-6 space-y-5">
            <h2 className="font-display text-base font-semibold text-white">
              Item Categories & Prompt Hints ({categories.length})
            </h2>
            <form onSubmit={handleAddCategory} className="space-y-3 p-4 bg-[#0c0c0f] border border-zinc-800 rounded-lg">
              <div className="text-xs font-semibold text-zinc-100">Add Item Category</div>
              <input
                type="text"
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Category name"
                className="w-full px-3 py-1.5 bg-[#0a0a0d] border border-zinc-700 rounded text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <input
                type="text"
                required
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                placeholder="Short description"
                className="w-full px-3 py-1.5 bg-[#0a0a0d] border border-zinc-700 rounded text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <input
                type="text"
                value={catHints}
                onChange={(e) => setCatHints(e.target.value)}
                placeholder="Private cue prompts (comma separated)"
                className="w-full px-3 py-1.5 bg-[#0a0a0d] border border-zinc-700 rounded text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <button
                type="submit"
                className="px-4 py-1.5 bg-teal-700 hover:bg-teal-600 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Add Category
              </button>
            </form>

            <div className="divide-y divide-zinc-800/80 text-xs">
              {categories.map((c) => (
                <div key={c.id} className="py-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">{c.name}</span>
                    <span className="font-mono text-teal-400">Threshold: {c.threshold}%</span>
                  </div>
                  <div className="text-zinc-400 mt-0.5">{c.description}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'audit' && (
        <section className="bg-[#131317] border border-zinc-800 rounded-xl p-6 overflow-x-auto">
          <h2 className="font-display text-base font-semibold text-white mb-4">
            Immutable Audit History ({auditLogs.length})
          </h2>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-800 text-zinc-400">
                <th className="py-2 font-medium">Timestamp</th>
                <th className="py-2 font-medium">Actor</th>
                <th className="py-2 font-medium">Action</th>
                <th className="py-2 font-medium">Entity</th>
                <th className="py-2 font-medium">Metadata</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80">
              {auditLogs.map((ev) => (
                <tr key={ev.id} className="hover:bg-[#18181b]/80 transition-colors">
                  <td className="py-2.5 font-mono tabular-nums text-zinc-400 whitespace-nowrap">
                    {new Date(ev.timestamp).toLocaleString()}
                  </td>
                  <td className="py-2.5 text-zinc-100">
                    {ev.actorName} <span className="font-mono text-zinc-400">({ev.actorRole})</span>
                  </td>
                  <td className="py-2.5 font-mono font-semibold text-teal-400">{ev.action}</td>
                  <td className="py-2.5 font-mono text-zinc-300">
                    {ev.entityType} #{ev.entityId}
                  </td>
                  <td className="py-2.5 font-mono text-zinc-400 max-w-xs truncate">
                    {ev.metadata ? JSON.stringify(ev.metadata) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
