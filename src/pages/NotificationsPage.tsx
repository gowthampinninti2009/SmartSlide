import { useState } from 'react';
import { CheckCheck } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { NotificationItem } from '../types/smartfind.ts';
import { formatRelativeTime } from '../components/StatusText.tsx';
import type { AppRoute } from '../components/TopBar.tsx';

interface NotificationsPageProps {
  notifications: NotificationItem[];
  onRefresh: () => void;
  onNavigate: (route: AppRoute) => void;
  onOpenClaim: (claimId: number) => void;
}

export function NotificationsPage({
  notifications,
  onRefresh,
  onNavigate,
  onOpenClaim,
}: NotificationsPageProps) {
  const [error, setError] = useState<string | null>(null);

  const handleMarkRead = async (id: number) => {
    setError(null);
    try {
      await apiFetch(`/notifications/${id}/read`, { method: 'PATCH' });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark notification as read.');
    }
  };

  const handleMarkAll = async () => {
    setError(null);
    try {
      await apiFetch('/notifications/read-all', { method: 'POST' });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark notifications as read.');
    }
  };

  const unreadCount = notifications.filter((n) => !n.readAt).length;

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Notifications & <span className="text-teal-400">Alerts</span>
          </h1>
          <p className="mt-1 text-sm text-zinc-300">
            Idempotent alerts for candidate matches, verification invites, claim reviews, and handover confirmations.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs font-mono text-zinc-400 tabular-nums">
            {unreadCount} unread / {notifications.length} total
          </span>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 hover:bg-teal-600 text-xs font-semibold text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Mark All Read</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-950/60 border border-red-800/70 rounded-lg text-sm text-red-200" role="alert">
          {error}
        </div>
      )}

      {notifications.length === 0 ? (
        <div className="bg-[#131317] border border-zinc-800 rounded-xl p-10 text-center text-sm text-zinc-400">
          No notifications yet. You will receive alerts here when potential matches or claim updates occur.
        </div>
      ) : (
        <div className="bg-[#131317] border border-zinc-800 rounded-xl divide-y divide-zinc-800 overflow-hidden">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                n.readAt ? 'bg-[#131317]' : 'bg-teal-950/35'
              }`}
            >
              <div>
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <span className="font-mono font-semibold text-teal-400">{n.type}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatRelativeTime(n.createdAt)}</span>
                  {!n.readAt && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-teal-300">Unread</span>
                    </>
                  )}
                </div>
                <div className="mt-1 text-sm font-semibold text-white">{n.title}</div>
                <p className="mt-1 text-xs text-zinc-300 leading-relaxed">{n.message}</p>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                {n.relatedEntityType === 'CLAIM' && n.relatedEntityId && (
                  <button
                    type="button"
                    onClick={() => onOpenClaim(n.relatedEntityId!)}
                    className="text-xs font-semibold text-teal-400 hover:text-teal-300 hover:underline cursor-pointer transition-colors"
                  >
                    Open Claim
                  </button>
                )}
                {n.relatedEntityType === 'MATCH' && (
                  <button
                    type="button"
                    onClick={() => onNavigate('matches')}
                    className="text-xs font-semibold text-teal-400 hover:text-teal-300 hover:underline cursor-pointer transition-colors"
                  >
                    View Matches
                  </button>
                )}
                {!n.readAt && (
                  <button
                    type="button"
                    onClick={() => handleMarkRead(n.id)}
                    className="text-xs text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Mark read
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
