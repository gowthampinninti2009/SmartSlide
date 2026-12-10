import { CheckCircle2, Clock, AlertTriangle, XCircle, ShieldCheck } from 'lucide-react';

const STATUS_STYLE: Record<string, { color: string; label: string; kind: 'ok' | 'warn' | 'err' | 'muted' }> = {
  ACTIVE: { color: 'text-teal-400', label: 'Active', kind: 'ok' },
  APPROVED: { color: 'text-teal-400', label: 'Approved', kind: 'ok' },
  COMPLETED: { color: 'text-teal-400', label: 'Completed', kind: 'ok' },
  CONFIRMED: { color: 'text-teal-400', label: 'Confirmed', kind: 'ok' },
  CLOSED: { color: 'text-zinc-400', label: 'Closed', kind: 'muted' },
  IN_RECOVERY: { color: 'text-sky-400', label: 'In Recovery', kind: 'warn' },
  VERIFICATION_OPEN: { color: 'text-sky-400', label: 'Verification Open', kind: 'warn' },
  STAFF_REVIEW: { color: 'text-amber-400', label: 'Staff Review', kind: 'warn' },
  UNDER_REVIEW: { color: 'text-amber-400', label: 'Under Review', kind: 'warn' },
  MORE_INFO_REQUESTED: { color: 'text-amber-400', label: 'More Info Requested', kind: 'warn' },
  PENDING_SCHEDULE: { color: 'text-amber-400', label: 'Pending Schedule', kind: 'warn' },
  SCHEDULED: { color: 'text-sky-400', label: 'Scheduled', kind: 'warn' },
  SUGGESTED: { color: 'text-zinc-300', label: 'Suggested Lead', kind: 'muted' },
  DRAFT: { color: 'text-zinc-400', label: 'Draft', kind: 'muted' },
  SUBMITTED: { color: 'text-zinc-300', label: 'Submitted', kind: 'muted' },
  REJECTED: { color: 'text-red-400', label: 'Rejected', kind: 'err' },
  DISMISSED: { color: 'text-red-400', label: 'Dismissed', kind: 'err' },
  WITHDRAWN: { color: 'text-zinc-400', label: 'Withdrawn', kind: 'muted' },
  SUPERSEDED: { color: 'text-zinc-400', label: 'Superseded', kind: 'muted' },
  DUPLICATE: { color: 'text-zinc-400', label: 'Duplicate', kind: 'muted' },
  HIGH: { color: 'text-teal-400', label: 'High Confidence Lead', kind: 'ok' },
  MEDIUM: { color: 'text-amber-400', label: 'Medium Confidence Lead', kind: 'warn' },
  LOW: { color: 'text-zinc-400', label: 'Low Confidence Lead', kind: 'muted' },
};

export function StatusText({ status, className = '' }: { status: string; className?: string }) {
  const cfg = STATUS_STYLE[status] ?? {
    color: 'text-zinc-300',
    label: status.replace(/_/g, ' '),
    kind: 'muted' as const,
  };

  const Icon =
    cfg.kind === 'ok'
      ? CheckCircle2
      : cfg.kind === 'warn'
        ? Clock
        : cfg.kind === 'err'
          ? XCircle
          : status === 'PROTECTED'
            ? ShieldCheck
            : AlertTriangle;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${cfg.color} ${className}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{cfg.label}</span>
    </span>
  );
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(1, Math.floor(diffMs / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}
