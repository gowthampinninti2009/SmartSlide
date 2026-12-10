import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { auditEvents, notifications, users } from '../db/schema.ts';
import { verifySessionToken } from './security.ts';

export interface AuthenticatedUser {
  id: number;
  uid: string;
  name: string;
  email: string;
  role: 'USER' | 'STAFF' | 'ADMIN';
  accountStatus: string;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

export async function syncFirebaseUser(
  uid: string,
  email: string,
  name?: string,
): Promise<AuthenticatedUser> {
  const existing = await db
    .select()
    .from(users)
    .where(eq(users.uid, uid))
    .limit(1);

  if (existing.length > 0) {
    const u = existing[0];
    return {
      id: u.id,
      uid: u.uid,
      name: u.name,
      email: u.email,
      role: u.role as 'USER' | 'STAFF' | 'ADMIN',
      accountStatus: u.accountStatus,
    };
  }

  // Check if a user with the same email already exists (e.g. registered via email first)
  const byEmail = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (byEmail.length > 0) {
    const updated = await db
      .update(users)
      .set({ uid, name: name || byEmail[0].name })
      .where(eq(users.id, byEmail[0].id))
      .returning();
    const u = updated[0];
    return {
      id: u.id,
      uid: u.uid,
      name: u.name,
      email: u.email,
      role: u.role as 'USER' | 'STAFF' | 'ADMIN',
      accountStatus: u.accountStatus,
    };
  }

  // Check if any real ADMIN exists yet; if none exists, bootstrap first Google user as ADMIN
  const admins = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.role, 'ADMIN'))
    .limit(1);

  const assignedRole = admins.length === 0 ? 'ADMIN' : 'USER';
  try {
    const inserted = await db
      .insert(users)
      .values({
        uid,
        email,
        name: name || email.split('@')[0],
        role: assignedRole,
        accountStatus: 'ACTIVE',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email },
      })
      .returning();

    const u = inserted[0];
    return {
      id: u.id,
      uid: u.uid,
      name: u.name,
      email: u.email,
      role: u.role as 'USER' | 'STAFF' | 'ADMIN',
      accountStatus: u.accountStatus,
    };
  } catch {
    const retry = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    if (retry.length > 0) {
      const u = retry[0];
      return {
        id: u.id,
        uid: u.uid,
        name: u.name,
        email: u.email,
        role: u.role as 'USER' | 'STAFF' | 'ADMIN',
        accountStatus: u.accountStatus,
      };
    }
    throw new Error('Failed to synchronize Firebase user.');
  }
}

export async function resolveAuthUserFromHeader(
  authHeader: string | undefined,
): Promise<AuthenticatedUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  // 1. Check server-signed session token
  if (token.startsWith('sf1.')) {
    const payload = verifySessionToken(token);
    if (!payload) return null;
    const rows = await db
      .select()
      .from(users)
      .where(eq(users.id, payload.userId))
      .limit(1);
    if (rows.length === 0 || rows[0].accountStatus !== 'ACTIVE') return null;
    const u = rows[0];
    return {
      id: u.id,
      uid: u.uid,
      name: u.name,
      email: u.email,
      role: u.role as 'USER' | 'STAFF' | 'ADMIN',
      accountStatus: u.accountStatus,
    };
  }

  // 2. Otherwise verify Firebase ID token
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email;
    if (!email) return null;
    const synced = await syncFirebaseUser(decoded.uid, email, decoded.name);
    if (synced.accountStatus !== 'ACTIVE') return null;
    return synced;
  } catch {
    return null;
  }
}

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const user = await resolveAuthUserFromHeader(req.headers.authorization);
    if (user) req.authUser = user;
  } catch {
    // ignore optional auth failure
  }
  next();
};

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const user = await resolveAuthUserFromHeader(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: 'Unauthorized: Valid authentication token required.' });
      return;
    }
    req.authUser = user;
    next();
  } catch (err) {
    console.error('Authentication check error:', err);
    res.status(401).json({ error: 'Unauthorized: Token verification failed.' });
  }
};

export function requireRole(...allowedRoles: Array<'USER' | 'STAFF' | 'ADMIN'>) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      res.status(403).json({
        error: `Forbidden: Requires ${allowedRoles.join(' or ')} privileges.`,
      });
      return;
    }
    next();
  };
}

export async function recordAuditEvent(params: {
  actorId: number | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: number;
  ipAddress?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    await db.insert(auditEvents).values({
      actorId: params.actorId,
      actorRole: params.actorRole,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      ipAddress: params.ipAddress ?? null,
      metadata: params.metadata ?? {},
    });
  } catch (err) {
    console.error('Failed to record audit event:', err);
  }
}

export async function sendIdempotentNotification(params: {
  userId: number;
  eventKey: string;
  type: string;
  title: string;
  message: string;
  relatedEntityType?: string;
  relatedEntityId?: number;
}): Promise<void> {
  try {
    await db
      .insert(notifications)
      .values({
        userId: params.userId,
        eventKey: params.eventKey,
        type: params.type,
        title: params.title,
        message: params.message,
        relatedEntityType: params.relatedEntityType ?? null,
        relatedEntityId: params.relatedEntityId ?? null,
        deliveryStatus: 'DELIVERED',
      })
      .onConflictDoNothing({ target: notifications.eventKey });
  } catch (err) {
    console.error('Idempotent notification error:', err);
  }
}
