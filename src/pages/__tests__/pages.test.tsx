// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Category, LocationZone, NotificationItem, ReportSummary, UserProfile } from '../../types/smartfind.ts';

const { mockApiFetch, mockSetToken, mockGooglePopup } = vi.hoisted(() => ({
  mockApiFetch: vi.fn(),
  mockSetToken: vi.fn(),
  mockGooglePopup: vi.fn(),
}));

vi.mock('../../lib/api.ts', () => ({
  apiFetch: mockApiFetch,
  setInMemorySessionToken: mockSetToken,
}));

vi.mock('../../lib/firebase.ts', () => ({
  signInWithGooglePopup: mockGooglePopup,
}));

import { LandingPage } from '../../pages/LandingPage.tsx';
import { AuthPage } from '../../pages/AuthPage.tsx';
import { BrowsePage } from '../../pages/BrowsePage.tsx';
import { ReportFormPage } from '../../pages/ReportFormPage.tsx';
import { NotificationsPage } from '../../pages/NotificationsPage.tsx';
import { ProfilePage } from '../../pages/ProfilePage.tsx';

const CATEGORIES: Category[] = [
  {
    id: 1,
    name: 'Water Bottles',
    slug: 'water-bottles',
    description: 'Flasks & bottles',
    promptHints: ['Sticker artwork', 'Dent location'],
    threshold: 52,
    isActive: true,
  },
];

const LOCATIONS: LocationZone[] = [
  {
    id: 1,
    venueId: 'northbridge',
    name: 'Main Library Atrium',
    zoneCode: 'LIB-01',
    parentZoneId: null,
    deskHours: '08:00–21:00',
    isActive: true,
  },
];

const USER: UserProfile = {
  id: 7,
  uid: 'local:u7',
  name: 'Sam Patel',
  email: 'sam@campus.edu',
  role: 'USER',
  department: 'Engineering',
  phone: '555-0101',
  accountStatus: 'ACTIVE',
};

const REPORTS: ReportSummary[] = [
  {
    id: 15,
    reportType: 'LOST',
    status: 'ACTIVE',
    custodyStatus: 'PROTECTED',
    incidentAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    duplicateOfId: null,
    isOwner: true,
    hasImage: false,
    imageMasked: false,
    imageUrl: null,
    category: { id: 1, name: 'Water Bottles', slug: 'water-bottles' },
    location: { id: 1, name: 'Main Library Atrium', zoneCode: 'LIB-01', deskHours: '08:00–21:00' },
    item: {
      id: 15,
      title: 'Matte Black Hydro Flask',
      publicDescription: '32oz insulated bottle lost near north reading desks.',
      brand: 'Hydro Flask',
      colour: 'Black',
    },
  },
];

describe('Page UI workflows', () => {
  beforeEach(() => {
    mockApiFetch.mockReset();
    mockSetToken.mockReset();
    mockGooglePopup.mockReset();
  });

  it('renders LandingPage metrics and triggers primary navigation actions', () => {
    const onNavigate = vi.fn();
    render(
      <LandingPage
        currentUser={null}
        categories={CATEGORIES}
        locations={LOCATIONS}
        onNavigate={onNavigate}
      />,
    );

    expect(screen.getByText(/Reunite campus belongings/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Browse Active Registry/i }));
    expect(onNavigate).toHaveBeenCalledWith('browse');

    fireEvent.click(screen.getByRole('button', { name: /Report a Lost Item/i }));
    expect(onNavigate).toHaveBeenCalledWith('login');

    fireEvent.click(screen.getByRole('button', { name: /Public Registry/i }));
    expect(onNavigate).toHaveBeenCalledWith('browse');

    fireEvent.click(screen.getByRole('button', { name: /Staff & User Sign In/i }));
    expect(onNavigate).toHaveBeenCalledWith('login');
  });

  it('handles login, registration, Google Sign-In success/errors, and mode switching on AuthPage', async () => {
    mockApiFetch
      .mockResolvedValueOnce({ hasAdmin: false })
      .mockResolvedValueOnce({ token: 'sf1.abc.def', user: USER })
      .mockResolvedValueOnce({ user: USER });

    const onAuthSuccess = vi.fn();
    const onNavigate = vi.fn();
    const { rerender } = render(
      <AuthPage mode="login" onAuthSuccess={onAuthSuccess} onNavigate={onNavigate} />,
    );

    expect(await screen.findByText(/First-run workspace setup/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'sam@campus.edu' },
    });
    fireEvent.change(screen.getByLabelText(/Password/i), {
      target: { value: 'CampusPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));

    await waitFor(() => expect(onAuthSuccess).toHaveBeenCalledWith(USER));
    expect(mockSetToken).toHaveBeenCalledWith('sf1.abc.def');

    mockGooglePopup.mockRejectedValueOnce({ code: 'auth/popup-closed-by-user' });
    fireEvent.click(screen.getByRole('button', { name: /Continue with Google/i }));
    expect(
      await screen.findByText(/Google Sign-In popup was closed before completing/i),
    ).toBeInTheDocument();

    mockGooglePopup.mockRejectedValueOnce({ code: 'auth/popup-blocked' });
    fireEvent.click(screen.getByRole('button', { name: /Continue with Google/i }));
    expect(await screen.findByText(/Sign-in popup was blocked/i)).toBeInTheDocument();

    mockGooglePopup.mockResolvedValueOnce({});
    fireEvent.click(screen.getByRole('button', { name: /Continue with Google/i }));
    await waitFor(() => expect(onAuthSuccess).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole('button', { name: /Register here/i }));
    expect(onNavigate).toHaveBeenCalledWith('register');

    // Register mode
    mockApiFetch.mockResolvedValueOnce({ token: 'sf1.reg.tok', user: USER });
    rerender(<AuthPage mode="register" onAuthSuccess={onAuthSuccess} onNavigate={onNavigate} />);

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Sam Patel' } });
    fireEvent.change(screen.getByLabelText(/Department/i), { target: { value: 'Physics' } });
    fireEvent.change(screen.getByLabelText(/Phone/i), { target: { value: '555-0199' } });
    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'sam2@campus.edu' } });
    fireEvent.change(screen.getByLabelText(/Password/i), { target: { value: 'StrongPass99!' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }));

    await waitFor(() => expect(mockSetToken).toHaveBeenCalledWith('sf1.reg.tok'));
    fireEvent.click(screen.getByRole('button', { name: /Sign in/i }));
    expect(onNavigate).toHaveBeenCalledWith('login');
  });

  it('loads reports, applies filters/sorting/reset, and exercises modal actions on BrowsePage', async () => {
    const foundReport: ReportSummary = {
      ...REPORTS[0],
      id: 16,
      reportType: 'FOUND',
      isOwner: false,
      imageMasked: true,
      item: { ...REPORTS[0].item, id: 16, title: 'Found Silver Watch' },
    };

    mockApiFetch
      .mockResolvedValueOnce({ reports: [REPORTS[0], foundReport] })
      .mockResolvedValueOnce({
        report: {
          ...REPORTS[0],
          images: [{ id: 1, url: '/api/v1/reports/15/images/1/content?exp=1&sig=x', exifStripped: true }],
          item: { ...REPORTS[0].item, privateAttributes: [{ label: 'Dent', value: 'Bottom rim' }] },
        },
      })
      .mockResolvedValueOnce({ count: 3 })
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValue({ reports: [] });

    const onRefreshMatches = vi.fn();
    render(
      <BrowsePage
        currentUser={USER}
        categories={CATEGORIES}
        locations={LOCATIONS}
        onRefreshMatches={onRefreshMatches}
      />,
    );

    const card = await screen.findByText('Matte Black Hydro Flask');
    expect(screen.getByText('Found Photo Protected')).toBeInTheDocument();

    fireEvent.click(card);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(await screen.findByText(/EXIF GPS metadata stripped/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Run AI Candidate Matching/i }));
    expect(await screen.findByText(/3 candidate match\(es\) ranked/i)).toBeInTheDocument();
    expect(onRefreshMatches).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Withdraw Report/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Filter interactions + empty state reset
    fireEvent.change(screen.getByPlaceholderText(/Search item name/i), { target: { value: 'zzz' } });
    fireEvent.change(screen.getByLabelText('Filter by location zone'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'CLOSED' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lost Items' }));
    fireEvent.click(screen.getByRole('button', { name: 'Water Bottles' }));
    fireEvent.click(screen.getByRole('button', { name: 'All Categories' }));
    fireEvent.change(screen.getByLabelText('Sort reports'), { target: { value: 'title' } });
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2026-12-10' } });

    expect(await screen.findByText(/No matching reports found/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reset Filters' }));
    await waitFor(() => expect(screen.getByPlaceholderText(/Search item name/i)).toHaveValue(''));
  });

  it('validates ReportFormPage inputs, photo upload checks, and partial failure recovery', async () => {
    const onSubmitted = vi.fn();
    const { rerender } = render(
      <ReportFormPage
        reportType="LOST"
        categories={CATEGORIES}
        locations={LOCATIONS}
        onSubmitted={onSubmitted}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '+ Sticker artwork' }));
    fireEvent.click(screen.getByRole('button', { name: /Add Cue/i }));
    expect(screen.getAllByPlaceholderText(/Private detail known only/i)).toHaveLength(3);
    fireEvent.click(screen.getAllByLabelText('Remove attribute')[2]);
    expect(screen.getAllByPlaceholderText(/Private detail known only/i)).toHaveLength(2);

    // Photo validation: bad mime + oversized + valid FileReader load + remove
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const badFile = new File(['abc'], 'doc.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(await screen.findByText(/Only JPEG, PNG, or WebP/i)).toBeInTheDocument();

    const bigFile = new File(['x'], 'huge.jpg', { type: 'image/jpeg' });
    Object.defineProperty(bigFile, 'size', { value: 6 * 1024 * 1024 });
    fireEvent.change(fileInput, { target: { files: [bigFile] } });
    expect(await screen.findByText(/5 MB or smaller/i)).toBeInTheDocument();

    const origReader = globalThis.FileReader;
    class MockFileReader {
      result: string | null = 'data:image/jpeg;base64,ZmFrZQ==';
      onload: null | (() => void) = null;
      readAsDataURL() {
        this.onload?.();
      }
    }
    vi.stubGlobal('FileReader', MockFileReader as unknown as typeof FileReader);

    const validFile = new File(['img'], 'bottle.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [validFile] } });
    expect(await screen.findByText('bottle.jpg')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.queryByText('bottle.jpg')).not.toBeInTheDocument();
    fireEvent.change(fileInput, { target: { files: [validFile] } });
    expect(await screen.findByText('bottle.jpg')).toBeInTheDocument();

    // Trigger validation failure (< 3 char title)
    fireEvent.change(screen.getByLabelText(/Item Title/i), { target: { value: 'Hi' } });
    fireEvent.change(screen.getByLabelText(/Brand/i), { target: { value: 'Hydro Flask' } });
    fireEvent.change(screen.getByLabelText(/Primary Colour/i), { target: { value: 'Black' } });
    fireEvent.change(screen.getByLabelText(/Public Description/i), {
      target: { value: 'Detailed description over ten chars' },
    });
    const detailInputs = screen.getAllByPlaceholderText(/Private detail known only/i);
    fireEvent.change(detailInputs[0], { target: { value: 'Green sea turtle sticker' } });
    fireEvent.change(detailInputs[1], { target: { value: 'Small dent near bottom rim' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit Lost Report/i }));
    expect(await screen.findByText(/at least 3 characters/i)).toBeInTheDocument();

    // Partial failure: report succeeds, image upload fails -> Continue without Photo
    mockApiFetch
      .mockResolvedValueOnce({ report: { id: 99 }, candidateMatchesCount: 2 })
      .mockRejectedValueOnce(new Error('Image storage timeout'));
    fireEvent.change(screen.getByLabelText(/Item Title/i), {
      target: { value: 'Matte Black Hydro Flask' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit Lost Report/i }));

    expect(await screen.findByText(/Image storage timeout/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Continue without Photo/i }));

    expect(await screen.findByText(/Lost Item Report Recorded/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /View Candidate Matches/i }));
    expect(onSubmitted).toHaveBeenCalledWith('matches');

    vi.stubGlobal('FileReader', origReader);

    // Found mode + Custody / Contact selects + Cancel
    rerender(
      <ReportFormPage
        key="found-test"
        reportType="FOUND"
        categories={CATEGORIES}
        locations={LOCATIONS}
        onSubmitted={onSubmitted}
      />,
    );
    fireEvent.change(screen.getByLabelText(/Physical Custody Status/i), {
      target: { value: 'SECURITY' },
    });
    fireEvent.change(screen.getByLabelText(/Contact Preference/i), {
      target: { value: 'EMAIL' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onSubmitted).toHaveBeenCalledWith('dashboard');
  });

  it('renders NotificationsPage alerts, handles navigation, empty state, and error handling', async () => {
    const notifications: NotificationItem[] = [
      {
        id: 1,
        userId: 7,
        type: 'POTENTIAL_MATCH',
        title: 'Potential match found',
        message: 'A bottle matched 84%.',
        relatedEntityType: 'MATCH',
        relatedEntityId: 5,
        eventKey: 'match:5:u7',
        readAt: null,
        createdAt: new Date().toISOString(),
      },
      {
        id: 2,
        userId: 7,
        type: 'CLAIM_UPDATE',
        title: 'Claim ready',
        message: 'Review claim #8.',
        relatedEntityType: 'CLAIM',
        relatedEntityId: 8,
        eventKey: 'claim:8:u7',
        readAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      },
    ];
    mockApiFetch.mockResolvedValue({ ok: true });
    const onRefresh = vi.fn();
    const onNavigate = vi.fn();
    const onOpenClaim = vi.fn();

    const { rerender } = render(
      <NotificationsPage
        notifications={notifications}
        onRefresh={onRefresh}
        onNavigate={onNavigate}
        onOpenClaim={onOpenClaim}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /View Matches/i }));
    expect(onNavigate).toHaveBeenCalledWith('matches');

    fireEvent.click(screen.getByRole('button', { name: /Open Claim/i }));
    expect(onOpenClaim).toHaveBeenCalledWith(8);

    fireEvent.click(screen.getByRole('button', { name: /Mark read/i }));
    await waitFor(() => expect(mockApiFetch).toHaveBeenCalledWith('/notifications/1/read', { method: 'PATCH' }));

    fireEvent.click(screen.getByRole('button', { name: /Mark All Read/i }));
    await waitFor(() => expect(mockApiFetch).toHaveBeenCalledWith('/notifications/read-all', { method: 'POST' }));

    mockApiFetch.mockRejectedValueOnce(new Error('Network down'));
    fireEvent.click(screen.getByRole('button', { name: /Mark read/i }));
    expect(await screen.findByText('Network down')).toBeInTheDocument();

    rerender(
      <NotificationsPage
        notifications={[]}
        onRefresh={onRefresh}
        onNavigate={onNavigate}
        onOpenClaim={onOpenClaim}
      />,
    );
    expect(screen.getByText(/No notifications yet/i)).toBeInTheDocument();
  });

  it('validates and updates user profile settings and error states on ProfilePage', async () => {
    const onUserUpdated = vi.fn();
    render(<ProfilePage currentUser={USER} onUserUpdated={onUserUpdated} />);

    fireEvent.change(screen.getByLabelText(/Display Name/i), { target: { value: 'A' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));
    expect(await screen.findByText(/at least 2 characters/i)).toBeInTheDocument();

    mockApiFetch.mockResolvedValueOnce({ ...USER, name: 'Sam P.' });
    fireEvent.change(screen.getByLabelText(/Display Name/i), { target: { value: 'Sam P.' } });
    fireEvent.change(screen.getByLabelText(/Department/i), { target: { value: 'CS' } });
    fireEvent.change(screen.getByLabelText(/Phone Number/i), { target: { value: '555-0202' } });
    fireEvent.change(screen.getByLabelText(/Set \/ Update Password/i), {
      target: { value: 'NewStrongPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

    expect(await screen.findByText(/Profile settings updated/i)).toBeInTheDocument();
    expect(onUserUpdated).toHaveBeenCalled();
  });
});
