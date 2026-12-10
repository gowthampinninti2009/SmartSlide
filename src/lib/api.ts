import { auth } from './firebase.ts';

// Session token kept strictly in JS memory (never localStorage/sessionStorage)
let inMemorySessionToken: string | null = null;

export function setInMemorySessionToken(token: string | null): void {
  inMemorySessionToken = token;
}

export function getInMemorySessionToken(): string | null {
  return inMemorySessionToken;
}

export async function getActiveAuthHeader(): Promise<string | null> {
  if (inMemorySessionToken) {
    return `Bearer ${inMemorySessionToken}`;
  }
  await auth.authStateReady();
  const fbUser = auth.currentUser;
  if (fbUser) {
    const idToken = await fbUser.getIdToken();
    return `Bearer ${idToken}`;
  }
  return null;
}

export async function apiFetch<T = unknown>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  const authHeader = await getActiveAuthHeader();
  if (authHeader && !headers.has('Authorization')) {
    headers.set('Authorization', authHeader);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`/api/v1${path}`, {
    ...init,
    headers,
  });

  const contentType = res.headers.get('content-type') ?? '';
  const data = contentType.includes('application/json')
    ? await res.json()
    : { error: await res.text() };

  if (!res.ok) {
    throw new Error(
      (data as { error?: string })?.error || `Request failed (${res.status})`,
    );
  }

  return data as T;
}
