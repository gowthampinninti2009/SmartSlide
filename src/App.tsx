import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { apiFetch, getInMemorySessionToken, setInMemorySessionToken } from './lib/api.ts';
import { auth, signOutFirebase } from './lib/firebase.ts';
import type { Category, LocationZone, NotificationItem, UserProfile } from './types/smartfind.ts';
import { TopBar, type AppRoute } from './components/TopBar.tsx';
import { WorkspaceShell } from './components/WorkspaceShell.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { BrowsePage } from './pages/BrowsePage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { ReportFormPage } from './pages/ReportFormPage.tsx';
import { MatchesPage } from './pages/MatchesPage.tsx';
import { ClaimsVerificationPage } from './pages/ClaimsVerificationPage.tsx';
import { StaffConsolePage } from './pages/StaffConsolePage.tsx';
import { AdminDashboardPage } from './pages/AdminDashboardPage.tsx';
import { NotificationsPage } from './pages/NotificationsPage.tsx';
import { ProfilePage } from './pages/ProfilePage.tsx';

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
        <TopBar currentUser={currentUser} onNavigate={handleNavigate} />
        {route === 'landing' && (
          <LandingPage
            currentUser={currentUser}
            categories={categories}
            locations={locations}
            onNavigate={handleNavigate}
          />
        )}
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
          <div className="p-8 bg-[#131317] border border-red-800/70 rounded-xl text-sm text-red-300">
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
          <div className="p-8 bg-[#131317] border border-red-800/70 rounded-xl text-sm text-red-300">
            Forbidden: Administrator role required.
          </div>
        ))}
      {route === 'profile' && (
        <ProfilePage
          currentUser={currentUser}
          onUserUpdated={(u) => setCurrentUser(u)}
        />
      )}
    </WorkspaceShell>
  );
}
