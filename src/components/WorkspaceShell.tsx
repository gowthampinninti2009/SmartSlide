import { useEffect, useState, type ReactNode } from 'react';
import {
  Bell,
  ClipboardCheck,
  FilePlus2,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageSearch,
  Search,
  ShieldAlert,
  Sparkles,
  UserCircle,
  X,
} from 'lucide-react';
import type { UserProfile } from '../types/smartfind.ts';
import type { AppRoute } from './TopBar.tsx';
import { BrandWordmark } from './BrandWordmark.tsx';

interface WorkspaceShellProps {
  currentUser: UserProfile;
  activeRoute: AppRoute;
  unreadNotifications: number;
  pageTitle: string;
  onNavigate: (route: AppRoute) => void;
  onLogout: () => void;
  children: ReactNode;
}

export function WorkspaceShell({
  currentUser,
  activeRoute,
  unreadNotifications,
  pageTitle,
  onNavigate,
  onLogout,
  children,
}: WorkspaceShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const isStaff = currentUser.role === 'STAFF' || currentUser.role === 'ADMIN';
  const isAdmin = currentUser.role === 'ADMIN';

  const navItems: Array<{
    route: AppRoute;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
    visible: boolean;
  }> = [
    { route: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, visible: true },
    { route: 'browse', label: 'Browse & Search', icon: Search, visible: true },
    { route: 'report-lost', label: 'Report Lost Item', icon: FilePlus2, visible: true },
    { route: 'report-found', label: 'Report Found Item', icon: PackageSearch, visible: true },
    { route: 'matches', label: 'Potential Matches', icon: Sparkles, visible: true },
    { route: 'claims', label: 'Verification Claims', icon: ClipboardCheck, visible: true },
    {
      route: 'notifications',
      label: 'Notifications',
      icon: Bell,
      badge: unreadNotifications,
      visible: true,
    },
    { route: 'staff', label: 'Staff Review Desk', icon: ShieldAlert, visible: isStaff },
    { route: 'admin', label: 'Admin & Evaluation', icon: ShieldAlert, visible: isAdmin },
    { route: 'profile', label: 'Profile & Security', icon: UserCircle, visible: true },
  ];

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  const handleSelect = (route: AppRoute) => {
    setMobileOpen(false);
    onNavigate(route);
  };

  return (
    <div className="min-h-screen sf-grid-backdrop flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:bg-teal-700 focus:text-white focus:rounded-lg focus:text-xs focus:font-semibold"
      >
        Skip to main content
      </a>

      {/* Obsidian Charcoal Sidebar */}
      <aside aria-label="Workspace navigation" className="hidden lg:flex lg:w-64 lg:flex-col bg-[#0f0f12] text-zinc-200 border-r border-zinc-800 shrink-0">
        <div className="h-16 px-6 flex items-center justify-between border-b border-zinc-800">
          <button
            type="button"
            onClick={() => handleSelect('landing')}
            aria-label="Go to SmartFind home page"
            className="text-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 rounded"
          >
            <BrandWordmark />
          </button>
          <span className="font-mono text-xs text-teal-400 font-semibold uppercase tracking-wider">
            {currentUser.role}
          </span>
        </div>

        <nav aria-label="Primary workspace" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const Icon = item.icon;
              const isActive = activeRoute === item.route;
              return (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => handleSelect(item.route)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${
                    isActive
                      ? 'bg-teal-700 text-white'
                      : 'text-zinc-300 hover:bg-[#18181b] hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3 whitespace-nowrap">
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span
                      className={`font-mono tabular-nums text-xs ${
                        isActive ? 'text-white font-semibold' : 'text-teal-400 font-semibold'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
        </nav>

        <div className="p-4 border-t border-zinc-800 bg-[#0c0c0f]">
          <div className="text-sm font-medium text-white truncate">{currentUser.name}</div>
          <div className="text-xs text-zinc-400 truncate">{currentUser.email}</div>
          {currentUser.department && (
            <div className="mt-1 text-xs text-zinc-400 truncate">{currentUser.department}</div>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="mt-3 w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#18181b] rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mobile workspace navigation"
          className="fixed inset-0 z-50 lg:hidden flex"
        >
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-72 max-w-full bg-[#0f0f12] text-zinc-100 h-full flex flex-col border-r border-zinc-800 z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-zinc-800">
              <BrandWordmark className="text-lg" />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-2 text-zinc-400 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 rounded"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav aria-label="Mobile workspace" className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems
                .filter((i) => i.visible)
                .map((item) => {
                  const Icon = item.icon;
                  const isActive = activeRoute === item.route;
                  return (
                    <button
                      key={item.route}
                      type="button"
                      onClick={() => handleSelect(item.route)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${
                        isActive ? 'bg-teal-700 text-white' : 'text-zinc-300 hover:bg-[#18181b]'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="w-4 h-4" />
                        <span>{item.label}</span>
                      </span>
                      {typeof item.badge === 'number' && item.badge > 0 && (
                        <span className={`font-mono tabular-nums text-xs ${isActive ? 'text-white' : 'text-teal-400'}`}>
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
            </nav>
            <div className="p-4 border-t border-zinc-800">
              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#18181b] rounded-lg"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="bg-[#0f0f12]/95 backdrop-blur-md border-b border-zinc-800 shrink-0">
          <div className="h-16 px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="lg:hidden p-2 -ml-2 text-zinc-400 hover:text-white"
                aria-label="Open navigation"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="text-sm text-zinc-400 flex items-center gap-2 truncate">
                <span>SmartFind Campus</span>
                <span aria-hidden="true">/</span>
                <span className="font-semibold text-white truncate">{pageTitle}</span>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => handleSelect('report-lost')}
                className="hidden sm:inline-flex px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-600 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                Report Lost
              </button>
              <button
                type="button"
                onClick={() => handleSelect('report-found')}
                className="px-3.5 py-1.5 text-xs font-semibold text-zinc-100 bg-[#18181b] border border-zinc-700 hover:border-teal-500/60 hover:bg-[#222228] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                Report Found
              </button>
            </div>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
