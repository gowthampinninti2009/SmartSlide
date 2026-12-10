export const ReportStatus = {
  DRAFT: 'DRAFT',
  SUBMITTED: 'SUBMITTED',
  ACTIVE: 'ACTIVE',
  IN_RECOVERY: 'IN_RECOVERY',
  CLOSED: 'CLOSED',
  WITHDRAWN: 'WITHDRAWN',
  EXPIRED: 'EXPIRED',
  DUPLICATE: 'DUPLICATE',
} as const;
export type ReportStatus = (typeof ReportStatus)[keyof typeof ReportStatus];

export const MatchStatus = {
  SUGGESTED: 'SUGGESTED',
  STAFF_REVIEW: 'STAFF_REVIEW',
  VERIFICATION_OPEN: 'VERIFICATION_OPEN',
  DISMISSED: 'DISMISSED',
  SUPERSEDED: 'SUPERSEDED',
  CONFIRMED: 'CONFIRMED',
} as const;
export type MatchStatus = (typeof MatchStatus)[keyof typeof MatchStatus];

export const ClaimStatus = {
  DRAFT: 'DRAFT',
  SUBMITTED: 'SUBMITTED',
  UNDER_REVIEW: 'UNDER_REVIEW',
  MORE_INFO_REQUESTED: 'MORE_INFO_REQUESTED',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  WITHDRAWN: 'WITHDRAWN',
} as const;
export type ClaimStatus = (typeof ClaimStatus)[keyof typeof ClaimStatus];

export const RecoveryStatus = {
  PENDING_SCHEDULE: 'PENDING_SCHEDULE',
  SCHEDULED: 'SCHEDULED',
  COMPLETED: 'COMPLETED',
  NO_SHOW: 'NO_SHOW',
  CANCELLED: 'CANCELLED',
} as const;
export type RecoveryStatus = (typeof RecoveryStatus)[keyof typeof RecoveryStatus];

export const ALLOWED_REPORT_TRANSITIONS: Record<ReportStatus, ReadonlySet<ReportStatus>> = {
  [ReportStatus.DRAFT]: new Set([ReportStatus.SUBMITTED, ReportStatus.WITHDRAWN]),
  [ReportStatus.SUBMITTED]: new Set([ReportStatus.ACTIVE, ReportStatus.WITHDRAWN, ReportStatus.DUPLICATE]),
  [ReportStatus.ACTIVE]: new Set([
    ReportStatus.IN_RECOVERY,
    ReportStatus.WITHDRAWN,
    ReportStatus.EXPIRED,
    ReportStatus.DUPLICATE,
  ]),
  [ReportStatus.IN_RECOVERY]: new Set([ReportStatus.CLOSED, ReportStatus.ACTIVE]),
  [ReportStatus.CLOSED]: new Set(),
  [ReportStatus.WITHDRAWN]: new Set(),
  [ReportStatus.EXPIRED]: new Set(),
  [ReportStatus.DUPLICATE]: new Set(),
};

export const ALLOWED_MATCH_TRANSITIONS: Record<MatchStatus, ReadonlySet<MatchStatus>> = {
  [MatchStatus.SUGGESTED]: new Set([MatchStatus.STAFF_REVIEW, MatchStatus.VERIFICATION_OPEN, MatchStatus.DISMISSED, MatchStatus.SUPERSEDED]),
  [MatchStatus.STAFF_REVIEW]: new Set([MatchStatus.VERIFICATION_OPEN, MatchStatus.DISMISSED, MatchStatus.SUPERSEDED]),
  [MatchStatus.VERIFICATION_OPEN]: new Set([MatchStatus.CONFIRMED, MatchStatus.DISMISSED, MatchStatus.SUPERSEDED]),
  [MatchStatus.DISMISSED]: new Set(),
  [MatchStatus.SUPERSEDED]: new Set(),
  [MatchStatus.CONFIRMED]: new Set(),
};

export const ALLOWED_CLAIM_TRANSITIONS: Record<ClaimStatus, ReadonlySet<ClaimStatus>> = {
  [ClaimStatus.DRAFT]: new Set([ClaimStatus.SUBMITTED, ClaimStatus.WITHDRAWN]),
  [ClaimStatus.SUBMITTED]: new Set([ClaimStatus.UNDER_REVIEW, ClaimStatus.WITHDRAWN]),
  [ClaimStatus.UNDER_REVIEW]: new Set([
    ClaimStatus.MORE_INFO_REQUESTED,
    ClaimStatus.APPROVED,
    ClaimStatus.REJECTED,
    ClaimStatus.WITHDRAWN,
  ]),
  [ClaimStatus.MORE_INFO_REQUESTED]: new Set([ClaimStatus.UNDER_REVIEW, ClaimStatus.WITHDRAWN]),
  [ClaimStatus.APPROVED]: new Set(),
  [ClaimStatus.REJECTED]: new Set(),
  [ClaimStatus.WITHDRAWN]: new Set(),
};

export const ALLOWED_RECOVERY_TRANSITIONS: Record<RecoveryStatus, ReadonlySet<RecoveryStatus>> = {
  [RecoveryStatus.PENDING_SCHEDULE]: new Set([RecoveryStatus.SCHEDULED, RecoveryStatus.CANCELLED]),
  [RecoveryStatus.SCHEDULED]: new Set([RecoveryStatus.COMPLETED, RecoveryStatus.NO_SHOW, RecoveryStatus.CANCELLED]),
  [RecoveryStatus.COMPLETED]: new Set(),
  [RecoveryStatus.NO_SHOW]: new Set([RecoveryStatus.SCHEDULED, RecoveryStatus.CANCELLED]),
  [RecoveryStatus.CANCELLED]: new Set(),
};

export function validateTransition<T extends string>(
  current: T,
  target: T,
  table: Record<T, ReadonlySet<T>>,
): void {
  const allowed = table[current];
  if (!allowed || !allowed.has(target)) {
    throw new Error(`Illegal state transition: ${current} -> ${target}`);
  }
}
