from enum import StrEnum


class ReportStatus(StrEnum):
    DRAFT = "DRAFT"
    SUBMITTED = "SUBMITTED"
    ACTIVE = "ACTIVE"
    IN_RECOVERY = "IN_RECOVERY"
    CLOSED = "CLOSED"
    WITHDRAWN = "WITHDRAWN"
    EXPIRED = "EXPIRED"
    DUPLICATE = "DUPLICATE"


class MatchStatus(StrEnum):
    SUGGESTED = "SUGGESTED"
    STAFF_REVIEW = "STAFF_REVIEW"
    VERIFICATION_OPEN = "VERIFICATION_OPEN"
    DISMISSED = "DISMISSED"
    SUPERSEDED = "SUPERSEDED"
    CONFIRMED = "CONFIRMED"


class ClaimStatus(StrEnum):
    DRAFT = "DRAFT"
    SUBMITTED = "SUBMITTED"
    UNDER_REVIEW = "UNDER_REVIEW"
    MORE_INFO_REQUESTED = "MORE_INFO_REQUESTED"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    WITHDRAWN = "WITHDRAWN"


class RecoveryStatus(StrEnum):
    PENDING_SCHEDULE = "PENDING_SCHEDULE"
    SCHEDULED = "SCHEDULED"
    COMPLETED = "COMPLETED"
    NO_SHOW = "NO_SHOW"
    CANCELLED = "CANCELLED"


ALLOWED_REPORT_TRANSITIONS: dict[ReportStatus, set[ReportStatus]] = {
    ReportStatus.DRAFT: {ReportStatus.SUBMITTED, ReportStatus.WITHDRAWN},
    ReportStatus.SUBMITTED: {ReportStatus.ACTIVE, ReportStatus.WITHDRAWN, ReportStatus.DUPLICATE},
    ReportStatus.ACTIVE: {
        ReportStatus.IN_RECOVERY,
        ReportStatus.WITHDRAWN,
        ReportStatus.EXPIRED,
        ReportStatus.DUPLICATE,
    },
    ReportStatus.IN_RECOVERY: {ReportStatus.CLOSED, ReportStatus.ACTIVE},
    ReportStatus.CLOSED: set(),
    ReportStatus.WITHDRAWN: set(),
    ReportStatus.EXPIRED: set(),
    ReportStatus.DUPLICATE: set(),
}

ALLOWED_MATCH_TRANSITIONS: dict[MatchStatus, set[MatchStatus]] = {
    MatchStatus.SUGGESTED: {MatchStatus.STAFF_REVIEW, MatchStatus.DISMISSED, MatchStatus.SUPERSEDED},
    MatchStatus.STAFF_REVIEW: {MatchStatus.VERIFICATION_OPEN, MatchStatus.DISMISSED, MatchStatus.SUPERSEDED},
    MatchStatus.VERIFICATION_OPEN: {MatchStatus.CONFIRMED, MatchStatus.DISMISSED, MatchStatus.SUPERSEDED},
    MatchStatus.DISMISSED: set(),
    MatchStatus.SUPERSEDED: set(),
    MatchStatus.CONFIRMED: set(),
}

ALLOWED_CLAIM_TRANSITIONS: dict[ClaimStatus, set[ClaimStatus]] = {
    ClaimStatus.DRAFT: {ClaimStatus.SUBMITTED, ClaimStatus.WITHDRAWN},
    ClaimStatus.SUBMITTED: {ClaimStatus.UNDER_REVIEW, ClaimStatus.WITHDRAWN},
    ClaimStatus.UNDER_REVIEW: {
        ClaimStatus.MORE_INFO_REQUESTED,
        ClaimStatus.APPROVED,
        ClaimStatus.REJECTED,
        ClaimStatus.WITHDRAWN,
    },
    ClaimStatus.MORE_INFO_REQUESTED: {ClaimStatus.UNDER_REVIEW, ClaimStatus.WITHDRAWN},
    ClaimStatus.APPROVED: set(),
    ClaimStatus.REJECTED: set(),
    ClaimStatus.WITHDRAWN: set(),
}

ALLOWED_RECOVERY_TRANSITIONS: dict[RecoveryStatus, set[RecoveryStatus]] = {
    RecoveryStatus.PENDING_SCHEDULE: {RecoveryStatus.SCHEDULED, RecoveryStatus.CANCELLED},
    RecoveryStatus.SCHEDULED: {RecoveryStatus.COMPLETED, RecoveryStatus.NO_SHOW, RecoveryStatus.CANCELLED},
    RecoveryStatus.COMPLETED: set(),
    RecoveryStatus.NO_SHOW: {RecoveryStatus.SCHEDULED, RecoveryStatus.CANCELLED},
    RecoveryStatus.CANCELLED: set(),
}


def validate_transition(current: StrEnum, target: StrEnum, table: dict) -> None:
    if target not in table.get(current, set()):
        raise ValueError(f"Illegal state transition: {current} -> {target}")