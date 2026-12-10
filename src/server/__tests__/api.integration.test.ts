import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockSelectQueue,
  mockSeed,
  mockRecordAudit,
  mockUserById,
} = vi.hoisted(() => ({
  mockSelectQueue: [] as Array<unknown[]>,
  mockSeed: vi.fn().mockResolvedValue(undefined),
  mockRecordAudit: vi.fn().mockResolvedValue(undefined),
  mockUserById: new Map<number, { id: number; uid: string; name: string; email: string; role: string; accountStatus: string }>(),
}));

function makeSelectChain(rowsProvider: () => unknown[]) {
  const chain = {
    from: () => chain,
    innerJoin: () => chain,
    where: () => chain,
    orderBy: () => chain,
    limit: () => chain,
    offset: () => chain,
    then: (resolve: (val: unknown[]) => void, reject?: (err: unknown) => void) =>
      Promise.resolve(rowsProvider()).then(resolve, reject),
  };
  return chain;
}

vi.mock('../seed.ts', () => ({
  seedCampusDataIfEmpty: mockSeed,
}));

vi.mock('../auth.ts', async () => {
  const actual = await vi.importActual<typeof import('../auth.ts')>('../auth.ts');
  return {
    ...actual,
    recordAuditEvent: mockRecordAudit,
    resolveAuthUserFromHeader: vi.fn(async (authHeader?: string) => {
      if (!authHeader?.startsWith('Bearer ')) return null;
      const { verifySessionToken } = await import('../security.ts');
      const payload = verifySessionToken(authHeader.slice(7));
      if (!payload) return null;
      return mockUserById.get(payload.userId) ?? null;
    }),
    optionalAuth: async (req: { headers: { authorization?: string }; authUser?: unknown }, _res: unknown, next: () => void) => {
      const authHeader = req.headers.authorization;
      if (authHeader?.startsWith('Bearer ')) {
        const { verifySessionToken } = await import('../security.ts');
        const payload = verifySessionToken(authHeader.slice(7));
        if (payload) {
          req.authUser = mockUserById.get(payload.userId);
        }
      }
      next();
    },
    requireAuth: async (
      req: { headers: { authorization?: string }; authUser?: unknown },
      res: { status: (code: number) => { json: (body: unknown) => void } },
      next: () => void,
    ) => {
      const authHeader = req.headers.authorization;
      if (authHeader?.startsWith('Bearer ')) {
        const { verifySessionToken } = await import('../security.ts');
        const payload = verifySessionToken(authHeader.slice(7));
        const user = payload ? mockUserById.get(payload.userId) : null;
        if (user && user.accountStatus === 'ACTIVE') {
          req.authUser = user;
          next();
          return;
        }
      }
      res.status(401).json({ error: 'Unauthorized: Valid authentication token required.' });
    },
  };
});

vi.mock('../../db/index.ts', () => ({
  db: {
    select: vi.fn(() => {
      const next = mockSelectQueue.shift() ?? [];
      return makeSelectChain(() => next);
    }),
    insert: vi.fn(() => ({
      values: () => ({
        returning: async () => [{ id: 101, name: 'Test Zone', zoneCode: 'TZ-01' }],
        onConflictDoNothing: async () => undefined,
      }),
    })),
    update: vi.fn(() => ({
      set: () => ({
        where: () => ({
          returning: async () => [],
        }),
      }),
    })),
  },
}));

import { createApp } from '../app.ts';
import { metadataCache } from '../cache.ts';
import { signSessionToken } from '../security.ts';

describe('Express API integration tests', () => {
  const app = createApp();

  beforeEach(() => {
    mockSelectQueue.length = 0;
    metadataCache.invalidate();
    mockUserById.clear();
    mockUserById.set(1, {
      id: 1,
      uid: 'local:user-1',
      name: 'Alex Student',
      email: 'alex@campus.edu',
      role: 'USER',
      accountStatus: 'ACTIVE',
    });
    mockUserById.set(2, {
      id: 2,
      uid: 'local:admin-1',
      name: 'Campus Admin',
      email: 'admin@campus.edu',
      role: 'ADMIN',
      accountStatus: 'ACTIVE',
    });
  });

  it('serves /health and /api/v1/health with hardening headers', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: 'ok',
      service: 'smartfind-api',
      version: '1.1.0',
    });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');

    const apiRes = await request(app).get('/api/v1/health');
    expect(apiRes.status).toBe(200);
    expect(apiRes.body.status).toBe('ok');
  });

  it('returns 404 JSON instead of HTML for unknown API routes', async () => {
    const res = await request(app).get('/api/v1/unknown-endpoint-xyz');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body.error).toBe('API endpoint not found.');
  });

  it('caches /api/v1/categories and /api/v1/locations with Cache-Control headers', async () => {
    mockSelectQueue.push([{ id: 1, name: 'Bags & Backpacks', slug: 'bags-backpacks' }]);
    const first = await request(app).get('/api/v1/categories');
    expect(first.status).toBe(200);
    expect(first.headers['cache-control']).toContain('public');
    expect(first.body.categories).toHaveLength(1);

    // Second request hits metadataCache without consuming mockSelectQueue
    const second = await request(app).get('/api/v1/categories');
    expect(second.status).toBe(200);
    expect(second.body.categories).toHaveLength(1);

    mockSelectQueue.push([{ id: 1, name: 'Library Desk', zoneCode: 'LIB-01' }]);
    const locRes = await request(app).get('/api/v1/locations');
    expect(locRes.status).toBe(200);
    expect(locRes.headers['cache-control']).toContain('max-age=60');
    expect(locRes.body.locations).toHaveLength(1);
  });

  it('enforces authentication and RBAC across user and admin routes', async () => {
    const unauth = await request(app).get('/api/v1/admin/users');
    expect(unauth.status).toBe(401);

    const userToken = signSessionToken({ userId: 1, uid: 'local:user-1', role: 'USER' });
    const forbidden = await request(app)
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${userToken}`);
    expect(forbidden.status).toBe(403);

    const adminToken = signSessionToken({ userId: 2, uid: 'local:admin-1', role: 'ADMIN' });
    mockSelectQueue.push([{ id: 1, name: 'Alex Student', role: 'USER' }]);
    const allowed = await request(app)
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(allowed.status).toBe(200);
    expect(allowed.body.users).toHaveLength(1);
  });

  it('validates report IDs, blocks sensitive PII payloads, and rejects duplicate emails', async () => {
    const badId = await request(app).get('/api/v1/reports/abc');
    expect(badId.status).toBe(400);

    mockSelectQueue.push([]);
    const missing = await request(app).get('/api/v1/reports/99999');
    expect(missing.status).toBe(404);

    // Duplicate registration check
    mockSelectQueue.push([{ id: 1 }]);
    const dupReg = await request(app).post('/api/v1/auth/register').send({
      name: 'Existing User',
      email: 'alex@campus.edu',
      password: 'Password123!',
    });
    expect(dupReg.status).toBe(409);

    // PII blocklist on report submission
    const userToken = signSessionToken({ userId: 1, uid: 'local:user-1', role: 'USER' });
    const piiAttempt = await request(app)
      .post('/api/v1/reports/lost')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        categoryId: 1,
        locationId: 1,
        title: 'Leather wallet with cards',
        publicDescription: 'Black bifold leather wallet dropped near library.',
        incidentAt: new Date().toISOString(),
        privateAttributes: [
          { label: 'Card number', value: '4111 2222 3333 4444' },
          { label: 'Lining', value: 'Navy stitched interior' },
        ],
      });
    expect(piiAttempt.status).toBe(400);
    expect(piiAttempt.body.error).toMatch(/Blocked sensitive value/);
  });

  it('invalidates cached locations when an admin creates a new zone', async () => {
    mockSelectQueue.push([{ id: 1, name: 'Library Desk', zoneCode: 'LIB-01' }]);
    await request(app).get('/api/v1/locations');
    expect(metadataCache.get('locations:active')).toBeDefined();

    const adminToken = signSessionToken({ userId: 2, uid: 'local:admin-1', role: 'ADMIN' });
    mockSelectQueue.push([]); // zoneCode uniqueness check
    const created = await request(app)
      .post('/api/v1/admin/locations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Test Zone',
        zoneCode: 'tz-01',
      });
    expect(created.status).toBe(201);
    expect(metadataCache.get('locations:active')).toBeUndefined();
  });
});
