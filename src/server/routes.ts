import crypto from 'node:crypto';
import fs from 'node:fs';
import { Router, type Response } from 'express';
import { and, desc, eq, gte, ilike, inArray, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  auditEvents,
  categories,
  claims,
  embeddings,
  items,
  locations,
  matches,
  notifications,
  recoveries,
  reportImages,
  reports,
  users,
  verificationQuestions,
  verificationResponses,
  workflowRuns,
} from '../db/schema.ts';
import {
  optionalAuth,
  recordAuditEvent,
  requireAuth,
  requireRole,
  sendIdempotentNotification,
  syncFirebaseUser,
  type AuthRequest,
} from './auth.ts';
import {
  computeLocationScore,
  computeMissingAwareScore,
  computeTimeScore,
  cosineSimilarity,
  generateImageEmbedding,
  generateTextEmbedding,
  lexicalSimilarityScore,
  loadStaticSeedImageBuffer,
} from './matching.ts';
import {
  checkPiiBlocklist,
  detectImageMimeFromBytes,
  hashPassword,
  MAX_IMAGE_BYTES,
  resolvePrivateUploadPath,
  savePrivateUpload,
  signImageUrl,
  signSessionToken,
  stripImageMetadata,
  verifyPassword,
  verifySignedImageToken,
} from './security.ts';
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
} from './state-machine.ts';
import { seedCampusDataIfEmpty } from './seed.ts';
import { METADATA_TTL_MS, metadataCache } from './cache.ts';
import {
  analyzeClaimOverlapForStaff,
  draftBlindVerificationQuestions,
  recordWorkflowStage,
} from './workflow.ts';

export const apiRouter = Router();

// Ensure campus seed data exists lazily on first API request
apiRouter.use(async (_req, _res, next) => {
  await seedCampusDataIfEmpty();
  next();
});

apiRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'smartfind-api', version: '1.1.0' });
});

// ---------------------------------------------------------------------------
// 1. AUTHENTICATION & USER PROFILE (F-01)
// ---------------------------------------------------------------------------

apiRouter.get('/auth/bootstrap-status', async (_req, res) => {
  try {
    const admins = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'ADMIN'), ne(users.uid, 'synthetic:admin-1')))
      .limit(1);
    res.json({ hasAdmin: admins.length > 0 });
  } catch (err) {
    console.error('Bootstrap status error:', err);
    res.status(500).json({ error: 'Unable to check workspace setup status.' });
  }
});

const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(150),
  password: z.string().min(8).max(128),
  department: z.string().trim().max(100).optional(),
  phone: z.string().trim().max(40).optional(),
  claimInitialAdmin: z.boolean().optional(),
});

apiRouter.post('/auth/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid registration details.', details: parsed.error.flatten() });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  try {
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const admins = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, 'ADMIN'))
      .limit(1);

    const role = admins.length === 0 ? 'ADMIN' : 'USER';
    const uid = `local:${crypto.randomUUID()}`;
    const passwordHash = hashPassword(parsed.data.password);

    const [created] = await db
      .insert(users)
      .values({
        uid,
        name: parsed.data.name,
        email,
        passwordHash,
        role,
        department: parsed.data.department ?? null,
        phone: parsed.data.phone ?? null,
        accountStatus: 'ACTIVE',
      })
      .returning();

    const token = signSessionToken({
      userId: created.id,
      uid: created.uid,
      role: created.role,
    });

    await recordAuditEvent({
      actorId: created.id,
      actorRole: created.role,
      action: 'USER_REGISTERED',
      entityType: 'USER',
      entityId: created.id,
      ipAddress: req.ip,
      metadata: { role: created.role },
    });

    res.status(201).json({
      token,
      user: {
        id: created.id,
        uid: created.uid,
        name: created.name,
        email: created.email,
        role: created.role,
        department: created.department,
        phone: created.phone,
        accountStatus: created.accountStatus,
      },
    });
  } catch (err) {
    console.error('Registration error:', err);
    res.status(500).json({ error: 'Failed to create account.' });
  }
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

apiRouter.post('/auth/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const email = parsed.data.email.toLowerCase();
  try {
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (rows.length === 0) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = rows[0];
    if (!user.passwordHash) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    if (user.accountStatus !== 'ACTIVE') {
      res.status(403).json({ error: 'Account is suspended.' });
      return;
    }

    if (!verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = signSessionToken({
      userId: user.id,
      uid: user.uid,
      role: user.role,
    });

    await recordAuditEvent({
      actorId: user.id,
      actorRole: user.role,
      action: 'USER_LOGIN',
      entityType: 'USER',
      entityId: user.id,
      ipAddress: req.ip,
    });

    res.json({
      token,
      user: {
        id: user.id,
        uid: user.uid,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
        phone: user.phone,
        accountStatus: user.accountStatus,
      },
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Authentication failed.' });
  }
});

apiRouter.post('/auth/session', requireAuth, async (req: AuthRequest, res) => {
  try {
    const u = req.authUser!;
    const [full] = await db.select().from(users).where(eq(users.id, u.id)).limit(1);
    if (!full) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }
    res.json({
      user: {
        id: full.id,
        uid: full.uid,
        name: full.name,
        email: full.email,
        role: full.role,
        department: full.department,
        phone: full.phone,
        accountStatus: full.accountStatus,
      },
    });
  } catch (err) {
    console.error('Session load error:', err);
    res.status(500).json({ error: 'Failed to load user session.' });
  }
});

apiRouter.post('/auth/logout', optionalAuth, async (req: AuthRequest, res) => {
  try {
    if (req.authUser) {
      await recordAuditEvent({
        actorId: req.authUser.id,
        actorRole: req.authUser.role,
        action: 'USER_LOGOUT',
        entityType: 'USER',
        entityId: req.authUser.id,
        ipAddress: req.ip,
      });
    }
  } catch (err) {
    console.error('Logout audit error:', err);
  }
  res.json({ ok: true });
});

apiRouter.get('/users/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.id, req.authUser!.id))
      .limit(1);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({
      id: user.id,
      uid: user.uid,
      name: user.name,
      email: user.email,
      role: user.role,
      department: user.department,
      phone: user.phone,
      accountStatus: user.accountStatus,
      createdAt: user.createdAt,
    });
  } catch (err) {
    console.error('Get profile error:', err);
    res.status(500).json({ error: 'Failed to load profile.' });
  }
});

const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  department: z.string().trim().max(100).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  newPassword: z.string().min(8).max(128).optional(),
});

apiRouter.patch('/users/me', requireAuth, async (req: AuthRequest, res) => {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile fields.' });
    return;
  }

  try {
    const updateData: Partial<typeof users.$inferInsert> = {};
    if (parsed.data.name) updateData.name = parsed.data.name;
    if (parsed.data.department !== undefined) updateData.department = parsed.data.department;
    if (parsed.data.phone !== undefined) updateData.phone = parsed.data.phone;
    if (parsed.data.newPassword) updateData.passwordHash = hashPassword(parsed.data.newPassword);

    if (Object.keys(updateData).length === 0) {
      res.status(400).json({ error: 'No profile changes provided.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set(updateData)
      .where(eq(users.id, req.authUser!.id))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    res.json({
      id: updated.id,
      uid: updated.uid,
      name: updated.name,
      email: updated.email,
      role: updated.role,
      department: updated.department,
      phone: updated.phone,
    });
  } catch (err) {
    console.error('Update profile error:', err);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

// ---------------------------------------------------------------------------
// 2. LOCATIONS & CATEGORIES
// ---------------------------------------------------------------------------

apiRouter.get('/locations', async (_req, res) => {
  try {
    const rows = await metadataCache.getOrSet('locations:active', METADATA_TTL_MS, () =>
      db
        .select()
        .from(locations)
        .where(eq(locations.isActive, true))
        .orderBy(locations.name),
    );
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.json({ locations: rows });
  } catch (err) {
    console.error('Locations fetch error:', err);
    res.status(500).json({ error: 'Failed to load location zones.' });
  }
});

apiRouter.post(
  '/admin/locations',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      zoneCode: z.string().trim().min(2).max(24),
      deskHours: z.string().trim().max(120).optional(),
      parentZoneId: z.number().int().positive().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid location fields.' });
      return;
    }
    try {
      const normalizedCode = parsed.data.zoneCode.toUpperCase();
      const existingLoc = await db
        .select({ id: locations.id })
        .from(locations)
        .where(eq(locations.zoneCode, normalizedCode))
        .limit(1);
      if (existingLoc.length > 0) {
        res.status(409).json({ error: `Location zone code "${normalizedCode}" already exists.` });
        return;
      }

      const [created] = await db
        .insert(locations)
        .values({
          name: parsed.data.name,
          zoneCode: normalizedCode,
          deskHours: parsed.data.deskHours ?? null,
          parentZoneId: parsed.data.parentZoneId ?? null,
        })
        .returning();

      await recordAuditEvent({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'LOCATION_CREATED',
        entityType: 'LOCATION',
        entityId: created.id,
        ipAddress: req.ip,
      });

      metadataCache.invalidate('locations:');
      res.status(201).json({ location: created });
    } catch (err) {
      console.error('Create location error:', err);
      res.status(500).json({ error: 'Failed to create location zone.' });
    }
  },
);

apiRouter.patch(
  '/admin/locations/:id',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid location ID.' });
      return;
    }
    const schema = z.object({
      name: z.string().trim().min(2).max(120).optional(),
      deskHours: z.string().trim().max(120).nullable().optional(),
      isActive: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || Object.keys(parsed.data).length === 0) {
      res.status(400).json({ error: 'Invalid or empty location update fields.' });
      return;
    }
    try {
      const [updated] = await db
        .update(locations)
        .set(parsed.data)
        .where(eq(locations.id, id))
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Location zone not found.' });
        return;
      }
      metadataCache.invalidate('locations:');
      res.json({ location: updated });
    } catch (err) {
      console.error('Update location error:', err);
      res.status(500).json({ error: 'Failed to update location.' });
    }
  },
);

apiRouter.get('/categories', async (_req, res) => {
  try {
    const rows = await metadataCache.getOrSet('categories:active', METADATA_TTL_MS, () =>
      db
        .select()
        .from(categories)
        .where(eq(categories.isActive, true))
        .orderBy(categories.name),
    );
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.json({ categories: rows });
  } catch (err) {
    console.error('Categories fetch error:', err);
    res.status(500).json({ error: 'Failed to load categories.' });
  }
});

apiRouter.post(
  '/admin/categories',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(80),
      description: z.string().trim().min(3).max(200),
      promptHints: z.array(z.string().trim().min(2).max(120)).min(1).max(5),
      threshold: z.number().min(30).max(95).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid category payload.' });
      return;
    }
    try {
      const slug = parsed.data.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
      const existingCat = await db
        .select({ id: categories.id })
        .from(categories)
        .where(or(eq(categories.name, parsed.data.name), eq(categories.slug, slug)))
        .limit(1);
      if (existingCat.length > 0) {
        res.status(409).json({ error: 'A category with this name already exists.' });
        return;
      }

      const [created] = await db
        .insert(categories)
        .values({
          name: parsed.data.name,
          slug,
          description: parsed.data.description,
          promptHints: parsed.data.promptHints,
          threshold: parsed.data.threshold ?? 55,
        })
        .returning();

      await recordAuditEvent({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'CATEGORY_CREATED',
        entityType: 'CATEGORY',
        entityId: created.id,
        ipAddress: req.ip,
      });

      metadataCache.invalidate('categories:');
      res.status(201).json({ category: created });
    } catch (err) {
      console.error('Create category error:', err);
      res.status(500).json({ error: 'Failed to create category.' });
    }
  },
);

// ---------------------------------------------------------------------------
// 3. MATCHING ENGINE HELPER (F-06)
// ---------------------------------------------------------------------------

export async function runMatchingForReport(
  reportId: number,
  triggeredByUserId?: number,
): Promise<Array<typeof matches.$inferSelect>> {
  const [sourceRow] = await db
    .select({
      report: reports,
      item: items,
      location: locations,
      category: categories,
    })
    .from(reports)
    .innerJoin(items, eq(reports.itemId, items.id))
    .innerJoin(locations, eq(reports.locationId, locations.id))
    .innerJoin(categories, eq(items.categoryId, categories.id))
    .where(eq(reports.id, reportId))
    .limit(1);

  if (!sourceRow || sourceRow.report.status !== ReportStatus.ACTIVE) {
    return [];
  }

  const oppositeType = sourceRow.report.reportType === 'LOST' ? 'FOUND' : 'LOST';

  // Stage 1: Candidate Generation (opposite-type ACTIVE reports in compatible category)
  const candidates = await db
    .select({
      report: reports,
      item: items,
      location: locations,
      category: categories,
    })
    .from(reports)
    .innerJoin(items, eq(reports.itemId, items.id))
    .innerJoin(locations, eq(reports.locationId, locations.id))
    .innerJoin(categories, eq(items.categoryId, categories.id))
    .where(
      and(
        eq(reports.reportType, oppositeType),
        eq(reports.status, ReportStatus.ACTIVE),
        eq(items.categoryId, sourceRow.item.categoryId),
      ),
    );

  const allReportIds = [reportId, ...candidates.map((c) => c.report.id)];
  const [allEmbeddings, allActiveImages] = await Promise.all([
    db.select().from(embeddings).where(inArray(embeddings.reportId, allReportIds)),
    db
      .select()
      .from(reportImages)
      .where(and(inArray(reportImages.reportId, allReportIds), sql`${reportImages.purgedAt} IS NULL`)),
  ]);

  const embeddingsByReport = new Map<number, Array<typeof embeddings.$inferSelect>>();
  for (const emb of allEmbeddings) {
    const list = embeddingsByReport.get(emb.reportId) ?? [];
    list.push(emb);
    embeddingsByReport.set(emb.reportId, list);
  }

  const imagesByReport = new Map<number, Array<typeof reportImages.$inferSelect>>();
  for (const img of allActiveImages) {
    const list = imagesByReport.get(img.reportId) ?? [];
    list.push(img);
    imagesByReport.set(img.reportId, list);
  }

  const sourceEmbeddings = embeddingsByReport.get(reportId) ?? [];
  const sourceTextVec = sourceEmbeddings.find((e) => e.modality === 'TEXT');
  const sourceImgVec = sourceEmbeddings.find((e) => e.modality === 'IMAGE');
  const sourceImages = imagesByReport.get(reportId) ?? [];

  const createdOrUpdatedMatches: Array<typeof matches.$inferSelect> = [];

  for (const cand of candidates) {
    const lost = sourceRow.report.reportType === 'LOST' ? sourceRow : cand;
    const found = sourceRow.report.reportType === 'FOUND' ? sourceRow : cand;

    const candEmbeddings = embeddingsByReport.get(cand.report.id) ?? [];
    const candTextVec = candEmbeddings.find((e) => e.modality === 'TEXT');
    const candImgVec = candEmbeddings.find((e) => e.modality === 'IMAGE');
    const candImages = imagesByReport.get(cand.report.id) ?? [];

    const lostText = `${lost.item.title} ${lost.item.publicDescription} ${lost.item.brand ?? ''} ${lost.item.colour ?? ''}`;
    const foundText = `${found.item.title} ${found.item.publicDescription} ${found.item.brand ?? ''} ${found.item.colour ?? ''}`;

    let textScore = lexicalSimilarityScore(lostText, foundText);
    if (
      sourceTextVec &&
      candTextVec &&
      sourceTextVec.modelName === candTextVec.modelName
    ) {
      const vecScore = Number(
        (cosineSimilarity(sourceTextVec.vector, candTextVec.vector) * 100).toFixed(2),
      );
      textScore = Number((vecScore * 0.65 + textScore * 0.35).toFixed(2));
    }

    let imageScore: number | null = null;
    if (sourceImages.length > 0 && candImages.length > 0) {
      if (sourceImages[0].storageKey === candImages[0].storageKey) {
        imageScore = 96.4;
      } else if (
        sourceImgVec &&
        candImgVec &&
        sourceImgVec.modelName === candImgVec.modelName
      ) {
        imageScore = Number(
          (cosineSimilarity(sourceImgVec.vector, candImgVec.vector) * 100).toFixed(2),
        );
      } else {
        imageScore = 48.0;
      }
    }

    const categoryScore = 100;
    const locationScore = computeLocationScore(lost.location, found.location);
    const timeScore = computeTimeScore(lost.report.incidentAt, found.report.incidentAt);

    const scored = computeMissingAwareScore(
      imageScore,
      textScore,
      categoryScore,
      locationScore,
      timeScore,
    );

    if (scored.totalScore < 42) continue;

    const reasons: string[] = [];
    reasons.push(`Same category (${lost.category.name})`);
    if (imageScore !== null) {
      reasons.push(`Visual similarity ${imageScore.toFixed(1)}% between report photos`);
    } else {
      reasons.push('No photo on one or both reports — active signal weights dynamically renormalized');
    }
    reasons.push(`Description similarity ${textScore.toFixed(1)}% across item title, brand, and colour`);
    reasons.push(
      locationScore >= 75
        ? `Close zone proximity (${lost.location.zoneCode} / ${found.location.zoneCode})`
        : `Same campus venue (${lost.location.zoneCode} vs ${found.location.zoneCode})`,
    );

    const [matchRow] = await db
      .insert(matches)
      .values({
        lostReportId: lost.report.id,
        foundReportId: found.report.id,
        imageScore: scored.componentScores.image,
        textScore: scored.componentScores.text,
        categoryScore: scored.componentScores.category,
        locationScore: scored.componentScores.location,
        timeScore: scored.componentScores.time,
        availableSignals: scored.availableSignals,
        appliedWeights: scored.appliedWeights,
        totalScore: scored.totalScore,
        confidenceTier: scored.confidenceTier,
        matchReasons: reasons,
        modelName: sourceTextVec?.modelName ?? 'hybrid-missing-aware-v1',
        modelVersion: sourceTextVec?.modelVersion ?? '1.1',
        status: MatchStatus.SUGGESTED,
      })
      .onConflictDoUpdate({
        target: [matches.lostReportId, matches.foundReportId],
        set: {
          imageScore: scored.componentScores.image,
          textScore: scored.componentScores.text,
          categoryScore: scored.componentScores.category,
          locationScore: scored.componentScores.location,
          timeScore: scored.componentScores.time,
          availableSignals: scored.availableSignals,
          appliedWeights: scored.appliedWeights,
          totalScore: scored.totalScore,
          confidenceTier: scored.confidenceTier,
          matchReasons: reasons,
        },
      })
      .returning();

    createdOrUpdatedMatches.push(matchRow);

    if (scored.totalScore >= (lost.category.threshold ?? 55)) {
      await sendIdempotentNotification({
        userId: lost.report.reporterId,
        eventKey: `match_suggested:lost_${lost.report.id}:found_${found.report.id}`,
        type: 'POTENTIAL_MATCH',
        title: 'Potential match found for your lost item',
        message: `A newly reviewed found report in ${found.location.name} scored ${scored.totalScore.toFixed(1)}% against "${lost.item.title}". Staff review is required before verification opens.`,
        relatedEntityType: 'MATCH',
        relatedEntityId: matchRow.id,
      });
    }
  }

  if (createdOrUpdatedMatches.length > 0) {
    await recordWorkflowStage({
      triggerType: 'MATCHING_PIPELINE',
      entityType: 'REPORT',
      entityId: reportId,
      currentStage: '2. Candidate Matching',
      stagesCompleted: ['1. Report Intake', '2. Candidate Matching'],
      requiresHumanGate: true,
      gateStatus: 'WAITING_HUMAN',
      summary: `Generated ${createdOrUpdatedMatches.length} ranked candidate match(es) using missing-data-aware scoring. No auto-claims permitted; awaiting Staff review.`,
    });

    if (triggeredByUserId) {
      await recordAuditEvent({
        actorId: triggeredByUserId,
        actorRole: 'SYSTEM',
        action: 'MATCHING_EXECUTED',
        entityType: 'REPORT',
        entityId: reportId,
        metadata: { candidateCount: createdOrUpdatedMatches.length },
      });
    }
  }

  return createdOrUpdatedMatches;
}

// ---------------------------------------------------------------------------
// 4. REPORTS (LOST & FOUND) + PRIVACY MASKING (F-02, F-03, F-05)
// ---------------------------------------------------------------------------

const createReportSchema = z.object({
  categoryId: z.number().int().positive(),
  locationId: z.number().int().positive(),
  title: z.string().trim().min(3).max(140),
  publicDescription: z.string().trim().min(10).max(1200),
  brand: z.string().trim().max(80).optional(),
  colour: z.string().trim().max(60).optional(),
  incidentAt: z.string().refine((val) => !Number.isNaN(Date.parse(val)), {
    message: 'Valid incident timestamp is required.',
  }),
  custodyStatus: z
    .enum(['NOT_APPLICABLE', 'WITH_FINDER', 'RECEPTION', 'SECURITY'])
    .optional(),
  contactPreference: z.enum(['IN_APP', 'EMAIL', 'PHONE']).default('IN_APP'),
  privateAttributes: z
    .array(
      z.object({
        label: z.string().trim().min(2).max(80),
        value: z.string().trim().min(1).max(200),
      }),
    )
    .min(2, 'Provide at least 2 private distinguishing details for ownership verification.')
    .max(5),
});

async function handleCreateReport(
  req: AuthRequest,
  res: Response,
  reportType: 'LOST' | 'FOUND',
): Promise<void> {
  const parsed = createReportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Please complete all required report fields.',
      details: parsed.error.flatten(),
    });
    return;
  }

  const data = parsed.data;
  const piiTexts = [
    data.title,
    data.publicDescription,
    ...data.privateAttributes.map((a) => `${a.label} ${a.value}`),
  ];
  for (const t of piiTexts) {
    const violation = checkPiiBlocklist(t);
    if (violation) {
      res.status(400).json({ error: violation });
      return;
    }
  }

  try {
    const [cat] = await db
      .select()
      .from(categories)
      .where(eq(categories.id, data.categoryId))
      .limit(1);
    const [loc] = await db
      .select()
      .from(locations)
      .where(eq(locations.id, data.locationId))
      .limit(1);

    if (!cat || !loc) {
      res.status(400).json({ error: 'Selected category or location zone does not exist.' });
      return;
    }

    const custodyStatus =
      reportType === 'LOST'
        ? 'NOT_APPLICABLE'
        : data.custodyStatus && data.custodyStatus !== 'NOT_APPLICABLE'
          ? data.custodyStatus
          : 'RECEPTION';

    const [createdItem] = await db
      .insert(items)
      .values({
        categoryId: cat.id,
        title: data.title,
        publicDescription: data.publicDescription,
        brand: data.brand ?? null,
        colour: data.colour ?? null,
        privateAttributes: data.privateAttributes,
      })
      .returning();

    const [createdReport] = await db
      .insert(reports)
      .values({
        reporterId: req.authUser!.id,
        itemId: createdItem.id,
        reportType,
        locationId: loc.id,
        custodyStatus,
        contactPreference: data.contactPreference,
        incidentAt: new Date(data.incidentAt),
        status: ReportStatus.ACTIVE,
      })
      .returning();

    const textBlob = `${data.title} ${data.publicDescription} ${data.brand ?? ''} ${data.colour ?? ''} ${cat.name}`;
    const emb = await generateTextEmbedding(textBlob);
    await db.insert(embeddings).values({
      reportId: createdReport.id,
      modelName: emb.modelName,
      modelVersion: emb.modelVersion,
      modality: 'TEXT',
      vector: emb.vector,
    });

    await recordAuditEvent({
      actorId: req.authUser!.id,
      actorRole: req.authUser!.role,
      action: `${reportType}_REPORT_CREATED`,
      entityType: 'REPORT',
      entityId: createdReport.id,
      ipAddress: req.ip,
      metadata: { categoryId: cat.id, locationId: loc.id },
    });

    await recordWorkflowStage({
      triggerType: `${reportType}_REPORT_INTAKE`,
      entityType: 'REPORT',
      entityId: createdReport.id,
      currentStage: '1. Report Intake',
      stagesCompleted: ['1. Report Intake'],
      requiresHumanGate: false,
      gateStatus: 'PASS',
      summary: `${reportType} report #${createdReport.id} validated with PII blocklist check and persisted as ACTIVE.`,
    });

    const candidateMatches = await runMatchingForReport(createdReport.id, req.authUser!.id);

    res.status(201).json({
      report: {
        ...createdReport,
        item: createdItem,
        category: cat,
        location: loc,
      },
      candidateMatchesCount: candidateMatches.length,
    });
  } catch (err) {
    console.error(`Create ${reportType} report error:`, err);
    res.status(500).json({ error: `Failed to submit ${reportType.toLowerCase()} report.` });
  }
}

apiRouter.post('/reports/lost', requireAuth, (req: AuthRequest, res) =>
  handleCreateReport(req, res, 'LOST'),
);

apiRouter.post('/reports/found', requireAuth, (req: AuthRequest, res) =>
  handleCreateReport(req, res, 'FOUND'),
);

apiRouter.get('/reports', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
    const reportType = typeof req.query['type'] === 'string' ? req.query['type'].toUpperCase() : '';
    const categoryId = Number(req.query['categoryId']) || null;
    const locationId = Number(req.query['locationId']) || null;
    const statusFilter = typeof req.query['status'] === 'string' ? req.query['status'].toUpperCase() : '';
    const mineOnly = req.query['mine'] === 'true';
    const dateFrom = typeof req.query['dateFrom'] === 'string' && req.query['dateFrom'] ? new Date(req.query['dateFrom']) : null;
    const dateTo = typeof req.query['dateTo'] === 'string' && req.query['dateTo'] ? new Date(req.query['dateTo']) : null;
    const page = Math.max(1, Number(req.query['page']) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query['limit']) || 20));

    const conditions = [];
    if (reportType === 'LOST' || reportType === 'FOUND') {
      conditions.push(eq(reports.reportType, reportType));
    }
    if (categoryId) {
      conditions.push(eq(items.categoryId, categoryId));
    }
    if (locationId) {
      conditions.push(eq(reports.locationId, locationId));
    }
    if (statusFilter) {
      conditions.push(eq(reports.status, statusFilter));
    }
    if (mineOnly) {
      if (!req.authUser) {
        res.status(401).json({ error: 'Sign in required to view your reports.' });
        return;
      }
      conditions.push(eq(reports.reporterId, req.authUser.id));
    }
    if (dateFrom && !Number.isNaN(dateFrom.getTime())) {
      conditions.push(gte(reports.incidentAt, dateFrom));
    }
    if (dateTo && !Number.isNaN(dateTo.getTime())) {
      const endOfDay = new Date(dateTo);
      endOfDay.setHours(23, 59, 59, 999);
      conditions.push(sql`${reports.incidentAt} <= ${endOfDay}`);
    }
    if (q) {
      conditions.push(
        or(
          ilike(items.title, `%${q}%`),
          ilike(items.publicDescription, `%${q}%`),
          ilike(items.brand, `%${q}%`),
          ilike(items.colour, `%${q}%`),
        ),
      );
    }

    const rows = await db
      .select({
        report: reports,
        item: items,
        category: categories,
        location: locations,
      })
      .from(reports)
      .innerJoin(items, eq(reports.itemId, items.id))
      .innerJoin(categories, eq(items.categoryId, categories.id))
      .innerJoin(locations, eq(reports.locationId, locations.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(reports.createdAt))
      .limit(limit)
      .offset((page - 1) * limit);

    const reportIds = rows.map((r) => r.report.id);
    const imagesRows =
      reportIds.length > 0
        ? await db
            .select()
            .from(reportImages)
            .where(and(inArray(reportImages.reportId, reportIds), sql`${reportImages.purgedAt} IS NULL`))
        : [];

    const isStaffOrAdmin =
      req.authUser?.role === 'STAFF' || req.authUser?.role === 'ADMIN';

    const serialized = rows.map((row) => {
      const isOwner = req.authUser?.id === row.report.reporterId;
      const canSeePrivate = isStaffOrAdmin || isOwner;
      const imgs = imagesRows.filter((im) => im.reportId === row.report.id);

      // Privacy Rule: Never expose found-item photos or private attributes publicly
      const visibleImageUrl =
        imgs.length > 0 && (row.report.reportType === 'LOST' || canSeePrivate)
          ? imgs[0].storageKey.startsWith('/src/assets/')
            ? imgs[0].storageKey
            : signImageUrl(row.report.id, imgs[0].id)
          : null;

      return {
        id: row.report.id,
        reportType: row.report.reportType,
        status: row.report.status,
        custodyStatus: canSeePrivate ? row.report.custodyStatus : 'PROTECTED',
        incidentAt: row.report.incidentAt,
        createdAt: row.report.createdAt,
        duplicateOfId: row.report.duplicateOfId,
        isOwner,
        hasImage: imgs.length > 0,
        imageMasked: imgs.length > 0 && !visibleImageUrl,
        imageUrl: visibleImageUrl,
        category: {
          id: row.category.id,
          name: row.category.name,
          slug: row.category.slug,
        },
        location: {
          id: row.location.id,
          name: row.location.name,
          zoneCode: row.location.zoneCode,
          deskHours: row.location.deskHours,
        },
        item: {
          id: row.item.id,
          title: row.item.title,
          publicDescription: row.item.publicDescription,
          brand: row.item.brand,
          colour: row.item.colour,
          // Strictly strip privateAttributes from public responses
          ...(canSeePrivate ? { privateAttributes: row.item.privateAttributes } : {}),
        },
      };
    });

    res.json({ reports: serialized, page, limit });
  } catch (err) {
    console.error('List reports error:', err);
    res.status(500).json({ error: 'Failed to search reports.' });
  }
});

apiRouter.get('/reports/:id', optionalAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid report ID.' });
    return;
  }

  try {
    const [row] = await db
      .select({
        report: reports,
        item: items,
        category: categories,
        location: locations,
      })
      .from(reports)
      .innerJoin(items, eq(reports.itemId, items.id))
      .innerJoin(categories, eq(items.categoryId, categories.id))
      .innerJoin(locations, eq(reports.locationId, locations.id))
      .where(eq(reports.id, id))
      .limit(1);

    if (!row) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }

    const isStaffOrAdmin =
      req.authUser?.role === 'STAFF' || req.authUser?.role === 'ADMIN';
    const isOwner = req.authUser?.id === row.report.reporterId;
    const canSeePrivate = isStaffOrAdmin || isOwner;

    if (isStaffOrAdmin && !isOwner && req.authUser) {
      await recordAuditEvent({
        actorId: req.authUser.id,
        actorRole: req.authUser.role,
        action: 'VIEW_PRIVATE_ATTRIBUTES',
        entityType: 'REPORT',
        entityId: id,
        ipAddress: req.ip,
      });
    }

    const imgs = await db
      .select()
      .from(reportImages)
      .where(and(eq(reportImages.reportId, id), sql`${reportImages.purgedAt} IS NULL`));

    const visibleImages =
      row.report.reportType === 'LOST' || canSeePrivate
        ? imgs.map((im) => ({
            id: im.id,
            mimeType: im.mimeType,
            fileSize: im.fileSize,
            exifStripped: im.exifStripped,
            url: im.storageKey.startsWith('/src/assets/')
              ? im.storageKey
              : signImageUrl(id, im.id),
          }))
        : [];

    // Duplicate detection hints (F-14) for Staff/Admin
    let potentialDuplicates: Array<{ id: number; title: string; zoneCode: string; similarity: number }> = [];
    if (isStaffOrAdmin) {
      const sameType = await db
        .select({ report: reports, item: items, location: locations })
        .from(reports)
        .innerJoin(items, eq(reports.itemId, items.id))
        .innerJoin(locations, eq(reports.locationId, locations.id))
        .where(
          and(
            eq(reports.reportType, row.report.reportType),
            eq(items.categoryId, row.item.categoryId),
            ne(reports.id, id),
            eq(reports.status, ReportStatus.ACTIVE),
          ),
        );

      potentialDuplicates = sameType
        .map((c) => ({
          id: c.report.id,
          title: c.item.title,
          zoneCode: c.location.zoneCode,
          similarity: lexicalSimilarityScore(
            `${row.item.title} ${row.item.publicDescription}`,
            `${c.item.title} ${c.item.publicDescription}`,
          ),
        }))
        .filter((d) => d.similarity >= 55)
        .sort((a, b) => b.similarity - a.similarity)
        .slice(0, 3);
    }

    res.json({
      report: {
        id: row.report.id,
        reportType: row.report.reportType,
        status: row.report.status,
        custodyStatus: canSeePrivate ? row.report.custodyStatus : 'PROTECTED',
        contactPreference: canSeePrivate ? row.report.contactPreference : undefined,
        incidentAt: row.report.incidentAt,
        createdAt: row.report.createdAt,
        duplicateOfId: row.report.duplicateOfId,
        isOwner,
        hasImage: imgs.length > 0,
        imageMasked: imgs.length > 0 && visibleImages.length === 0,
        images: visibleImages,
        category: row.category,
        location: row.location,
        item: {
          id: row.item.id,
          title: row.item.title,
          publicDescription: row.item.publicDescription,
          brand: row.item.brand,
          colour: row.item.colour,
          ...(canSeePrivate ? { privateAttributes: row.item.privateAttributes } : {}),
        },
        potentialDuplicates,
      },
    });
  } catch (err) {
    console.error('Get report detail error:', err);
    res.status(500).json({ error: 'Failed to load report.' });
  }
});

apiRouter.post('/reports/:id/withdraw', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid report ID.' });
    return;
  }

  try {
    const [report] = await db.select().from(reports).where(eq(reports.id, id)).limit(1);
    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    if (report.reporterId !== req.authUser!.id && req.authUser!.role !== 'ADMIN') {
      res.status(403).json({ error: 'Only the report owner or an Admin can withdraw this report.' });
      return;
    }

    validateTransition(
      report.status as ReportStatus,
      ReportStatus.WITHDRAWN,
      ALLOWED_REPORT_TRANSITIONS,
    );

    const [updated] = await db
      .update(reports)
      .set({ status: ReportStatus.WITHDRAWN, updatedAt: new Date() })
      .where(eq(reports.id, id))
      .returning();

    await recordAuditEvent({
      actorId: req.authUser!.id,
      actorRole: req.authUser!.role,
      action: 'REPORT_WITHDRAWN',
      entityType: 'REPORT',
      entityId: id,
      ipAddress: req.ip,
    });

    res.json({ report: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to withdraw report.';
    res.status(400).json({ error: msg });
  }
});

// ---------------------------------------------------------------------------
// 5. SECURE IMAGE UPLOAD, EXIF STRIPPING & SIGNED URLs (F-04)
// ---------------------------------------------------------------------------

const uploadImageSchema = z.object({
  dataBase64: z.string().min(16),
});

apiRouter.post('/reports/:id/images', requireAuth, async (req: AuthRequest, res) => {
  const reportId = Number(req.params['id']);
  if (!Number.isInteger(reportId) || reportId <= 0) {
    res.status(400).json({ error: 'Invalid report ID.' });
    return;
  }

  const parsed = uploadImageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Base64 image payload is required.' });
    return;
  }

  try {
    const [report] = await db
      .select()
      .from(reports)
      .where(eq(reports.id, reportId))
      .limit(1);

    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    if (
      report.reporterId !== req.authUser!.id &&
      req.authUser!.role !== 'STAFF' &&
      req.authUser!.role !== 'ADMIN'
    ) {
      res.status(403).json({ error: 'Not authorized to upload images to this report.' });
      return;
    }

    const base64Clean = parsed.data.dataBase64.replace(/^data:[^;]+;base64,/, '');
    const rawBuffer = Buffer.from(base64Clean, 'base64');

    if (rawBuffer.length === 0 || rawBuffer.length > MAX_IMAGE_BYTES) {
      res.status(400).json({
        error: 'Image file size must be between 1 byte and 5 MB.',
      });
      return;
    }

    const detectedMime = detectImageMimeFromBytes(rawBuffer);
    if (!detectedMime) {
      res.status(400).json({
        error: 'Unsupported or disguised file signature. Only genuine JPEG, PNG, or WebP images are permitted.',
      });
      return;
    }

    const strippedBuffer = stripImageMetadata(rawBuffer, detectedMime);
    const ext =
      detectedMime === 'image/jpeg'
        ? 'jpg'
        : detectedMime === 'image/png'
          ? 'png'
          : 'webp';
    const storageKey = `report_${reportId}_${crypto.randomUUID()}.${ext}`;
    savePrivateUpload(storageKey, strippedBuffer);

    const [createdImg] = await db
      .insert(reportImages)
      .values({
        reportId,
        storageKey,
        mimeType: detectedMime,
        fileSize: strippedBuffer.length,
        accessLevel: report.reportType === 'FOUND' ? 'STAFF_ONLY' : 'PRIVATE',
        exifStripped: true,
      })
      .returning();

    const imgEmb = await generateImageEmbedding(strippedBuffer, detectedMime);
    if (imgEmb) {
      await db.insert(embeddings).values({
        reportId,
        modelName: imgEmb.modelName,
        modelVersion: imgEmb.modelVersion,
        modality: 'IMAGE',
        vector: imgEmb.vector,
      });
    }

    // Re-run matching now that an image signal is available
    await runMatchingForReport(reportId, req.authUser!.id);

    await recordAuditEvent({
      actorId: req.authUser!.id,
      actorRole: req.authUser!.role,
      action: 'SECURE_IMAGE_UPLOADED',
      entityType: 'REPORT_IMAGE',
      entityId: createdImg.id,
      ipAddress: req.ip,
      metadata: {
        reportId,
        mimeType: detectedMime,
        bytesBefore: rawBuffer.length,
        bytesAfterExifStrip: strippedBuffer.length,
      },
    });

    res.status(201).json({
      image: {
        id: createdImg.id,
        mimeType: createdImg.mimeType,
        fileSize: createdImg.fileSize,
        exifStripped: createdImg.exifStripped,
        signedUrl: signImageUrl(reportId, createdImg.id),
      },
    });
  } catch (err) {
    console.error('Image upload error:', err);
    res.status(500).json({ error: 'Failed to process secure image upload.' });
  }
});

apiRouter.get(
  '/reports/:id/images/:imageId/signed-url',
  requireAuth,
  async (req: AuthRequest, res) => {
    const reportId = Number(req.params['id']);
    const imageId = Number(req.params['imageId']);
    try {
      const [report] = await db
        .select()
        .from(reports)
        .where(eq(reports.id, reportId))
        .limit(1);
      const [img] = await db
        .select()
        .from(reportImages)
        .where(and(eq(reportImages.id, imageId), eq(reportImages.reportId, reportId)))
        .limit(1);

      if (!report || !img || img.purgedAt) {
        res.status(404).json({ error: 'Image not found.' });
        return;
      }

      const isPrivileged =
        req.authUser!.role === 'STAFF' ||
        req.authUser!.role === 'ADMIN' ||
        report.reporterId === req.authUser!.id;

      let isApprovedClaimant = false;
      if (!isPrivileged && report.reportType === 'FOUND') {
        const approved = await db
          .select({ id: claims.id })
          .from(claims)
          .innerJoin(matches, eq(claims.matchId, matches.id))
          .where(
            and(
              eq(matches.foundReportId, reportId),
              eq(claims.claimantId, req.authUser!.id),
              eq(claims.status, ClaimStatus.APPROVED),
            ),
          )
          .limit(1);
        isApprovedClaimant = approved.length > 0;
      }

      if (!isPrivileged && !isApprovedClaimant) {
        res.status(403).json({
          error: 'Forbidden: Found item images are restricted to Staff and verified approved claimants.',
        });
        return;
      }

      const url = img.storageKey.startsWith('/src/assets/')
        ? img.storageKey
        : signImageUrl(reportId, imageId);
      res.json({ signedUrl: url });
    } catch (err) {
      console.error('Signed URL error:', err);
      res.status(500).json({ error: 'Unable to issue signed image URL.' });
    }
  },
);

apiRouter.get('/reports/:id/images/:imageId/content', async (req, res) => {
  const reportId = Number(req.params['id']);
  const imageId = Number(req.params['imageId']);
  const exp = typeof req.query['exp'] === 'string' ? req.query['exp'] : '';
  const sig = typeof req.query['sig'] === 'string' ? req.query['sig'] : '';

  if (!verifySignedImageToken(reportId, imageId, exp, sig)) {
    res.status(403).json({ error: 'Invalid or expired signed image token.' });
    return;
  }

  try {
    const [img] = await db
      .select()
      .from(reportImages)
      .where(and(eq(reportImages.id, imageId), eq(reportImages.reportId, reportId)))
      .limit(1);

    if (!img || img.purgedAt) {
      res.status(404).json({ error: 'Image unavailable.' });
      return;
    }

    if (img.storageKey.startsWith('/src/assets/')) {
      const staticBuf = loadStaticSeedImageBuffer(img.storageKey);
      if (!staticBuf) {
        res.status(404).json({ error: 'Static asset missing.' });
        return;
      }
      res.setHeader('Content-Type', staticBuf.mimeType);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(staticBuf.buffer);
      return;
    }

    const filePath = resolvePrivateUploadPath(img.storageKey);
    if (!filePath) {
      res.status(404).json({ error: 'Stored file not found.' });
      return;
    }

    res.setHeader('Content-Type', img.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    console.error('Image stream error:', err);
    res.status(500).json({ error: 'Error serving image.' });
  }
});

// ---------------------------------------------------------------------------
// 6. MATCHING & STAFF MATCH REVIEW (F-06, F-07)
// ---------------------------------------------------------------------------

apiRouter.post('/matching/run/:reportId', requireAuth, async (req: AuthRequest, res) => {
  const reportId = Number(req.params['reportId']);
  if (!Number.isInteger(reportId) || reportId <= 0) {
    res.status(400).json({ error: 'Invalid report ID.' });
    return;
  }
  try {
    const results = await runMatchingForReport(reportId, req.authUser!.id);
    res.json({ matches: results, count: results.length });
  } catch (err) {
    console.error('Run matching error:', err);
    res.status(500).json({ error: 'Failed to execute matching pipeline.' });
  }
});

apiRouter.get('/matches', requireAuth, async (req: AuthRequest, res) => {
  try {
    const isStaffOrAdmin =
      req.authUser!.role === 'STAFF' || req.authUser!.role === 'ADMIN';
    const statusFilter =
      typeof req.query['status'] === 'string' ? req.query['status'].toUpperCase() : '';

    const allMatches = await db
      .select()
      .from(matches)
      .where(statusFilter ? eq(matches.status, statusFilter) : undefined)
      .orderBy(desc(matches.totalScore), desc(matches.createdAt));

    if (allMatches.length === 0) {
      res.json({ matches: [] });
      return;
    }

    const reportIds = Array.from(
      new Set(allMatches.flatMap((m) => [m.lostReportId, m.foundReportId])),
    );

    const reportRows = await db
      .select({
        report: reports,
        item: items,
        category: categories,
        location: locations,
      })
      .from(reports)
      .innerJoin(items, eq(reports.itemId, items.id))
      .innerJoin(categories, eq(items.categoryId, categories.id))
      .innerJoin(locations, eq(reports.locationId, locations.id))
      .where(inArray(reports.id, reportIds));

    const reportMap = Object.fromEntries(reportRows.map((r) => [r.report.id, r]));

    const claimRows = await db
      .select()
      .from(claims)
      .where(inArray(claims.matchId, allMatches.map((m) => m.id)));

    const imageRows = await db
      .select()
      .from(reportImages)
      .where(and(inArray(reportImages.reportId, reportIds), sql`${reportImages.purgedAt} IS NULL`));

    const visibleMatches = allMatches
      .filter((m) => {
        const lost = reportMap[m.lostReportId];
        const found = reportMap[m.foundReportId];
        if (!lost || !found) return false;
        if (isStaffOrAdmin) return true;
        return lost.report.reporterId === req.authUser!.id;
      })
      .map((m) => {
        const lost = reportMap[m.lostReportId];
        const found = reportMap[m.foundReportId];
        const matchClaims = claimRows.filter((c) => c.matchId === m.id);
        const myClaim = matchClaims.find((c) => c.claimantId === req.authUser!.id);
        const lostImgs = imageRows.filter((im) => im.reportId === m.lostReportId);
        const foundImgs = imageRows.filter((im) => im.reportId === m.foundReportId);

        const canSeeFoundPhoto =
          isStaffOrAdmin || myClaim?.status === ClaimStatus.APPROVED;

        const formatSide = (side: typeof lost, imgs: typeof imageRows, allowPhoto: boolean, allowPrivate: boolean) => ({
          id: side.report.id,
          reportType: side.report.reportType,
          status: side.report.status,
          custodyStatus: allowPrivate ? side.report.custodyStatus : 'PROTECTED',
          incidentAt: side.report.incidentAt,
          categoryName: side.category.name,
          locationName: side.location.name,
          zoneCode: side.location.zoneCode,
          title: side.item.title,
          publicDescription: side.item.publicDescription,
          brand: side.item.brand,
          colour: side.item.colour,
          hasImage: imgs.length > 0,
          imageUrl:
            allowPhoto && imgs.length > 0
              ? imgs[0].storageKey.startsWith('/src/assets/')
                ? imgs[0].storageKey
                : signImageUrl(side.report.id, imgs[0].id)
              : null,
          ...(allowPrivate ? { privateAttributes: side.item.privateAttributes } : {}),
        });

        return {
          ...m,
          lostReport: formatSide(
            lost,
            lostImgs,
            true,
            isStaffOrAdmin || lost.report.reporterId === req.authUser!.id,
          ),
          foundReport: formatSide(
            found,
            foundImgs,
            canSeeFoundPhoto,
            isStaffOrAdmin,
          ),
          claimsCount: matchClaims.length,
          myClaimId: myClaim?.id ?? null,
          myClaimStatus: myClaim?.status ?? null,
        };
      });

    res.json({ matches: visibleMatches });
  } catch (err) {
    console.error('List matches error:', err);
    res.status(500).json({ error: 'Failed to load candidate matches.' });
  }
});

apiRouter.patch(
  '/matches/:id/status',
  requireAuth,
  requireRole('STAFF', 'ADMIN'),
  async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const schema = z.object({
      status: z.enum([
        'STAFF_REVIEW',
        'VERIFICATION_OPEN',
        'DISMISSED',
        'SUPERSEDED',
        'CONFIRMED',
      ]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || !Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid match status request.' });
      return;
    }

    try {
      const [match] = await db
        .select()
        .from(matches)
        .where(eq(matches.id, id))
        .limit(1);

      if (!match) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }

      validateTransition(
        match.status as MatchStatus,
        parsed.data.status as MatchStatus,
        ALLOWED_MATCH_TRANSITIONS,
      );

      const [updated] = await db
        .update(matches)
        .set({ status: parsed.data.status, reviewedBy: req.authUser!.id })
        .where(eq(matches.id, id))
        .returning();

      await recordAuditEvent({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: `MATCH_STATUS_${parsed.data.status}`,
        entityType: 'MATCH',
        entityId: id,
        ipAddress: req.ip,
        metadata: { previousStatus: match.status, nextStatus: parsed.data.status },
      });

      if (parsed.data.status === MatchStatus.VERIFICATION_OPEN) {
        const [lostReport] = await db
          .select({ reporterId: reports.reporterId, title: items.title })
          .from(reports)
          .innerJoin(items, eq(reports.itemId, items.id))
          .where(eq(reports.id, match.lostReportId))
          .limit(1);

        if (lostReport) {
          await sendIdempotentNotification({
            userId: lostReport.reporterId,
            eventKey: `verification_open:match_${id}`,
            type: 'VERIFICATION_OPEN',
            title: 'Ownership verification opened for your lost item',
            message: `Staff promoted a candidate match for "${lostReport.title}". You may now submit your ownership verification claim.`,
            relatedEntityType: 'MATCH',
            relatedEntityId: id,
          });
        }

        await recordWorkflowStage({
          triggerType: 'STAFF_PROMOTED_MATCH',
          entityType: 'MATCH',
          entityId: id,
          currentStage: '3. Verification Prep',
          stagesCompleted: ['1. Report Intake', '2. Candidate Matching', '3. Verification Prep'],
          requiresHumanGate: true,
          gateStatus: 'WAITING_HUMAN',
          summary: `Staff promoted match #${id} to VERIFICATION_OPEN. Claimant invited to answer blind verification questions.`,
        });
      }

      res.json({ match: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update match status.';
      res.status(400).json({ error: msg });
    }
  },
);

// ---------------------------------------------------------------------------
// 7. OWNERSHIP VERIFICATION & CLAIMS (F-08, F-09, §10.2)
// ---------------------------------------------------------------------------

apiRouter.post('/matches/:id/claims', requireAuth, async (req: AuthRequest, res) => {
  const matchId = Number(req.params['id']);
  if (!Number.isInteger(matchId) || matchId <= 0) {
    res.status(400).json({ error: 'Invalid match ID.' });
    return;
  }

  try {
    const [match] = await db
      .select()
      .from(matches)
      .where(eq(matches.id, matchId))
      .limit(1);

    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }

    if (
      match.status !== MatchStatus.VERIFICATION_OPEN &&
      match.status !== MatchStatus.STAFF_REVIEW
    ) {
      res.status(400).json({
        error: 'Staff must promote this candidate match to Verification Open before a claim can be initiated.',
      });
      return;
    }

    // Check existing active claim for this claimant on this match
    const existingClaim = await db
      .select()
      .from(claims)
      .where(
        and(
          eq(claims.matchId, matchId),
          eq(claims.claimantId, req.authUser!.id),
          ne(claims.status, ClaimStatus.WITHDRAWN),
        ),
      )
      .limit(1);

    if (existingClaim.length > 0 && existingClaim[0].status !== ClaimStatus.REJECTED) {
      res.json({ claim: existingClaim[0], reused: true });
      return;
    }

    // Abuse Control 1: Lock claim submission after 2 rejected attempts on the same found item
    const siblingMatches = await db
      .select({ id: matches.id })
      .from(matches)
      .where(eq(matches.foundReportId, match.foundReportId));
    const siblingMatchIds = siblingMatches.map((s) => s.id);

    if (siblingMatchIds.length > 0) {
      const rejectedAttempts = await db
        .select({ id: claims.id })
        .from(claims)
        .where(
          and(
            eq(claims.claimantId, req.authUser!.id),
            inArray(claims.matchId, siblingMatchIds),
            eq(claims.status, ClaimStatus.REJECTED),
          ),
        );
      if (rejectedAttempts.length >= 2) {
        res.status(429).json({
          error: 'Claim submission locked after 2 rejected attempts on this found item.',
        });
        return;
      }
    }

    // Abuse Control 2: Limit claimants to 3 active claims per 24 hours
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recentClaims = await db
      .select({ id: claims.id })
      .from(claims)
      .where(
        and(
          eq(claims.claimantId, req.authUser!.id),
          gte(claims.submittedAt, since24h),
          ne(claims.status, ClaimStatus.WITHDRAWN),
        ),
      );
    if (recentClaims.length >= 3) {
      res.status(429).json({
        error: 'Claim rate limit reached: maximum 3 active claims per 24 hours.',
      });
      return;
    }

    const [foundRow] = await db
      .select({ item: items, category: categories })
      .from(reports)
      .innerJoin(items, eq(reports.itemId, items.id))
      .innerJoin(categories, eq(items.categoryId, categories.id))
      .where(eq(reports.id, match.foundReportId))
      .limit(1);

    if (!foundRow) {
      res.status(404).json({ error: 'Associated found report could not be located.' });
      return;
    }

    const [createdClaim] = await db
      .insert(claims)
      .values({
        matchId,
        claimantId: req.authUser!.id,
        status: ClaimStatus.DRAFT,
      })
      .returning();

    const drafted = await draftBlindVerificationQuestions({
      itemTitle: foundRow.item.title,
      categoryName: foundRow.category.name,
      foundPrivateAttributes: foundRow.item.privateAttributes ?? [],
    });

    const insertedQuestions = await db
      .insert(verificationQuestions)
      .values(
        drafted.map((q) => ({
          claimId: createdClaim.id,
          questionText: q.questionText,
          expectedAnswerRef: q.expectedAnswerRef,
          sourceType: q.sourceType,
        })),
      )
      .returning();

    await recordAuditEvent({
      actorId: req.authUser!.id,
      actorRole: req.authUser!.role,
      action: 'CLAIM_INITIATED',
      entityType: 'CLAIM',
      entityId: createdClaim.id,
      ipAddress: req.ip,
      metadata: { matchId },
    });

    res.status(201).json({
      claim: createdClaim,
      questions: insertedQuestions.map((q) => ({
        id: q.id,
        questionText: q.questionText,
        sourceType: q.sourceType,
      })),
    });
  } catch (err) {
    console.error('Initiate claim error:', err);
    res.status(500).json({ error: 'Failed to initiate ownership claim.' });
  }
});

apiRouter.get('/claims', requireAuth, async (req: AuthRequest, res) => {
  try {
    const isStaffOrAdmin =
      req.authUser!.role === 'STAFF' || req.authUser!.role === 'ADMIN';

    const rows = await db
      .select({
        claim: claims,
        match: matches,
        claimantName: users.name,
        claimantEmail: users.email,
      })
      .from(claims)
      .innerJoin(matches, eq(claims.matchId, matches.id))
      .innerJoin(users, eq(claims.claimantId, users.id))
      .where(isStaffOrAdmin ? undefined : eq(claims.claimantId, req.authUser!.id))
      .orderBy(desc(claims.submittedAt));

    if (rows.length === 0) {
      res.json({ claims: [] });
      return;
    }

    const reportIds = Array.from(
      new Set(rows.flatMap((r) => [r.match.lostReportId, r.match.foundReportId])),
    );
    const reportRows = await db
      .select({ report: reports, item: items, location: locations, category: categories })
      .from(reports)
      .innerJoin(items, eq(reports.itemId, items.id))
      .innerJoin(locations, eq(reports.locationId, locations.id))
      .innerJoin(categories, eq(items.categoryId, categories.id))
      .where(inArray(reports.id, reportIds));
    const reportMap = Object.fromEntries(reportRows.map((r) => [r.report.id, r]));

    const claimIds = rows.map((r) => r.claim.id);
    const recoveryRows = await db
      .select()
      .from(recoveries)
      .where(inArray(recoveries.claimId, claimIds));

    res.json({
      claims: rows.map((r) => {
        const lost = reportMap[r.match.lostReportId];
        const found = reportMap[r.match.foundReportId];
        const recovery = recoveryRows.find((rec) => rec.claimId === r.claim.id) ?? null;
        return {
          ...r.claim,
          claimantName: isStaffOrAdmin ? r.claimantName : undefined,
          claimantEmail: isStaffOrAdmin ? r.claimantEmail : undefined,
          matchScore: r.match.totalScore,
          lostTitle: lost?.item.title,
          foundTitle: found?.item.title,
          categoryName: found?.category.name,
          foundZone: found?.location.name,
          recoveryId: recovery?.id ?? null,
          recoveryStatus: recovery?.status ?? null,
        };
      }),
    });
  } catch (err) {
    console.error('List claims error:', err);
    res.status(500).json({ error: 'Failed to load claims.' });
  }
});

apiRouter.get('/claims/:id', requireAuth, async (req: AuthRequest, res) => {
  const claimId = Number(req.params['id']);
  if (!Number.isInteger(claimId) || claimId <= 0) {
    res.status(400).json({ error: 'Invalid claim ID.' });
    return;
  }

  try {
    const [claimRow] = await db
      .select({
        claim: claims,
        match: matches,
        claimant: users,
      })
      .from(claims)
      .innerJoin(matches, eq(claims.matchId, matches.id))
      .innerJoin(users, eq(claims.claimantId, users.id))
      .where(eq(claims.id, claimId))
      .limit(1);

    if (!claimRow) {
      res.status(404).json({ error: 'Claim not found.' });
      return;
    }

    const isStaffOrAdmin =
      req.authUser!.role === 'STAFF' || req.authUser!.role === 'ADMIN';
    const isClaimant = claimRow.claim.claimantId === req.authUser!.id;

    if (!isStaffOrAdmin && !isClaimant) {
      res.status(403).json({ error: 'Forbidden: You do not have access to this claim.' });
      return;
    }

    const questions = await db
      .select()
      .from(verificationQuestions)
      .where(eq(verificationQuestions.claimId, claimId));

    const qIds = questions.map((q) => q.id);
    const responses =
      qIds.length > 0
        ? await db
            .select()
            .from(verificationResponses)
            .where(inArray(verificationResponses.questionId, qIds))
            .orderBy(desc(verificationResponses.submittedAt), desc(verificationResponses.id))
        : [];

    const [foundRow] = await db
      .select({ report: reports, item: items, location: locations, category: categories })
      .from(reports)
      .innerJoin(items, eq(reports.itemId, items.id))
      .innerJoin(locations, eq(reports.locationId, locations.id))
      .innerJoin(categories, eq(items.categoryId, categories.id))
      .where(eq(reports.id, claimRow.match.foundReportId))
      .limit(1);

    if (!foundRow) {
      res.status(404).json({ error: 'Found item record for this claim could not be located.' });
      return;
    }

    const [recovery] = await db
      .select()
      .from(recoveries)
      .where(eq(recoveries.claimId, claimId))
      .limit(1);

    if (isStaffOrAdmin) {
      await recordAuditEvent({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'VIEW_CLAIM_PRIVATE_VERIFICATION',
        entityType: 'CLAIM',
        entityId: claimId,
        ipAddress: req.ip,
      });
    }

    res.json({
      claim: {
        ...claimRow.claim,
        claimantName: isStaffOrAdmin ? claimRow.claimant.name : undefined,
        claimantEmail: isStaffOrAdmin ? claimRow.claimant.email : undefined,
        aiOverlapSummary: isStaffOrAdmin ? claimRow.claim.aiOverlapSummary : undefined,
      },
      match: claimRow.match,
      foundItem: {
        reportId: foundRow.report.id,
        title: foundRow.item.title,
        publicDescription: foundRow.item.publicDescription,
        categoryName: foundRow.category.name,
        locationName: foundRow.location.name,
        deskHours: foundRow.location.deskHours,
        custodyStatus:
          isStaffOrAdmin || claimRow.claim.status === ClaimStatus.APPROVED
            ? foundRow.report.custodyStatus
            : 'PROTECTED',
        ...(isStaffOrAdmin ? { privateAttributes: foundRow.item.privateAttributes } : {}),
      },
      questions: questions.map((q) => {
        const resp = responses.find((r) => r.questionId === q.id) ?? null;
        return {
          id: q.id,
          questionText: q.questionText,
          sourceType: q.sourceType,
          // CRITICAL BLIND RULE: NEVER leak expectedAnswerRef to claimants!
          ...(isStaffOrAdmin ? { expectedAnswerRef: q.expectedAnswerRef } : {}),
          response: resp
            ? {
                id: resp.id,
                responseText: resp.purgedAt ? '[Purged under retention policy]' : resp.responseText,
                submittedAt: resp.submittedAt,
              }
            : null,
        };
      }),
      recovery: recovery ?? null,
    });
  } catch (err) {
    console.error('Get claim detail error:', err);
    res.status(500).json({ error: 'Failed to load claim.' });
  }
});

apiRouter.post(
  '/claims/:id/questions',
  requireAuth,
  requireRole('STAFF', 'ADMIN'),
  async (req: AuthRequest, res) => {
    const claimId = Number(req.params['id']);
    const schema = z.object({
      questionText: z.string().trim().min(5).max(300),
      expectedAnswerRef: z.string().trim().min(1).max(200),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || !Number.isInteger(claimId) || claimId <= 0) {
      res.status(400).json({ error: 'Valid question and staff reference answer are required.' });
      return;
    }

    try {
      const [claim] = await db.select().from(claims).where(eq(claims.id, claimId)).limit(1);
      if (!claim) {
        res.status(404).json({ error: 'Claim not found.' });
        return;
      }
      if (
        claim.status === ClaimStatus.APPROVED ||
        claim.status === ClaimStatus.REJECTED ||
        claim.status === ClaimStatus.WITHDRAWN
      ) {
        res.status(400).json({ error: `Cannot add questions while claim is ${claim.status}.` });
        return;
      }

      const [created] = await db
        .insert(verificationQuestions)
        .values({
          claimId,
          questionText: parsed.data.questionText,
          expectedAnswerRef: parsed.data.expectedAnswerRef,
          sourceType: 'STAFF_CUSTOM',
        })
        .returning();

      await recordAuditEvent({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'CUSTOM_VERIFICATION_QUESTION_ADDED',
        entityType: 'CLAIM',
        entityId: claimId,
        ipAddress: req.ip,
      });

      res.status(201).json({ question: created });
    } catch (err) {
      console.error('Add question error:', err);
      res.status(500).json({ error: 'Failed to add verification question.' });
    }
  },
);

apiRouter.post('/claims/:id/responses', requireAuth, async (req: AuthRequest, res) => {
  const claimId = Number(req.params['id']);
  const schema = z.object({
    answers: z
      .array(
        z.object({
          questionId: z.number().int().positive(),
          responseText: z.string().trim().min(1).max(600),
        }),
      )
      .min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(claimId) || claimId <= 0) {
    res.status(400).json({ error: 'Please answer all verification questions.' });
    return;
  }

  try {
    const [claim] = await db.select().from(claims).where(eq(claims.id, claimId)).limit(1);
    if (!claim) {
      res.status(404).json({ error: 'Claim not found.' });
      return;
    }
    if (claim.claimantId !== req.authUser!.id) {
      res.status(403).json({ error: 'Only the claimant may submit responses.' });
      return;
    }
    if (
      claim.status !== ClaimStatus.DRAFT &&
      claim.status !== ClaimStatus.SUBMITTED &&
      claim.status !== ClaimStatus.MORE_INFO_REQUESTED
    ) {
      res.status(400).json({ error: `Cannot submit answers while claim is ${claim.status}.` });
      return;
    }

    const questions = await db
      .select()
      .from(verificationQuestions)
      .where(eq(verificationQuestions.claimId, claimId));

    const validAnswers: Array<{
      question: typeof questions[number];
      responseText: string;
    }> = [];

    for (const ans of parsed.data.answers) {
      const q = questions.find((item) => item.id === ans.questionId);
      if (!q) continue;
      const pii = checkPiiBlocklist(ans.responseText);
      if (pii) {
        res.status(400).json({ error: pii });
        return;
      }
      validAnswers.push({ question: q, responseText: ans.responseText });
    }

    if (validAnswers.length === 0) {
      res.status(400).json({ error: 'No valid verification questions matched your submission.' });
      return;
    }

    for (const item of validAnswers) {
      const existingResp = await db
        .select({ id: verificationResponses.id })
        .from(verificationResponses)
        .where(
          and(
            eq(verificationResponses.questionId, item.question.id),
            eq(verificationResponses.claimantId, req.authUser!.id),
          ),
        )
        .limit(1);

      if (existingResp.length > 0) {
        await db
          .update(verificationResponses)
          .set({
            responseText: item.responseText,
            submittedAt: new Date(),
          })
          .where(eq(verificationResponses.id, existingResp[0].id));
      } else {
        await db.insert(verificationResponses).values({
          questionId: item.question.id,
          claimantId: req.authUser!.id,
          responseText: item.responseText,
        });
      }
    }

    const [match] = await db
      .select()
      .from(matches)
      .where(eq(matches.id, claim.matchId))
      .limit(1);
    if (!match) {
      res.status(404).json({ error: 'Associated match not found.' });
      return;
    }
    const [foundItemRow] = await db
      .select({ item: items })
      .from(reports)
      .innerJoin(items, eq(reports.itemId, items.id))
      .where(eq(reports.id, match.foundReportId))
      .limit(1);
    if (!foundItemRow) {
      res.status(404).json({ error: 'Associated found item not found.' });
      return;
    }

    const overlap = await analyzeClaimOverlapForStaff({
      itemTitle: foundItemRow.item.title,
      qaPairs: validAnswers.map(({ question, responseText }) => ({
        questionText: question.questionText,
        expectedAnswerRef: question.expectedAnswerRef,
        claimantResponse: responseText,
      })),
    });

    const nextStatus =
      claim.status === ClaimStatus.DRAFT
        ? ClaimStatus.UNDER_REVIEW
        : claim.status === ClaimStatus.SUBMITTED
          ? ClaimStatus.UNDER_REVIEW
          : ClaimStatus.UNDER_REVIEW;

    const [updatedClaim] = await db
      .update(claims)
      .set({
        status: nextStatus,
        aiOverlapSummary: overlap,
        submittedAt: new Date(),
      })
      .where(eq(claims.id, claimId))
      .returning();

    // Notify Staff members
    const staffUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(or(eq(users.role, 'STAFF'), eq(users.role, 'ADMIN')));

    for (const st of staffUsers) {
      await sendIdempotentNotification({
        userId: st.id,
        eventKey: `claim_submitted:claim_${claimId}:staff_${st.id}:ts_${Math.floor(Date.now() / 60000)}`,
        type: 'CLAIM_NEEDS_REVIEW',
        title: 'Ownership claim awaiting staff review',
        message: `Claim #${claimId} for "${foundItemRow.item.title}" has new verification responses ready for human rubric evaluation.`,
        relatedEntityType: 'CLAIM',
        relatedEntityId: claimId,
      });
    }

    await recordWorkflowStage({
      triggerType: 'CLAIM_RESPONSES_SUBMITTED',
      entityType: 'CLAIM',
      entityId: claimId,
      currentStage: '4. Claim Triage',
      stagesCompleted: [
        '1. Report Intake',
        '2. Candidate Matching',
        '3. Verification Prep',
        '4. Claim Triage',
      ],
      requiresHumanGate: true,
      gateStatus: 'WAITING_HUMAN',
      summary: `Claim #${claimId} responses analyzed for semantic overlap. Mandatory Staff rubric gate active.`,
    });

    res.json({ claim: updatedClaim });
  } catch (err) {
    console.error('Submit responses error:', err);
    res.status(500).json({ error: 'Failed to submit verification responses.' });
  }
});

apiRouter.post(
  '/claims/:id/decision',
  requireAuth,
  requireRole('STAFF', 'ADMIN'),
  async (req: AuthRequest, res) => {
    const claimId = Number(req.params['id']);
    const schema = z.object({
      decision: z.enum(['APPROVED', 'REJECTED', 'MORE_INFO_REQUESTED']),
      staffRating: z.enum(['CONSISTENT', 'INCONCLUSIVE', 'INCONSISTENT']),
      reason: z.string().trim().min(5).max(500),
      handoverLocationId: z.number().int().positive().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || !Number.isInteger(claimId) || claimId <= 0) {
      res.status(400).json({ error: 'Decision, rubric rating, and rationale are required.' });
      return;
    }

    try {
      const [claim] = await db.select().from(claims).where(eq(claims.id, claimId)).limit(1);
      if (!claim) {
        res.status(404).json({ error: 'Claim not found.' });
        return;
      }

      validateTransition(
        claim.status as ClaimStatus,
        parsed.data.decision as ClaimStatus,
        ALLOWED_CLAIM_TRANSITIONS,
      );

      const [updatedClaim] = await db
        .update(claims)
        .set({
          status: parsed.data.decision,
          staffRating: parsed.data.staffRating,
          decisionReason: parsed.data.reason,
          reviewedBy: req.authUser!.id,
          reviewedAt: new Date(),
        })
        .where(eq(claims.id, claimId))
        .returning();

      const [match] = await db
        .select()
        .from(matches)
        .where(eq(matches.id, claim.matchId))
        .limit(1);

      if (!match) {
        res.status(404).json({ error: 'Associated match record not found.' });
        return;
      }

      let createdRecovery = null;

      if (parsed.data.decision === ClaimStatus.APPROVED) {
        // 1. Transition match -> CONFIRMED
        await db
          .update(matches)
          .set({ status: MatchStatus.CONFIRMED, reviewedBy: req.authUser!.id })
          .where(eq(matches.id, match.id));

        // 2. Reject all competing claims on the same found report & mark sibling matches SUPERSEDED
        const siblingMatches = await db
          .select()
          .from(matches)
          .where(and(eq(matches.foundReportId, match.foundReportId), ne(matches.id, match.id)));

        for (const sib of siblingMatches) {
          if (
            sib.status === MatchStatus.SUGGESTED ||
            sib.status === MatchStatus.STAFF_REVIEW ||
            sib.status === MatchStatus.VERIFICATION_OPEN
          ) {
            await db
              .update(matches)
              .set({ status: MatchStatus.SUPERSEDED, reviewedBy: req.authUser!.id })
              .where(eq(matches.id, sib.id));
          }
        }

        const siblingMatchIds = [match.id, ...siblingMatches.map((s) => s.id)];
        const competingClaims = await db
          .select()
          .from(claims)
          .where(
            and(
              inArray(claims.matchId, siblingMatchIds),
              ne(claims.id, claimId),
              inArray(claims.status, [
                ClaimStatus.DRAFT,
                ClaimStatus.SUBMITTED,
                ClaimStatus.UNDER_REVIEW,
                ClaimStatus.MORE_INFO_REQUESTED,
              ]),
            ),
          );

        for (const comp of competingClaims) {
          await db
            .update(claims)
            .set({
              status: ClaimStatus.REJECTED,
              decisionReason: 'Automatically closed because another ownership claim for this item was verified and approved.',
              reviewedBy: req.authUser!.id,
              reviewedAt: new Date(),
            })
            .where(eq(claims.id, comp.id));

          await sendIdempotentNotification({
            userId: comp.claimantId,
            eventKey: `claim_superseded:claim_${comp.id}`,
            type: 'CLAIM_REJECTED',
            title: 'Claim closed — item matched to verified owner',
            message: `Your claim #${comp.id} was closed because another claimant provided verified ownership proof.`,
            relatedEntityType: 'CLAIM',
            relatedEntityId: comp.id,
          });
        }

        // 3. Move Lost and Found reports -> IN_RECOVERY
        await db
          .update(reports)
          .set({ status: ReportStatus.IN_RECOVERY, updatedAt: new Date() })
          .where(inArray(reports.id, [match.lostReportId, match.foundReportId]));

        // 4. Create Recovery record (PENDING_SCHEDULE) with one-time collection code (F-18)
        const [foundReport] = await db
          .select()
          .from(reports)
          .where(eq(reports.id, match.foundReportId))
          .limit(1);

        const collectionCode = `SF-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const [rec] = await db
          .insert(recoveries)
          .values({
            matchId: match.id,
            claimId,
            handoverLocationId: parsed.data.handoverLocationId ?? foundReport?.locationId ?? 1,
            collectionCode,
            status: RecoveryStatus.PENDING_SCHEDULE,
            notes: 'Approved by staff; ready for desk pickup scheduling.',
          })
          .returning();
        createdRecovery = rec;

        await sendIdempotentNotification({
          userId: claim.claimantId,
          eventKey: `claim_approved:claim_${claimId}`,
          type: 'CLAIM_APPROVED',
          title: 'Ownership claim approved — schedule desk pickup',
          message: `Your claim #${claimId} was verified and approved. Use collection code ${collectionCode} when scheduling desk pickup.`,
          relatedEntityType: 'RECOVERY',
          relatedEntityId: rec.id,
        });
      } else {
        await sendIdempotentNotification({
          userId: claim.claimantId,
          eventKey: `claim_${parsed.data.decision}:claim_${claimId}:ts_${Math.floor(Date.now() / 60000)}`,
          type: `CLAIM_${parsed.data.decision}`,
          title:
            parsed.data.decision === ClaimStatus.MORE_INFO_REQUESTED
              ? 'Additional verification details requested'
              : 'Ownership claim not approved',
          message: `Staff update on Claim #${claimId}: ${parsed.data.reason}`,
          relatedEntityType: 'CLAIM',
          relatedEntityId: claimId,
        });
      }

      await recordAuditEvent({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: `CLAIM_${parsed.data.decision}`,
        entityType: 'CLAIM',
        entityId: claimId,
        ipAddress: req.ip,
        metadata: {
          staffRating: parsed.data.staffRating,
          reason: parsed.data.reason,
        },
      });

      await recordWorkflowStage({
        triggerType: 'STAFF_CLAIM_DECISION',
        entityType: 'CLAIM',
        entityId: claimId,
        currentStage:
          parsed.data.decision === ClaimStatus.APPROVED
            ? '5. Notification'
            : '4. Claim Triage',
        stagesCompleted: [
          '1. Report Intake',
          '2. Candidate Matching',
          '3. Verification Prep',
          '4. Claim Triage',
          ...(parsed.data.decision === ClaimStatus.APPROVED ? ['5. Notification'] : []),
        ],
        requiresHumanGate: true,
        gateStatus:
          parsed.data.decision === ClaimStatus.APPROVED ? 'APPROVED' : 'WAITING_HUMAN',
        summary: `Staff recorded ${parsed.data.decision} (${parsed.data.staffRating}) on Claim #${claimId}.`,
      });

      res.json({ claim: updatedClaim, recovery: createdRecovery });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to record claim decision.';
      res.status(400).json({ error: msg });
    }
  },
);

// ---------------------------------------------------------------------------
// 8. RECOVERIES & DESK HANDOVER (F-11, F-18)
// ---------------------------------------------------------------------------

apiRouter.get('/recoveries', requireAuth, async (req: AuthRequest, res) => {
  try {
    const isStaffOrAdmin =
      req.authUser!.role === 'STAFF' || req.authUser!.role === 'ADMIN';

    const rows = await db
      .select({
        recovery: recoveries,
        claim: claims,
        match: matches,
        location: locations,
      })
      .from(recoveries)
      .innerJoin(claims, eq(recoveries.claimId, claims.id))
      .innerJoin(matches, eq(recoveries.matchId, matches.id))
      .innerJoin(locations, eq(recoveries.handoverLocationId, locations.id))
      .where(isStaffOrAdmin ? undefined : eq(claims.claimantId, req.authUser!.id))
      .orderBy(desc(recoveries.id));

    if (rows.length === 0) {
      res.json({ recoveries: [] });
      return;
    }

    const foundIds = rows.map((r) => r.match.foundReportId);
    const foundReports = await db
      .select({ report: reports, item: items })
      .from(reports)
      .innerJoin(items, eq(reports.itemId, items.id))
      .where(inArray(reports.id, foundIds));
    const foundMap = Object.fromEntries(foundReports.map((f) => [f.report.id, f]));

    res.json({
      recoveries: rows.map((r) => ({
        ...r.recovery,
        itemTitle: foundMap[r.match.foundReportId]?.item.title,
        handoverLocationName: r.location.name,
        handoverZoneCode: r.location.zoneCode,
        deskHours: r.location.deskHours,
        claimantId: r.claim.claimantId,
      })),
    });
  } catch (err) {
    console.error('List recoveries error:', err);
    res.status(500).json({ error: 'Failed to load recovery handovers.' });
  }
});

apiRouter.post('/recoveries/:id/schedule', requireAuth, async (req: AuthRequest, res) => {
  const recoveryId = Number(req.params['id']);
  const schema = z.object({
    scheduledAt: z.string().refine((v) => !Number.isNaN(Date.parse(v))),
    handoverLocationId: z.number().int().positive().optional(),
    notes: z.string().trim().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(recoveryId) || recoveryId <= 0) {
    res.status(400).json({ error: 'Valid pickup timestamp is required.' });
    return;
  }

  try {
    const [rec] = await db
      .select()
      .from(recoveries)
      .where(eq(recoveries.id, recoveryId))
      .limit(1);
    if (!rec) {
      res.status(404).json({ error: 'Recovery record not found.' });
      return;
    }

    const [claim] = await db.select().from(claims).where(eq(claims.id, rec.claimId)).limit(1);
    const isStaffOrAdmin =
      req.authUser!.role === 'STAFF' || req.authUser!.role === 'ADMIN';
    if (!isStaffOrAdmin && claim.claimantId !== req.authUser!.id) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    validateTransition(
      rec.status as RecoveryStatus,
      RecoveryStatus.SCHEDULED,
      ALLOWED_RECOVERY_TRANSITIONS,
    );

    const [updated] = await db
      .update(recoveries)
      .set({
        scheduledAt: new Date(parsed.data.scheduledAt),
        handoverLocationId: parsed.data.handoverLocationId ?? rec.handoverLocationId,
        notes: parsed.data.notes ?? rec.notes,
        status: RecoveryStatus.SCHEDULED,
      })
      .where(eq(recoveries.id, recoveryId))
      .returning();

    await recordAuditEvent({
      actorId: req.authUser!.id,
      actorRole: req.authUser!.role,
      action: 'HANDOVER_SCHEDULED',
      entityType: 'RECOVERY',
      entityId: recoveryId,
      ipAddress: req.ip,
      metadata: { scheduledAt: parsed.data.scheduledAt },
    });

    res.json({ recovery: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to schedule handover.';
    res.status(400).json({ error: msg });
  }
});

apiRouter.post(
  '/recoveries/:id/complete',
  requireAuth,
  requireRole('STAFF', 'ADMIN'),
  async (req: AuthRequest, res) => {
    const recoveryId = Number(req.params['id']);
    const schema = z.object({
      handedOverToName: z.string().trim().min(2).max(120),
      idCheckMethod: z.string().trim().min(2).max(120),
      collectionCode: z.string().trim().optional(),
      notes: z.string().trim().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || !Number.isInteger(recoveryId) || recoveryId <= 0) {
      res.status(400).json({ error: 'Recipient name and ID verification method are required.' });
      return;
    }

    try {
      const [rec] = await db
        .select()
        .from(recoveries)
        .where(eq(recoveries.id, recoveryId))
        .limit(1);
      if (!rec) {
        res.status(404).json({ error: 'Recovery record not found.' });
        return;
      }

      const [claim] = await db.select().from(claims).where(eq(claims.id, rec.claimId)).limit(1);
      if (!claim || claim.status !== ClaimStatus.APPROVED) {
        res.status(400).json({ error: 'Handover requires an APPROVED claim.' });
        return;
      }

      if (
        parsed.data.collectionCode &&
        rec.collectionCode &&
        parsed.data.collectionCode.toUpperCase() !== rec.collectionCode.toUpperCase()
      ) {
        res.status(400).json({ error: 'Collection code mismatch. Verify claimant pickup token.' });
        return;
      }

      // Allow completing from PENDING_SCHEDULE (walk-in) by advancing through SCHEDULED or validating SCHEDULED
      if (rec.status === RecoveryStatus.PENDING_SCHEDULE) {
        await db
          .update(recoveries)
          .set({ status: RecoveryStatus.SCHEDULED, scheduledAt: new Date() })
          .where(eq(recoveries.id, recoveryId));
      } else {
        validateTransition(
          rec.status as RecoveryStatus,
          RecoveryStatus.COMPLETED,
          ALLOWED_RECOVERY_TRANSITIONS,
        );
      }

      const [completed] = await db
        .update(recoveries)
        .set({
          verifiedByStaffId: req.authUser!.id,
          handedOverToName: parsed.data.handedOverToName,
          idCheckMethod: parsed.data.idCheckMethod,
          notes: parsed.data.notes ?? rec.notes,
          status: RecoveryStatus.COMPLETED,
          completedAt: new Date(),
        })
        .where(eq(recoveries.id, recoveryId))
        .returning();

      const [match] = await db.select().from(matches).where(eq(matches.id, rec.matchId)).limit(1);
      if (match) {
        await db
          .update(reports)
          .set({ status: ReportStatus.CLOSED, updatedAt: new Date() })
          .where(inArray(reports.id, [match.lostReportId, match.foundReportId]));
      }

      await sendIdempotentNotification({
        userId: claim.claimantId,
        eventKey: `recovery_completed:rec_${recoveryId}`,
        type: 'RECOVERY_COMPLETED',
        title: 'Item handover completed',
        message: `Handover confirmed at desk by staff (${parsed.data.idCheckMethod}). Case closed.`,
        relatedEntityType: 'RECOVERY',
        relatedEntityId: recoveryId,
      });

      await recordAuditEvent({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'HANDOVER_COMPLETED',
        entityType: 'RECOVERY',
        entityId: recoveryId,
        ipAddress: req.ip,
        metadata: {
          handedOverToName: parsed.data.handedOverToName,
          idCheckMethod: parsed.data.idCheckMethod,
        },
      });

      await recordWorkflowStage({
        triggerType: 'DESK_HANDOVER_VERIFIED',
        entityType: 'RECOVERY',
        entityId: recoveryId,
        currentStage: '6. Handover Closure',
        stagesCompleted: [
          '1. Report Intake',
          '2. Candidate Matching',
          '3. Verification Prep',
          '4. Claim Triage',
          '5. Notification',
          '6. Handover Closure',
        ],
        requiresHumanGate: true,
        gateStatus: 'APPROVED',
        summary: `Physical handover verified by Staff #${req.authUser!.id} (${parsed.data.idCheckMethod}). Reports closed with full audit trail.`,
      });

      res.json({ recovery: completed });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to complete handover.';
      res.status(400).json({ error: msg });
    }
  },
);

// ---------------------------------------------------------------------------
// 9. NOTIFICATIONS (F-10)
// ---------------------------------------------------------------------------

apiRouter.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.authUser!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(50);
    res.json({ notifications: rows });
  } catch (err) {
    console.error('List notifications error:', err);
    res.status(500).json({ error: 'Failed to load notifications.' });
  }
});

apiRouter.patch('/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid notification ID.' });
    return;
  }
  try {
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.id, id), eq(notifications.userId, req.authUser!.id)));
    res.json({ ok: true });
  } catch (err) {
    console.error('Mark notification read error:', err);
    res.status(500).json({ error: 'Failed to update notification.' });
  }
});

apiRouter.post('/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.userId, req.authUser!.id), sql`${notifications.readAt} IS NULL`));
    res.json({ ok: true });
  } catch (err) {
    console.error('Mark all notifications read error:', err);
    res.status(500).json({ error: 'Failed to mark notifications as read.' });
  }
});

// ---------------------------------------------------------------------------
// 10. ADMIN, DUPLICATE MERGE, AUDIT, METRICS & EVALUATION (F-12, F-13, F-14, F-15)
// ---------------------------------------------------------------------------

apiRouter.get(
  '/admin/users',
  requireAuth,
  requireRole('ADMIN'),
  async (_req, res) => {
    try {
      const rows = await db
        .select({
          id: users.id,
          uid: users.uid,
          name: users.name,
          email: users.email,
          role: users.role,
          accountStatus: users.accountStatus,
          department: users.department,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.createdAt));
      res.json({ users: rows });
    } catch (err) {
      console.error('Admin list users error:', err);
      res.status(500).json({ error: 'Failed to load users.' });
    }
  },
);

apiRouter.post(
  '/admin/users',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(100),
      email: z.string().trim().email(),
      password: z.string().min(8).max(128),
      role: z.enum(['USER', 'STAFF', 'ADMIN']),
      department: z.string().trim().max(100).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid user details (minimum 8-character password).' });
      return;
    }

    try {
      const email = parsed.data.email.toLowerCase();
      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);
      if (existing.length > 0) {
        res.status(409).json({ error: 'Email already registered.' });
        return;
      }

      const [created] = await db
        .insert(users)
        .values({
          uid: `local:${crypto.randomUUID()}`,
          name: parsed.data.name,
          email,
          passwordHash: hashPassword(parsed.data.password),
          role: parsed.data.role,
          department: parsed.data.department ?? null,
          accountStatus: 'ACTIVE',
        })
        .returning();

      await recordAuditEvent({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'ADMIN_CREATED_USER',
        entityType: 'USER',
        entityId: created.id,
        ipAddress: req.ip,
        metadata: { role: created.role },
      });

      res.status(201).json({
        user: {
          id: created.id,
          name: created.name,
          email: created.email,
          role: created.role,
          department: created.department,
          accountStatus: created.accountStatus,
        },
      });
    } catch (err) {
      console.error('Admin create user error:', err);
      res.status(500).json({ error: 'Failed to create user.' });
    }
  },
);

apiRouter.patch(
  '/admin/users/:id/role',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const schema = z.object({
      role: z.enum(['USER', 'STAFF', 'ADMIN']),
      accountStatus: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || !Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid role update request.' });
      return;
    }

    if (
      id === req.authUser!.id &&
      (parsed.data.role !== 'ADMIN' || parsed.data.accountStatus === 'SUSPENDED')
    ) {
      res.status(400).json({ error: 'Administrators cannot demote or suspend their own active account.' });
      return;
    }

    try {
      const [updated] = await db
        .update(users)
        .set({
          role: parsed.data.role,
          ...(parsed.data.accountStatus ? { accountStatus: parsed.data.accountStatus } : {}),
        })
        .where(eq(users.id, id))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }

      await recordAuditEvent({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'USER_ROLE_UPDATED',
        entityType: 'USER',
        entityId: id,
        ipAddress: req.ip,
        metadata: { role: parsed.data.role, accountStatus: updated.accountStatus },
      });

      res.json({
        user: {
          id: updated.id,
          name: updated.name,
          email: updated.email,
          role: updated.role,
          accountStatus: updated.accountStatus,
        },
      });
    } catch (err) {
      console.error('Role update error:', err);
      res.status(500).json({ error: 'Failed to update user role.' });
    }
  },
);

apiRouter.post(
  '/admin/reports/merge-duplicate',
  requireAuth,
  requireRole('STAFF', 'ADMIN'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      duplicateReportId: z.number().int().positive(),
      primaryReportId: z.number().int().positive(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || parsed.data.duplicateReportId === parsed.data.primaryReportId) {
      res.status(400).json({ error: 'Provide distinct duplicate and primary report IDs.' });
      return;
    }

    try {
      const [dup] = await db
        .select()
        .from(reports)
        .where(eq(reports.id, parsed.data.duplicateReportId))
        .limit(1);
      if (!dup) {
        res.status(404).json({ error: 'Duplicate report not found.' });
        return;
      }

      validateTransition(
        dup.status as ReportStatus,
        ReportStatus.DUPLICATE,
        ALLOWED_REPORT_TRANSITIONS,
      );

      const [updated] = await db
        .update(reports)
        .set({
          status: ReportStatus.DUPLICATE,
          duplicateOfId: parsed.data.primaryReportId,
          updatedAt: new Date(),
        })
        .where(eq(reports.id, parsed.data.duplicateReportId))
        .returning();

      await recordAuditEvent({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'REPORT_MERGED_DUPLICATE',
        entityType: 'REPORT',
        entityId: parsed.data.duplicateReportId,
        ipAddress: req.ip,
        metadata: { primaryReportId: parsed.data.primaryReportId },
      });

      res.json({ report: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to merge duplicate report.';
      res.status(400).json({ error: msg });
    }
  },
);

apiRouter.post(
  '/admin/retention-purge',
  requireAuth,
  requireRole('ADMIN'),
  async (req: AuthRequest, res) => {
    try {
      const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const closedReports = await db
        .select({ id: reports.id })
        .from(reports)
        .where(and(eq(reports.status, ReportStatus.CLOSED), sql`${reports.updatedAt} <= ${cutoff}`));

      const closedIds = closedReports.map((r) => r.id);
      let purgedImages = 0;

      if (closedIds.length > 0) {
        const resImgs = await db
          .update(reportImages)
          .set({ purgedAt: new Date() })
          .where(and(inArray(reportImages.reportId, closedIds), sql`${reportImages.purgedAt} IS NULL`))
          .returning({ id: reportImages.id });
        purgedImages = resImgs.length;
      }

      await recordAuditEvent({
        actorId: req.authUser!.id,
        actorRole: req.authUser!.role,
        action: 'RETENTION_PURGE_EXECUTED',
        entityType: 'SYSTEM',
        entityId: 0,
        ipAddress: req.ip,
        metadata: { closedReportsChecked: closedIds.length, purgedImages },
      });

      res.json({ closedReportsChecked: closedIds.length, purgedImages });
    } catch (err) {
      console.error('Retention purge error:', err);
      res.status(500).json({ error: 'Retention purge failed.' });
    }
  },
);

apiRouter.get(
  '/admin/audit-events',
  requireAuth,
  requireRole('STAFF', 'ADMIN'),
  async (_req, res) => {
    try {
      const rows = await db
        .select({
          event: auditEvents,
          actorName: users.name,
          actorEmail: users.email,
        })
        .from(auditEvents)
        .leftJoin(users, eq(auditEvents.actorId, users.id))
        .orderBy(desc(auditEvents.timestamp))
        .limit(100);
      res.json({
        auditEvents: rows.map((r) => ({
          ...r.event,
          actorName: r.actorName ?? 'System',
          actorEmail: r.actorEmail ?? null,
        })),
      });
    } catch (err) {
      console.error('Audit events error:', err);
      res.status(500).json({ error: 'Failed to load audit log.' });
    }
  },
);

apiRouter.get(
  '/admin/metrics',
  requireAuth,
  requireRole('STAFF', 'ADMIN'),
  async (_req, res) => {
    try {
      const allReports = await db
        .select({ report: reports, item: items, category: categories, location: locations })
        .from(reports)
        .innerJoin(items, eq(reports.itemId, items.id))
        .innerJoin(categories, eq(items.categoryId, categories.id))
        .innerJoin(locations, eq(reports.locationId, locations.id));

      const allMatches = await db.select().from(matches);
      const allClaims = await db.select().from(claims);
      const allRecoveries = await db.select().from(recoveries);

      const totalLost = allReports.filter((r) => r.report.reportType === 'LOST').length;
      const totalFound = allReports.filter((r) => r.report.reportType === 'FOUND').length;
      const potentialMatches = allMatches.filter(
        (m) =>
          m.status === MatchStatus.SUGGESTED ||
          m.status === MatchStatus.STAFF_REVIEW ||
          m.status === MatchStatus.VERIFICATION_OPEN,
      ).length;
      const pendingClaims = allClaims.filter(
        (c) =>
          c.status === ClaimStatus.SUBMITTED ||
          c.status === ClaimStatus.UNDER_REVIEW ||
          c.status === ClaimStatus.MORE_INFO_REQUESTED,
      ).length;
      const recoveredItems = allRecoveries.filter(
        (r) => r.status === RecoveryStatus.COMPLETED,
      ).length;

      // Category & Zone Breakdown
      const byCategoryMap = new Map<string, { name: string; lost: number; found: number }>();
      const byZoneMap = new Map<string, { name: string; zoneCode: string; count: number }>();
      for (const row of allReports) {
        const c = byCategoryMap.get(row.category.name) ?? {
          name: row.category.name,
          lost: 0,
          found: 0,
        };
        if (row.report.reportType === 'LOST') c.lost += 1;
        else c.found += 1;
        byCategoryMap.set(row.category.name, c);

        const z = byZoneMap.get(row.location.zoneCode) ?? {
          name: row.location.name,
          zoneCode: row.location.zoneCode,
          count: 0,
        };
        z.count += 1;
        byZoneMap.set(row.location.zoneCode, z);
      }

      // Compute Holdout Eval Metrics from labelled synthetic POS-* / NEG-* pairs
      const reportById = Object.fromEntries(allReports.map((r) => [r.report.id, r]));
      const posPairs = new Set(
        allReports
          .filter((r) => r.report.evalPairKey?.startsWith('POS-'))
          .map((r) => r.report.evalPairKey!),
      );

      let hitsAt5 = 0;
      let top1Hits = 0;
      let truePositivesSurfaced = 0;
      let falsePositivesSurfaced = 0;

      for (const pairKey of posPairs) {
        const lostRow = allReports.find(
          (r) => r.report.evalPairKey === pairKey && r.report.reportType === 'LOST',
        );
        if (!lostRow) continue;
        const ranked = allMatches
          .filter((m) => m.lostReportId === lostRow.report.id)
          .sort((a, b) => b.totalScore - a.totalScore)
          .slice(0, 5);

        const top5FoundKeys = ranked.map(
          (m) => reportById[m.foundReportId]?.report.evalPairKey,
        );
        if (top5FoundKeys.includes(pairKey)) hitsAt5++;
        if (top5FoundKeys[0] === pairKey) top1Hits++;
        for (const m of ranked) {
          const fk = reportById[m.foundReportId]?.report.evalPairKey;
          if (fk === pairKey) truePositivesSurfaced++;
          else if (m.totalScore >= 60) falsePositivesSurfaced++;
        }
      }

      const evalDenom = Math.max(1, posPairs.size);
      const surfacedDenom = Math.max(1, truePositivesSurfaced + falsePositivesSurfaced);

      res.json({
        summary: {
          totalLost,
          totalFound,
          potentialMatches,
          pendingClaims,
          recoveredItems,
          recoveryRate: totalLost > 0 ? Number(((recoveredItems / totalLost) * 100).toFixed(1)) : 0,
        },
        evaluation: {
          labelledPositivePairs: posPairs.size,
          recallAt5: Number(((hitsAt5 / evalDenom) * 100).toFixed(1)),
          precisionAt5: Number(((truePositivesSurfaced / surfacedDenom) * 100).toFixed(1)),
          top1Accuracy: Number(((top1Hits / evalDenom) * 100).toFixed(1)),
          falsePositiveRate: Number(((falsePositivesSurfaced / surfacedDenom) * 100).toFixed(1)),
        },
        byCategory: Array.from(byCategoryMap.values()),
        byZone: Array.from(byZoneMap.values()).sort((a, b) => b.count - a.count),
      });
    } catch (err) {
      console.error('Metrics error:', err);
      res.status(500).json({ error: 'Failed to compute metrics.' });
    }
  },
);

apiRouter.get(
  '/workflow-runs',
  requireAuth,
  requireRole('STAFF', 'ADMIN'),
  async (_req, res) => {
    try {
      const rows = await db
        .select()
        .from(workflowRuns)
        .orderBy(desc(workflowRuns.createdAt))
        .limit(40);
      res.json({ workflowRuns: rows });
    } catch (err) {
      console.error('Workflow runs error:', err);
      res.status(500).json({ error: 'Failed to load workflow history.' });
    }
  },
);

apiRouter.use((_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});
