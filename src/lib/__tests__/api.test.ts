// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockAuth } = vi.hoisted(() => ({
  mockAuth: {
    authStateReady: vi.fn().mockResolvedValue(undefined),
    currentUser: null as null | { getIdToken: () => Promise<string> },
  },
}));

vi.mock('../firebase.ts', () => ({
  auth: mockAuth,
}));

import {
  apiFetch,
  getActiveAuthHeader,
  getInMemorySessionToken,
  setInMemorySessionToken,
} from '../api.ts';

describe('API client utilities', () => {
  beforeEach(() => {
    setInMemorySessionToken(null);
    mockAuth.currentUser = null;
  });

  it('manages in-memory session tokens and resolves auth headers cleanly', async () => {
    expect(getInMemorySessionToken()).toBeNull();
    expect(await getActiveAuthHeader()).toBeNull();

    setInMemorySessionToken('sf1.demo.sig');
    expect(getInMemorySessionToken()).toBe('sf1.demo.sig');
    expect(await getActiveAuthHeader()).toBe('Bearer sf1.demo.sig');

    setInMemorySessionToken(null);
    mockAuth.currentUser = { getIdToken: async () => 'fb-id-token' };
    expect(await getActiveAuthHeader()).toBe('Bearer fb-id-token');
  });

  it('attaches Content-Type and Authorization headers and handles JSON/text errors', async () => {
    setInMemorySessionToken('sf1.demo.sig');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const data = await apiFetch<{ ok: boolean }>('/reports', {
      method: 'POST',
      body: JSON.stringify({ title: 'Bottle' }),
    });
    expect(data.ok).toBe(true);
    const [, init] = fetchSpy.mock.calls[0];
    const headers = init?.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer sf1.demo.sig');
    expect(headers.get('Content-Type')).toBe('application/json');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403,
        headers: { 'content-type': 'application/json' },
      }),
    );
    await expect(apiFetch('/admin/users')).rejects.toThrow('Forbidden');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('Server crashed', {
        status: 500,
        headers: { 'content-type': 'text/plain' },
      }),
    );
    await expect(apiFetch('/broken')).rejects.toThrow('Server crashed');
  });
});
