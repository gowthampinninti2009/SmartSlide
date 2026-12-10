import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '../lib/api.ts';
import type { UserProfile } from '../types/smartfind.ts';

interface ProfilePageProps {
  currentUser: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
}

export function ProfilePage({ currentUser, onUserUpdated }: ProfilePageProps) {
  const [name, setName] = useState(currentUser.name);
  const [department, setDepartment] = useState(currentUser.department ?? '');
  const [phone, setPhone] = useState(currentUser.phone ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(currentUser.name);
    setDepartment(currentUser.department ?? '');
    setPhone(currentUser.phone ?? '');
  }, [currentUser.id, currentUser.name, currentUser.department, currentUser.phone]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const trimmedName = name.trim();
      if (trimmedName.length < 2) {
        throw new Error('Display name must be at least 2 characters.');
      }
      const updated = await apiFetch<UserProfile>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({
          name: trimmedName,
          department: department.trim() || null,
          phone: phone.trim() || null,
          ...(newPassword ? { newPassword } : {}),
        }),
      });
      onUserUpdated({ ...currentUser, ...updated });
      setNewPassword('');
      setMessage('Profile settings updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">
          Profile & <span className="text-teal-400">Security</span>
        </h1>
        <p className="mt-1 text-sm text-zinc-300">
          Manage your institutional contact profile and authentication credentials.
        </p>
      </div>

      {error && (
        <div className="p-4 bg-red-950/60 border border-red-800/70 rounded-lg text-sm text-red-200">
          {error}
        </div>
      )}
      {message && (
        <div className="p-4 bg-teal-950/50 border border-teal-800/70 rounded-lg text-sm text-teal-200">
          {message}
        </div>
      )}

      <form onSubmit={handleSave} className="bg-[#131317] border border-zinc-800 rounded-xl p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm pb-4 border-b border-zinc-800">
          <div>
            <div className="text-xs text-zinc-400">Email</div>
            <div className="font-medium text-white">{currentUser.email}</div>
          </div>
          <div>
            <div className="text-xs text-zinc-400">Assigned Role</div>
            <div className="font-mono font-semibold text-teal-400">{currentUser.role}</div>
          </div>
        </div>

        <div>
          <label htmlFor="prof-name" className="block text-xs font-medium text-zinc-300 mb-1">
            Display Name
          </label>
          <input
            id="prof-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="prof-dept" className="block text-xs font-medium text-zinc-300 mb-1">
              Department / Affiliation
            </label>
            <input
              id="prof-dept"
              type="text"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
          <div>
            <label htmlFor="prof-phone" className="block text-xs font-medium text-zinc-300 mb-1">
              Phone Number (Private)
            </label>
            <input
              id="prof-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
        </div>

        <div>
          <label htmlFor="prof-pass" className="block text-xs font-medium text-zinc-300 mb-1">
            Set / Update Password (optional, 8+ chars)
          </label>
          <input
            id="prof-pass"
            type="password"
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Leave blank to keep existing credentials"
            className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 bg-teal-700 hover:bg-teal-600 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save Changes'}
        </button>
      </form>
    </div>
  );
}
