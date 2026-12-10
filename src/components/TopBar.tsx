import type { UserProfile } from '../types/smartfind.ts';
import { BrandWordmark } from './BrandWordmark.tsx';

export type AppRoute =
  | 'landing'
  | 'login'
  | 'register'
  | 'browse'
  | 'dashboard'
  | 'report-lost'
  | 'report-found'
  | 'matches'
  | 'claims'
  | 'notifications'
  | 'staff'
  | 'admin'
  | 'profile';

interface TopBarProps {
  currentUser: UserProfile | null;
  onNavigate: (route: AppRoute) => void;
}

export function TopBar({ currentUser, onNavigate }: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 bg-[#0f0f12]/95 backdrop-blur-md border-b border-zinc-800">
      <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('landing')}
          aria-label="Go to SmartFind home page"
          className="text-lg whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 rounded"
        >
          <BrandWordmark />
        </button>

        {/* Zone 2: 4 concise single-line text nav links */}
        <nav aria-label="Public navigation" className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-300">
          <button
            type="button"
            onClick={() => onNavigate('browse')}
            className="hover:text-white hover:underline decoration-teal-400/80 underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Browse Registry
          </button>
          <button
            type="button"
            onClick={() => onNavigate(currentUser ? 'report-lost' : 'login')}
            className="hover:text-white hover:underline decoration-teal-400/80 underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Report Lost
          </button>
          <button
            type="button"
            onClick={() => onNavigate(currentUser ? 'report-found' : 'login')}
            className="hover:text-white hover:underline decoration-teal-400/80 underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Report Found
          </button>
          <button
            type="button"
            onClick={() => onNavigate(currentUser ? 'dashboard' : 'register')}
            className="hover:text-white hover:underline decoration-teal-400/80 underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {currentUser ? 'My Workspace' : 'Create Account'}
          </button>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => onNavigate(currentUser ? 'dashboard' : 'login')}
            className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-600 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
          >
            {currentUser ? 'Open Workspace' : 'Sign In'}
          </button>
        </div>
      </div>
    </header>
  );
}
