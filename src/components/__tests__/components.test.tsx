// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BrandWordmark } from '../BrandWordmark.tsx';
import { formatRelativeTime, StatusText } from '../StatusText.tsx';
import { TopBar } from '../TopBar.tsx';
import { WorkspaceShell } from '../WorkspaceShell.tsx';
import type { UserProfile } from '../../types/smartfind.ts';

const USER_MOCK: UserProfile = {
  id: 10,
  uid: 'local:u10',
  name: 'Jordan Rivera',
  email: 'jordan@campus.edu',
  role: 'USER',
  department: 'Computer Science',
  accountStatus: 'ACTIVE',
};

const ADMIN_MOCK: UserProfile = {
  ...USER_MOCK,
  id: 1,
  role: 'ADMIN',
  name: 'Admin Staff',
};

describe('UI shared components', () => {
  it('renders BrandWordmark with two-tone Smart + Find styling', () => {
    render(<BrandWordmark />);
    expect(screen.getByText('Smart')).toHaveClass('text-white');
    expect(screen.getByText('Find')).toHaveClass('text-red-500');
  });

  it('renders StatusText tones and formats relative timestamps cleanly', () => {
    const { rerender } = render(<StatusText status="APPROVED" />);
    expect(screen.getByText('Approved')).toBeInTheDocument();

    rerender(<StatusText status="REJECTED" />);
    expect(screen.getByText('Rejected')).toBeInTheDocument();

    rerender(<StatusText status="UNDER_REVIEW" />);
    expect(screen.getByText('Under Review')).toBeInTheDocument();

    rerender(<StatusText status="CUSTOM_STATE" />);
    expect(screen.getByText('CUSTOM STATE')).toBeInTheDocument();

    const now = new Date().toISOString();
    expect(formatRelativeTime(now)).toBe('1m ago');
    const twoHoursAgo = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    expect(formatRelativeTime(twoHoursAgo)).toBe('2h ago');
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
    expect(formatRelativeTime(threeDaysAgo)).toBe('3d ago');
  });

  it('renders TopBar navigation actions for unauthenticated and authenticated users', () => {
    const onNavigate = vi.fn();
    const { rerender } = render(<TopBar currentUser={null} onNavigate={onNavigate} />);

    fireEvent.click(screen.getByText('Browse Registry'));
    expect(onNavigate).toHaveBeenCalledWith('browse');

    fireEvent.click(screen.getByText('Report Lost'));
    expect(onNavigate).toHaveBeenCalledWith('login');

    fireEvent.click(screen.getByLabelText('Go to SmartFind home page'));
    expect(onNavigate).toHaveBeenCalledWith('landing');

    fireEvent.click(screen.getByText('Report Found'));
    expect(onNavigate).toHaveBeenCalledWith('login');

    fireEvent.click(screen.getByText('Create Account'));
    expect(onNavigate).toHaveBeenCalledWith('register');

    fireEvent.click(screen.getByText('Sign In'));
    expect(onNavigate).toHaveBeenCalledWith('login');

    rerender(<TopBar currentUser={USER_MOCK} onNavigate={onNavigate} />);
    fireEvent.click(screen.getByText('Report Found'));
    expect(onNavigate).toHaveBeenCalledWith('report-found');
    fireEvent.click(screen.getByText('My Workspace'));
    expect(onNavigate).toHaveBeenCalledWith('dashboard');
    fireEvent.click(screen.getByText('Open Workspace'));
    expect(onNavigate).toHaveBeenCalledWith('dashboard');
  });

  it('enforces role visibility, unread badge, Escape drawer dismissal, and logout in WorkspaceShell', () => {
    const onNavigate = vi.fn();
    const onLogout = vi.fn();

    const { rerender } = render(
      <WorkspaceShell
        currentUser={USER_MOCK}
        activeRoute="dashboard"
        unreadNotifications={3}
        pageTitle="Dashboard"
        onNavigate={onNavigate}
        onLogout={onLogout}
      >
        <div>Workspace Content</div>
      </WorkspaceShell>,
    );

    expect(screen.getByText('Workspace Content')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.queryByText('Admin & Evaluation')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Dashboard/ })).toHaveAttribute('aria-current', 'page');

    fireEvent.click(screen.getByLabelText('Go to SmartFind home page'));
    expect(onNavigate).toHaveBeenCalledWith('landing');

    fireEvent.click(screen.getByRole('button', { name: 'Report Lost' }));
    expect(onNavigate).toHaveBeenCalledWith('report-lost');
    fireEvent.click(screen.getByRole('button', { name: 'Report Found' }));
    expect(onNavigate).toHaveBeenCalledWith('report-found');

    // Open mobile drawer, click item, reopen and close via close button & Escape key
    fireEvent.click(screen.getByLabelText('Open navigation'));
    const dialog = screen.getByRole('dialog', { name: 'Mobile workspace navigation' });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Close navigation'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Open navigation'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Sign Out/i }));
    expect(onLogout).toHaveBeenCalledTimes(1);

    // Admin sees Staff & Admin links
    rerender(
      <WorkspaceShell
        currentUser={ADMIN_MOCK}
        activeRoute="admin"
        unreadNotifications={0}
        pageTitle="Admin & Evaluation"
        onNavigate={onNavigate}
        onLogout={onLogout}
      >
        <div>Admin Panel</div>
      </WorkspaceShell>,
    );
    expect(screen.getByRole('button', { name: 'Staff Review Desk' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Admin & Evaluation' })).toBeInTheDocument();
  });
});
