import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { apiFetch, getInMemorySessionToken, setInMemorySessionToken } from './lib/api.ts';
import { auth, signOutFirebase } from './lib/firebase.ts';
import type { Category, LocationZone, NotificationItem, UserProfile } from './types/smartfind.ts';
import { TopBar, type AppRoute } from './components/TopBar.tsx';
import { WorkspaceShell } from './components/WorkspaceShell.tsx';
import { LandingPage } from './pages/LandingPage.tsx';

const AuthPage = lazy(() => import('./pages/AuthPage.tsx').then((m) => ({ default: m.AuthPage })));
const BrowsePage = lazy(() => import('./pages/BrowsePage.tsx').then((m) => ({ default: m.BrowsePage })));
const DashboardPage = lazy(() => import('./pages/DashboardPage.tsx').then((m) => ({ default: m.DashboardPage })));
const ReportFormPage = lazy(() => import('./pages/ReportFormPage.tsx').then((m) => ({ default: m.ReportFormPage })));
const MatchesPage = lazy(() => import('./pages/MatchesPage.tsx').then((m) => ({ default: m.MatchesPage })));
const ClaimsVerificationPage = lazy(() =>
  import('./pages/ClaimsVerificationPage.tsx').then((m) => ({ default: m.ClaimsVerificationPage })),
);
const StaffConsolePage = lazy(() =>
  import('./pages/StaffConsolePage.tsx').then((m) => ({ default: m.StaffConsolePage })),
);
const AdminDashboardPage = lazy(() =>
  import('./pages/AdminDashboardPage.tsx').then((m) => ({ default: m.AdminDashboardPage })),
);
const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage.tsx').then((m) => ({ default: m.NotificationsPage })),
);
const ProfilePage = lazy(() => import('./pages/ProfilePage.tsx').then((m) => ({ default: m.ProfilePage })));

function RouteFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="min-h-[40vh] flex items-center justify-center text-sm text-zinc-400"
    >
      Loading view...
    </div>
  );
}

const ROUTE_TITLES: Record<AppRoute, string> = {
  landing: 'SmartFind',
  login: 'Sign In',
  register: 'Create Account',
  browse: 'Browse & Search',
  dashboard: 'Dashboard',
  'report-lost': 'Report Lost Item',
  'report-found': 'Report Found Item',
  matches: 'Potential Matches',
  claims: 'Ownership Verification',
  notifications: 'Notifications',
  staff: 'Staff Review Desk',
  admin: 'Admin & Evaluation',
  profile: 'Profile & Security',
};

export default function App() {
  const [route, setRoute] = useState<AppRoute>('landing');
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [locations, setLocations] = useState<LocationZone[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [activeClaimId, setActiveClaimId] = useState<number | null>(null);

  const loadMetadata = useCallback(async () => {
    try {
      const [catRes, locRes] = await Promise.all([
        apiFetch<{ categories: Category[] }>('/categories'),
        apiFetch<{ locations: LocationZone[] }>('/locations'),
      ]);
      setCategories(catRes.categories);
      setLocations(locRes.locations);
    } catch (err) {
      console.error('Failed to load campus metadata:', err);
    }
  }, []);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await apiFetch<{ notifications: NotificationItem[] }>('/notifications');
      setNotifications(res.notifications);
    } catch {
      setNotifications([]);
    }
  }, []);

  useEffect(() => {
    loadMetadata();
  }, [loadMetadata]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser && !getInMemorySessionToken()) {
        try {
          const res = await apiFetch<{ user: UserProfile }>('/auth/session', {
            method: 'POST',
          });
          setCurrentUser(res.user);
        } catch {
          setCurrentUser(null);
        }
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (currentUser) {
      loadNotifications();
    } else {
      setNotifications([]);
    }
  }, [currentUser, loadNotifications]);

  const handleAuthSuccess = (user: UserProfile) => {
    setCurrentUser(user);
    setRoute('dashboard');
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore logout audit failure
    }
    setInMemorySessionToken(null);
    await signOutFirebase().catch(() => {});
    setCurrentUser(null);
    setRoute('landing');
  };

  const handleNavigate = (next: AppRoute) => {
    if (
      !currentUser &&
      next !== 'landing' &&
      next !== 'login' &&
      next !== 'register' &&
      next !== 'browse'
    ) {
      setRoute('login');
      return;
    }
    setRoute(next);
  };

  const handleOpenClaim = (claimId: number) => {
    setActiveClaimId(claimId);
    setRoute('claims');
  };

  const unreadCount = notifications.filter((n) => !n.readAt).length;

  if (!authReady) {
    return (
      <div className="min-h-screen sf-grid-backdrop flex items-center justify-center text-sm font-medium text-zinc-200">
        Loading SmartFind...
      </div>
    );
  }

  // Public shell for landing, auth, and unauthenticated browse
  const isWorkspaceRoute =
    currentUser !== null &&
    route !== 'landing' &&
    route !== 'login' &&
    route !== 'register';

  if (!isWorkspaceRoute) {
    return (
      <div className="min-h-screen sf-grid-backdrop">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:bg-teal-700 focus:text-white focus:rounded-lg focus:text-xs focus:font-semibold"
        >
          Skip to main content
        </a>
        <TopBar currentUser={currentUser} onNavigate={handleNavigate} />
        <main id="main-content" tabIndex={-1}>
          {route === 'landing' && (
            <LandingPage
              currentUser={currentUser}
              categories={categories}
              locations={locations}
              onNavigate={handleNavigate}
            />
          )}
          <Suspense fallback={<RouteFallback />}>
            {(route === 'login' || route === 'register') && (
              <AuthPage
                mode={route}
                onAuthSuccess={handleAuthSuccess}
                onNavigate={handleNavigate}
              />
            )}
            {route === 'browse' && (
              <BrowsePage
                currentUser={currentUser}
                categories={categories}
                locations={locations}
              />
            )}
          </Suspense>
        </main>
      </div>
    );
  }

  return (
    <WorkspaceShell
      currentUser={currentUser}
      activeRoute={route}
      unreadNotifications={unreadCount}
      pageTitle={ROUTE_TITLES[route]}
      onNavigate={handleNavigate}
      onLogout={handleLogout}
    >
      <Suspense fallback={<RouteFallback />}>
        {route === 'dashboard' && (
          <DashboardPage
            currentUser={currentUser}
            locations={locations}
            onNavigate={handleNavigate}
          />
        )}
        {route === 'browse' && (
          <BrowsePage
            currentUser={currentUser}
            categories={categories}
            locations={locations}
            onRefreshMatches={loadNotifications}
          />
        )}
        {route === 'report-lost' && (
          <ReportFormPage
            key="report-lost"
            reportType="LOST"
            categories={categories}
            locations={locations}
            onSubmitted={(next) => {
              loadNotifications();
              handleNavigate(next);
            }}
          />
        )}
        {route === 'report-found' && (
          <ReportFormPage
            key="report-found"
            reportType="FOUND"
            categories={categories}
            locations={locations}
            onSubmitted={(next) => {
              loadNotifications();
              handleNavigate(next);
            }}
          />
        )}
        {route === 'matches' && (
          <MatchesPage currentUser={currentUser} onOpenClaim={handleOpenClaim} />
        )}
        {route === 'claims' && (
          <ClaimsVerificationPage
            currentUser={currentUser}
            initialClaimId={activeClaimId}
          />
        )}
        {route === 'notifications' && (
          <NotificationsPage
            notifications={notifications}
            onRefresh={loadNotifications}
            onNavigate={handleNavigate}
            onOpenClaim={handleOpenClaim}
          />
        )}
        {route === 'staff' &&
          (currentUser.role === 'STAFF' || currentUser.role === 'ADMIN' ? (
            <StaffConsolePage
              onNavigate={handleNavigate}
              onOpenClaim={handleOpenClaim}
            />
          ) : (
            <div className="p-8 bg-[#131317] border border-red-800/70 rounded-xl text-sm text-red-300" role="alert">
              Forbidden: Staff or Administrator role required.
            </div>
          ))}
        {route === 'admin' &&
          (currentUser.role === 'ADMIN' ? (
            <AdminDashboardPage
              categories={categories}
              locations={locations}
              onMetaUpdated={loadMetadata}
            />
          ) : (
            <div className="p-8 bg-[#131317] border border-red-800/70 rounded-xl text-sm text-red-300" role="alert">
              Forbidden: Administrator role required.
            </div>
          ))}
        {route === 'profile' && (
          <ProfilePage
            currentUser={currentUser}
            onUserUpdated={(u) => setCurrentUser(u)}
          />
        )}
      </Suspense>
    </WorkspaceShell>
  );
}
