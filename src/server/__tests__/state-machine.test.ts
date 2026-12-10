import { describe, expect, it } from 'vitest';
import {
  ALLOWED_CLAIM_TRANSITIONS,
  ALLOWED_MATCH_TRANSITIONS,
  ALLOWED_RECOVERY_TRANSITIONS,
  ALLOWED_REPORT_TRANSITIONS,
  ClaimStatus,
  MatchStatus,
  RecoveryStatus,
  ReportStatus,
  validateTransition,
} from '../state-machine.ts';

describe('lifecycle state machine unit tests', () => {
  it('validates allowed Report transitions and rejects terminal overrides', () => {
    expect(() =>
      validateTransition(ReportStatus.ACTIVE, ReportStatus.IN_RECOVERY, ALLOWED_REPORT_TRANSITIONS),
    ).not.toThrow();
    expect(() =>
      validateTransition(ReportStatus.IN_RECOVERY, ReportStatus.CLOSED, ALLOWED_REPORT_TRANSITIONS),
    ).not.toThrow();
    expect(() =>
      validateTransition(ReportStatus.CLOSED, ReportStatus.ACTIVE, ALLOWED_REPORT_TRANSITIONS),
    ).toThrow(/Illegal state transition/);
  });

  it('validates allowed Match transitions and prevents promoting dismissed matches', () => {
    expect(() =>
      validateTransition(
        MatchStatus.SUGGESTED,
        MatchStatus.VERIFICATION_OPEN,
        ALLOWED_MATCH_TRANSITIONS,
      ),
    ).not.toThrow();
    expect(() =>
      validateTransition(
        MatchStatus.VERIFICATION_OPEN,
        MatchStatus.CONFIRMED,
        ALLOWED_MATCH_TRANSITIONS,
      ),
    ).not.toThrow();
    expect(() =>
      validateTransition(
        MatchStatus.DISMISSED,
        MatchStatus.VERIFICATION_OPEN,
        ALLOWED_MATCH_TRANSITIONS,
      ),
    ).toThrow(/Illegal state transition/);
  });

  it('validates Claim lifecycle including MORE_INFO_REQUESTED re-review and rejects post-approval edits', () => {
    expect(() =>
      validateTransition(
        ClaimStatus.SUBMITTED,
        ClaimStatus.UNDER_REVIEW,
        ALLOWED_CLAIM_TRANSITIONS,
      ),
    ).not.toThrow();
    expect(() =>
      validateTransition(
        ClaimStatus.UNDER_REVIEW,
        ClaimStatus.MORE_INFO_REQUESTED,
        ALLOWED_CLAIM_TRANSITIONS,
      ),
    ).not.toThrow();
    expect(() =>
      validateTransition(
        ClaimStatus.MORE_INFO_REQUESTED,
        ClaimStatus.UNDER_REVIEW,
        ALLOWED_CLAIM_TRANSITIONS,
      ),
    ).not.toThrow();
    expect(() =>
      validateTransition(
        ClaimStatus.APPROVED,
        ClaimStatus.REJECTED,
        ALLOWED_CLAIM_TRANSITIONS,
      ),
    ).toThrow(/Illegal state transition/);
  });

  it('validates Recovery transitions including NO_SHOW rescheduling', () => {
    expect(() =>
      validateTransition(
        RecoveryStatus.PENDING_SCHEDULE,
        RecoveryStatus.SCHEDULED,
        ALLOWED_RECOVERY_TRANSITIONS,
      ),
    ).not.toThrow();
    expect(() =>
      validateTransition(
        RecoveryStatus.SCHEDULED,
        RecoveryStatus.NO_SHOW,
        ALLOWED_RECOVERY_TRANSITIONS,
      ),
    ).not.toThrow();
    expect(() =>
      validateTransition(
        RecoveryStatus.NO_SHOW,
        RecoveryStatus.SCHEDULED,
        ALLOWED_RECOVERY_TRANSITIONS,
      ),
    ).not.toThrow();
    expect(() =>
      validateTransition(
        RecoveryStatus.COMPLETED,
        RecoveryStatus.CANCELLED,
        ALLOWED_RECOVERY_TRANSITIONS,
      ),
    ).toThrow(/Illegal state transition/);
  });
});
