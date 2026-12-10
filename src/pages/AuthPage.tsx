import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch, setInMemorySessionToken } from '../lib/api.ts';
import { signInWithGooglePopup } from '../lib/firebase.ts';
import type { UserProfile } from '../types/smartfind.ts';
import type { AppRoute } from '../components/TopBar.tsx';
import { BrandWordmark } from '../components/BrandWordmark.tsx';

interface AuthPageProps {
  mode: 'login' | 'register';
  onAuthSuccess: (user: UserProfile) => void;
  onNavigate: (route: AppRoute) => void;
}

export function AuthPage({ mode, onAuthSuccess, onNavigate }: AuthPageProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [department, setDepartment] = useState('');
  const [phone, setPhone] = useState('');
  const [hasAdmin, setHasAdmin] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ hasAdmin: boolean }>('/auth/bootstrap-status')
      .then((res) => setHasAdmin(res.hasAdmin))
      .catch(() => setHasAdmin(true));
  }, []);

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'register') {
        const res = await apiFetch<{ token: string; user: UserProfile }>('/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            name,
            email,
            password,
            department: department || undefined,
            phone: phone || undefined,
          }),
        });
        setInMemorySessionToken(res.token);
        onAuthSuccess(res.user);
      } else {
        const res = await apiFetch<{ token: string; user: UserProfile }>('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        setInMemorySessionToken(res.token);
        onAuthSuccess(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      setInMemorySessionToken(null);
      await signInWithGooglePopup();
      const res = await apiFetch<{ user: UserProfile }>('/auth/session', {
        method: 'POST',
      });
      onAuthSuccess(res.user);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-closed-by-user') {
        setError('Google Sign-In popup was closed before completing.');
      } else if (code === 'auth/popup-blocked') {
        setError('Sign-in popup was blocked by your browser. Please allow popups or use email login.');
      } else {
        setError(err instanceof Error ? err.message : 'Google Sign-In could not be completed.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] sf-grid-backdrop flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-[#131317] border border-zinc-800 rounded-xl overflow-hidden shadow-2xl shadow-black/60">
        <div className="bg-[#0f0f12] px-8 py-6 text-white border-b border-zinc-800">
          <div className="text-xs font-mono font-semibold uppercase tracking-wider flex items-center gap-1.5">
            <BrandWordmark className="text-xs" />
            <span className="text-teal-400">Access Control</span>
          </div>
          <h1 className="mt-1.5 font-display text-2xl font-bold">
            {mode === 'login' ? 'Sign in to your workspace' : 'Create your SmartFind account'}
          </h1>
          <p className="mt-1.5 text-xs text-zinc-300">
            {mode === 'login'
              ? 'Access lost/found reports, blind verification claims, or staff triage.'
              : 'Register to submit reports and coordinate verified campus recoveries.'}
          </p>
        </div>

        <div className="p-8">
          {hasAdmin === false && (
            <div className="mb-4 p-3.5 bg-teal-950/40 border border-teal-800/70 rounded-lg text-xs text-teal-200">
              First-run workspace setup: the first account created or signed in via Google receives Administrator privileges to configure campus staff roles.
            </div>
          )}

          {error && (
            <div className="mb-4 p-3.5 bg-red-950/60 border border-red-800/70 rounded-lg text-xs text-red-200" role="alert">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 bg-[#18181b] border border-zinc-700 hover:border-teal-500/60 hover:bg-[#222228] rounded-lg text-sm font-medium text-zinc-100 transition-colors cursor-pointer disabled:opacity-50"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.3 0 6.08-1.09 8.11-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.23 1.18-3.26 0-6.02-2.2-7-5.16H1.01v3.14C3.05 21.2 7.21 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5 14.01c-.25-.74-.39-1.54-.39-2.36 0-.82.14-1.62.39-2.36V6.15H1.01C.37 7.43 0 8.87 0 11.65s.37 4.22 1.01 5.5l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.79 0 3.41.62 4.68 1.83l3.51-3.51C18.08 1.19 15.3 0 12 0 7.21 0 3.05 2.8 1.01 6.85l3.99 3.14c.98-2.96 3.74-5.24 7-5.24Z"
              />
            </svg>
            <span>Continue with Google</span>
          </button>

          <div className="my-6 flex items-center gap-3 text-xs text-zinc-400">
            <div className="flex-1 h-px bg-zinc-800" />
            <span>or use institutional email</span>
            <div className="flex-1 h-px bg-zinc-800" />
          </div>

          <form onSubmit={handleEmailSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-medium text-zinc-300 mb-1">
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Jordan Rivera"
                  className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-zinc-300 mb-1">
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@campus.edu"
                className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-zinc-300 mb-1">
                Password {mode === 'register' && <span className="text-zinc-400">(8+ characters)</span>}
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            {mode === 'register' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="auth-dept" className="block text-xs font-medium text-zinc-300 mb-1">
                    Department (optional)
                  </label>
                  <input
                    id="auth-dept"
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="Engineering"
                    className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <div>
                  <label htmlFor="auth-phone" className="block text-xs font-medium text-zinc-300 mb-1">
                    Phone (optional)
                  </label>
                  <input
                    id="auth-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="555-0142"
                    className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 bg-teal-700 hover:bg-teal-600 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Processing...' : mode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>

          <div className="mt-6 text-center text-xs text-zinc-400">
            {mode === 'login' ? (
              <>
                Need an account?{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('register')}
                  className="font-semibold text-teal-400 hover:text-teal-300 hover:underline cursor-pointer transition-colors"
                >
                  Register here
                </button>
              </>
            ) : (
              <>
                Already registered?{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('login')}
                  className="font-semibold text-teal-400 hover:text-teal-300 hover:underline cursor-pointer transition-colors"
                >
                  Sign in
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
