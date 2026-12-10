import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),
  role: text('role').notNull().default('USER'), // USER | STAFF | ADMIN
  accountStatus: text('account_status').notNull().default('ACTIVE'), // ACTIVE | SUSPENDED
  department: text('department'),
  phone: text('phone'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const categories = pgTable('categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  slug: text('slug').notNull().unique(),
  description: text('description').notNull(),
  promptHints: jsonb('prompt_hints').$type<string[]>().notNull().default([]),
  threshold: real('threshold').notNull().default(55.0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const locations = pgTable('locations', {
  id: serial('id').primaryKey(),
  venueId: text('venue_id').notNull().default('main-campus'),
  name: text('name').notNull(),
  zoneCode: text('zone_code').notNull().unique(),
  parentZoneId: integer('parent_zone_id'),
  latitude: real('latitude'),
  longitude: real('longitude'),
  visibilityLevel: text('visibility_level').notNull().default('PUBLIC_ZONE'),
  deskHours: text('desk_hours'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const items = pgTable(
  'items',
  {
    id: serial('id').primaryKey(),
    categoryId: integer('category_id')
      .references(() => categories.id)
      .notNull(),
    title: text('title').notNull(),
    publicDescription: text('public_description').notNull(),
    brand: text('brand'),
    colour: text('colour'),
    privateAttributes: jsonb('private_attributes')
      .$type<Array<{ label: string; value: string }>>()
      .notNull()
      .default([]),
  },
  (table) => [index('items_category_idx').on(table.categoryId)],
);

export const reports = pgTable(
  'reports',
  {
    id: serial('id').primaryKey(),
    reporterId: integer('reporter_id')
      .references(() => users.id)
      .notNull(),
    itemId: integer('item_id')
      .references(() => items.id)
      .notNull(),
    reportType: text('report_type').notNull(), // LOST | FOUND
    locationId: integer('location_id')
      .references(() => locations.id)
      .notNull(),
    custodyStatus: text('custody_status').notNull().default('NOT_APPLICABLE'), // NOT_APPLICABLE | WITH_FINDER | RECEPTION | SECURITY
    contactPreference: text('contact_preference').notNull().default('IN_APP'),
    incidentAt: timestamp('incident_at').notNull(),
    status: text('status').notNull().default('ACTIVE'), // DRAFT | SUBMITTED | ACTIVE | IN_RECOVERY | CLOSED | WITHDRAWN | EXPIRED | DUPLICATE
    duplicateOfId: integer('duplicate_of_id'),
    isSyntheticEval: boolean('is_synthetic_eval').notNull().default(false),
    evalPairKey: text('eval_pair_key'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('reports_type_status_idx').on(table.reportType, table.status),
    index('reports_reporter_idx').on(table.reporterId),
    index('reports_location_idx').on(table.locationId),
    index('reports_incident_at_idx').on(table.incidentAt),
    index('reports_created_at_idx').on(table.createdAt),
  ],
);

export const reportImages = pgTable(
  'report_images',
  {
    id: serial('id').primaryKey(),
    reportId: integer('report_id')
      .references(() => reports.id)
      .notNull(),
    storageKey: text('storage_key').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull(),
    accessLevel: text('access_level').notNull().default('PRIVATE'), // PRIVATE | STAFF_ONLY
    exifStripped: boolean('exif_stripped').notNull().default(true),
    purgedAt: timestamp('purged_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('report_images_report_idx').on(table.reportId)],
);

export const embeddings = pgTable(
  'embeddings',
  {
    id: serial('id').primaryKey(),
    reportId: integer('report_id')
      .references(() => reports.id)
      .notNull(),
    modelName: text('model_name').notNull(),
    modelVersion: text('model_version').notNull(),
    modality: text('modality').notNull(), // TEXT | IMAGE
    vector: jsonb('vector').$type<number[]>().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('embeddings_report_modality_idx').on(table.reportId, table.modality)],
);

export const matches = pgTable(
  'matches',
  {
    id: serial('id').primaryKey(),
    lostReportId: integer('lost_report_id')
      .references(() => reports.id)
      .notNull(),
    foundReportId: integer('found_report_id')
      .references(() => reports.id)
      .notNull(),
    imageScore: real('image_score'),
    textScore: real('text_score'),
    categoryScore: real('category_score'),
    locationScore: real('location_score'),
    timeScore: real('time_score'),
    availableSignals: jsonb('available_signals').$type<string[]>().notNull(),
    appliedWeights: jsonb('applied_weights').$type<Record<string, number>>().notNull(),
    totalScore: real('total_score').notNull(),
    confidenceTier: text('confidence_tier').notNull().default('MEDIUM'), // HIGH | MEDIUM | LOW
    matchReasons: jsonb('match_reasons').$type<string[]>().notNull().default([]),
    modelName: text('model_name').notNull(),
    modelVersion: text('model_version').notNull(),
    status: text('status').notNull().default('SUGGESTED'), // SUGGESTED | STAFF_REVIEW | VERIFICATION_OPEN | DISMISSED | SUPERSEDED | CONFIRMED
    reviewedBy: integer('reviewed_by').references(() => users.id),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('matches_lost_found_unique_idx').on(table.lostReportId, table.foundReportId),
    index('matches_status_score_idx').on(table.status, table.totalScore),
    index('matches_found_report_idx').on(table.foundReportId),
  ],
);

export const claims = pgTable(
  'claims',
  {
    id: serial('id').primaryKey(),
    matchId: integer('match_id')
      .references(() => matches.id)
      .notNull(),
    claimantId: integer('claimant_id')
      .references(() => users.id)
      .notNull(),
    status: text('status').notNull().default('SUBMITTED'), // DRAFT | SUBMITTED | UNDER_REVIEW | MORE_INFO_REQUESTED | APPROVED | REJECTED | WITHDRAWN
    staffRating: text('staff_rating'), // CONSISTENT | INCONCLUSIVE | INCONSISTENT
    decisionReason: text('decision_reason'),
    aiOverlapSummary: jsonb('ai_overlap_summary').$type<{
      summary: string;
      overlapPoints: string[];
      discrepancyPoints: string[];
    }>(),
    submittedAt: timestamp('submitted_at').defaultNow().notNull(),
    reviewedBy: integer('reviewed_by').references(() => users.id),
    reviewedAt: timestamp('reviewed_at'),
  },
  (table) => [
    index('claims_match_idx').on(table.matchId),
    index('claims_claimant_idx').on(table.claimantId),
    index('claims_status_idx').on(table.status),
  ],
);

export const verificationQuestions = pgTable(
  'verification_questions',
  {
    id: serial('id').primaryKey(),
    claimId: integer('claim_id')
      .references(() => claims.id)
      .notNull(),
    questionText: text('question_text').notNull(),
    expectedAnswerRef: text('expected_answer_ref').notNull(),
    sourceType: text('source_type').notNull().default('SYSTEM_TEMPLATE'), // SYSTEM_TEMPLATE | STAFF_CUSTOM | AGENT_DRAFT
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('verification_questions_claim_idx').on(table.claimId)],
);

export const verificationResponses = pgTable(
  'verification_responses',
  {
    id: serial('id').primaryKey(),
    questionId: integer('question_id')
      .references(() => verificationQuestions.id)
      .notNull(),
    claimantId: integer('claimant_id')
      .references(() => users.id)
      .notNull(),
    responseText: text('response_text').notNull(),
    evidenceImageKey: text('evidence_image_key'),
    reviewerNote: text('reviewer_note'),
    purgedAt: timestamp('purged_at'),
    submittedAt: timestamp('submitted_at').defaultNow().notNull(),
  },
  (table) => [
    index('verification_responses_question_claimant_idx').on(table.questionId, table.claimantId),
  ],
);

export const recoveries = pgTable(
  'recoveries',
  {
    id: serial('id').primaryKey(),
    matchId: integer('match_id')
      .references(() => matches.id)
      .notNull(),
    claimId: integer('claim_id')
      .references(() => claims.id)
      .notNull(),
    scheduledAt: timestamp('scheduled_at'),
    handoverLocationId: integer('handover_location_id')
      .references(() => locations.id)
      .notNull(),
    verifiedByStaffId: integer('verified_by_staff_id').references(() => users.id),
    handedOverToName: text('handed_over_to_name'),
    idCheckMethod: text('id_check_method'),
    collectionCode: text('collection_code'),
    status: text('status').notNull().default('PENDING_SCHEDULE'), // PENDING_SCHEDULE | SCHEDULED | COMPLETED | NO_SHOW | CANCELLED
    completedAt: timestamp('completed_at'),
    notes: text('notes'),
  },
  (table) => [
    index('recoveries_claim_idx').on(table.claimId),
    index('recoveries_status_idx').on(table.status),
  ],
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id)
      .notNull(),
    eventKey: text('event_key').notNull().unique(),
    type: text('type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    relatedEntityType: text('related_entity_type'),
    relatedEntityId: integer('related_entity_id'),
    readAt: timestamp('read_at'),
    deliveryStatus: text('delivery_status').notNull().default('DELIVERED'),
    retryCount: integer('retry_count').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_user_created_idx').on(table.userId, table.createdAt)],
);

export const auditEvents = pgTable(
  'audit_events',
  {
    id: serial('id').primaryKey(),
    actorId: integer('actor_id').references(() => users.id),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: integer('entity_id').notNull(),
    ipAddress: text('ip_address'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    timestamp: timestamp('timestamp').defaultNow().notNull(),
  },
  (table) => [
    index('audit_events_entity_idx').on(table.entityType, table.entityId),
    index('audit_events_timestamp_idx').on(table.timestamp),
  ],
);

export const workflowRuns = pgTable('workflow_runs', {
  id: serial('id').primaryKey(),
  triggerType: text('trigger_type').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: integer('entity_id').notNull(),
  currentStage: text('current_stage').notNull(),
  stagesCompleted: jsonb('stages_completed').$type<string[]>().notNull().default([]),
  requiresHumanGate: boolean('requires_human_gate').notNull().default(true),
  gateStatus: text('gate_status').notNull().default('WAITING_HUMAN'), // PASS | WAITING_HUMAN | APPROVED | BLOCKED
  summary: text('summary').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
