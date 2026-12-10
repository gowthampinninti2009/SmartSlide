export type UserRole = 'USER' | 'STAFF' | 'ADMIN';

export interface UserProfile {
  id: number;
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  accountStatus: string;
  department?: string | null;
  phone?: string | null;
  createdAt?: string;
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  description: string;
  promptHints: string[];
  threshold: number;
  isActive: boolean;
}

export interface LocationZone {
  id: number;
  venueId: string;
  name: string;
  zoneCode: string;
  parentZoneId: number | null;
  deskHours: string | null;
  isActive: boolean;
}

export interface PrivateAttribute {
  label: string;
  value: string;
}

export interface ReportSummary {
  id: number;
  reportType: 'LOST' | 'FOUND';
  status: string;
  custodyStatus: string;
  incidentAt: string;
  createdAt: string;
  duplicateOfId?: number | null;
  isOwner?: boolean;
  hasImage: boolean;
  imageMasked: boolean;
  imageUrl: string | null;
  category: { id: number; name: string; slug: string };
  location: { id: number; name: string; zoneCode: string; deskHours?: string | null };
  item: {
    id: number;
    title: string;
    publicDescription: string;
    brand?: string | null;
    colour?: string | null;
    privateAttributes?: PrivateAttribute[];
  };
  potentialDuplicates?: Array<{
    id: number;
    title: string;
    zoneCode: string;
    similarity: number;
  }>;
}

export interface MatchReportSide {
  id: number;
  reportType: 'LOST' | 'FOUND';
  status: string;
  custodyStatus: string;
  incidentAt: string;
  categoryName: string;
  locationName: string;
  zoneCode: string;
  title: string;
  publicDescription: string;
  brand?: string | null;
  colour?: string | null;
  hasImage: boolean;
  imageUrl: string | null;
  privateAttributes?: PrivateAttribute[];
}

export interface MatchItem {
  id: number;
  lostReportId: number;
  foundReportId: number;
  imageScore: number | null;
  textScore: number | null;
  categoryScore: number | null;
  locationScore: number | null;
  timeScore: number | null;
  availableSignals: string[];
  appliedWeights: Record<string, number>;
  totalScore: number;
  confidenceTier: 'HIGH' | 'MEDIUM' | 'LOW';
  matchReasons: string[];
  modelName: string;
  modelVersion: string;
  status: string;
  createdAt: string;
  lostReport: MatchReportSide;
  foundReport: MatchReportSide;
  claimsCount: number;
  myClaimId: number | null;
  myClaimStatus: string | null;
}

export interface ClaimSummary {
  id: number;
  matchId: number;
  claimantId: number;
  status: string;
  staffRating: string | null;
  decisionReason: string | null;
  submittedAt: string;
  reviewedAt: string | null;
  claimantName?: string;
  claimantEmail?: string;
  matchScore?: number;
  lostTitle?: string;
  foundTitle?: string;
  categoryName?: string;
  foundZone?: string;
  recoveryId?: number | null;
  recoveryStatus?: string | null;
}

export interface ClaimDetailResponse {
  claim: ClaimSummary & {
    aiOverlapSummary?: {
      summary: string;
      overlapPoints: string[];
      discrepancyPoints: string[];
    } | null;
  };
  match: {
    id: number;
    totalScore: number;
    status: string;
    confidenceTier: string;
    availableSignals: string[];
  };
  foundItem: {
    reportId: number;
    title: string;
    publicDescription: string;
    categoryName: string;
    locationName: string;
    deskHours: string | null;
    custodyStatus: string;
    privateAttributes?: PrivateAttribute[];
  };
  questions: Array<{
    id: number;
    questionText: string;
    sourceType: string;
    expectedAnswerRef?: string;
    response: {
      id: number;
      responseText: string;
      submittedAt: string;
    } | null;
  }>;
  recovery: RecoveryItem | null;
}

export interface RecoveryItem {
  id: number;
  matchId: number;
  claimId: number;
  scheduledAt: string | null;
  handoverLocationId: number;
  verifiedByStaffId: number | null;
  handedOverToName: string | null;
  idCheckMethod: string | null;
  collectionCode: string | null;
  status: string;
  completedAt: string | null;
  notes: string | null;
  itemTitle?: string;
  handoverLocationName?: string;
  handoverZoneCode?: string;
  deskHours?: string | null;
}

export interface NotificationItem {
  id: number;
  userId: number;
  eventKey: string;
  type: string;
  title: string;
  message: string;
  relatedEntityType: string | null;
  relatedEntityId: number | null;
  readAt: string | null;
  createdAt: string;
}

export interface AuditEventItem {
  id: number;
  actorId: number | null;
  actorRole: string;
  actorName: string;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: number;
  ipAddress: string | null;
  metadata: Record<string, unknown> | null;
  timestamp: string;
}

export interface AdminMetrics {
  summary: {
    totalLost: number;
    totalFound: number;
    potentialMatches: number;
    pendingClaims: number;
    recoveredItems: number;
    recoveryRate: number;
  };
  evaluation: {
    labelledPositivePairs: number;
    recallAt5: number;
    precisionAt5: number;
    top1Accuracy: number;
    falsePositiveRate: number;
  };
  byCategory: Array<{ name: string; lost: number; found: number }>;
  byZone: Array<{ name: string; zoneCode: string; count: number }>;
}

export interface WorkflowRunItem {
  id: number;
  triggerType: string;
  entityType: string;
  entityId: number;
  currentStage: string;
  stagesCompleted: string[];
  requiresHumanGate: boolean;
  gateStatus: string;
  summary: string;
  createdAt: string;
}
