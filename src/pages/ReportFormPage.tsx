import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { Lock, Plus, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { Category, LocationZone, PrivateAttribute } from '../types/smartfind.ts';
import type { AppRoute } from '../components/TopBar.tsx';

interface ReportFormPageProps {
  reportType: 'LOST' | 'FOUND';
  categories: Category[];
  locations: LocationZone[];
  onSubmitted: (nextRoute: AppRoute) => void;
}

export function ReportFormPage({
  reportType,
  categories,
  locations,
  onSubmitted,
}: ReportFormPageProps) {
  const [categoryId, setCategoryId] = useState<number>(categories[0]?.id ?? 1);
  const [locationId, setLocationId] = useState<number>(locations[0]?.id ?? 1);
  const [title, setTitle] = useState('');
  const [publicDescription, setPublicDescription] = useState('');
  const [brand, setBrand] = useState('');
  const [colour, setColour] = useState('');
  const [incidentAt, setIncidentAt] = useState(() => {
    const d = new Date(Date.now() - 3600 * 1000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [custodyStatus, setCustodyStatus] = useState<'WITH_FINDER' | 'RECEPTION' | 'SECURITY'>('RECEPTION');
  const [contactPreference, setContactPreference] = useState<'IN_APP' | 'EMAIL' | 'PHONE'>('IN_APP');

  useEffect(() => {
    if (categories.length > 0 && !categories.some((c) => c.id === Number(categoryId))) {
      setCategoryId(categories[0].id);
    }
  }, [categories, categoryId]);

  useEffect(() => {
    if (locations.length > 0 && !locations.some((l) => l.id === Number(locationId))) {
      setLocationId(locations[0].id);
    }
  }, [locations, locationId]);

  const selectedCategory = categories.find((c) => c.id === Number(categoryId)) ?? categories[0];
  const selectedLocation = locations.find((l) => l.id === Number(locationId)) ?? locations[0];

  const [privateAttributes, setPrivateAttributes] = useState<PrivateAttribute[]>([
    { label: 'Distinguishing mark or contents', value: '' },
    { label: 'Unique identifier or wear', value: '' },
  ]);

  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMeta, setImageMeta] = useState<{ name: string; sizeBytes: number; mime: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingCreated, setPendingCreated] = useState<{ reportId: number; matchesCount: number } | null>(null);
  const [successInfo, setSuccessInfo] = useState<{ reportId: number; matchesCount: number } | null>(null);

  const handleImageSelect = (e: ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('Image must be 5 MB or smaller.');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Only JPEG, PNG, or WebP photos are allowed.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImageBase64(reader.result);
        setImageMeta({ name: file.name, sizeBytes: file.size, mime: file.type });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAttrChange = (idx: number, field: 'label' | 'value', val: string) => {
    setPrivateAttributes((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, [field]: val } : item)),
    );
  };

  const applyHintToAttribute = (hint: string) => {
    setPrivateAttributes((prev) => {
      const emptyIdx = prev.findIndex(
        (a) =>
          !a.value.trim() &&
          (a.label === 'Distinguishing mark or contents' ||
            a.label === 'Unique identifier or wear' ||
            !a.label.trim()),
      );
      if (emptyIdx >= 0) {
        return prev.map((a, i) => (i === emptyIdx ? { ...a, label: hint } : a));
      }
      if (prev.length < 5) {
        return [...prev, { label: hint, value: '' }];
      }
      return prev;
    });
  };

  const addAttribute = () => {
    if (privateAttributes.length >= 5) return;
    setPrivateAttributes((prev) => [...prev, { label: '', value: '' }]);
  };

  const removeAttribute = (idx: number) => {
    if (privateAttributes.length <= 2) return;
    setPrivateAttributes((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      let createdInfo = pendingCreated;
      if (!createdInfo) {
        const trimmedTitle = title.trim();
        if (trimmedTitle.length < 3) {
          throw new Error('Item title must be at least 3 characters.');
        }
        const trimmedDesc = publicDescription.trim();
        if (trimmedDesc.length < 10) {
          throw new Error('Public description must be at least 10 characters.');
        }
        const parsedIncident = new Date(incidentAt);
        if (Number.isNaN(parsedIncident.getTime())) {
          throw new Error('Please enter a valid incident date and time.');
        }

        const cleanedAttrs = privateAttributes
          .map((a) => ({ label: a.label.trim(), value: a.value.trim() }))
          .filter((a) => a.label.length >= 2 && a.value.length >= 1);
        if (cleanedAttrs.length < 2) {
          throw new Error('Please provide at least 2 private distinguishing details.');
        }

        const endpoint = reportType === 'LOST' ? '/reports/lost' : '/reports/found';
        const created = await apiFetch<{
          report: { id: number };
          candidateMatchesCount: number;
        }>(endpoint, {
          method: 'POST',
          body: JSON.stringify({
            categoryId: Number(categoryId),
            locationId: Number(locationId),
            title: trimmedTitle,
            publicDescription: trimmedDesc,
            brand: brand.trim() || undefined,
            colour: colour.trim() || undefined,
            incidentAt: parsedIncident.toISOString(),
            custodyStatus: reportType === 'FOUND' ? custodyStatus : 'NOT_APPLICABLE',
            contactPreference,
            privateAttributes: cleanedAttrs,
          }),
        });

        createdInfo = {
          reportId: created.report.id,
          matchesCount: created.candidateMatchesCount,
        };
        setPendingCreated(createdInfo);
      }

      if (imageBase64) {
        await apiFetch(`/reports/${createdInfo.reportId}/images`, {
          method: 'POST',
          body: JSON.stringify({ dataBase64: imageBase64 }),
        });
      }

      setPendingCreated(null);
      setSuccessInfo(createdInfo);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit report.');
    } finally {
      setSubmitting(false);
    }
  };

  if (successInfo) {
    return (
      <div className="max-w-2xl mx-auto bg-[#131317] border border-zinc-800 rounded-xl overflow-hidden shadow-xl shadow-black/60">
        <div className="bg-[#0f0f12] px-8 py-6 text-white border-b border-zinc-800">
          <div className="text-xs font-mono text-teal-400 font-semibold">INTAKE WORKFLOW COMPLETE</div>
          <h2 className="mt-1 font-display text-2xl font-bold">
            {reportType === 'LOST' ? 'Lost Item Report Recorded' : 'Found Item Report Recorded'}
          </h2>
        </div>
        <div className="p-8 text-center">
          <p className="text-sm text-zinc-300">
            Report <span className="font-mono font-semibold text-white">#{successInfo.reportId}</span> is now Active. Our missing-data-aware matcher found{' '}
            <span className="font-mono font-semibold text-teal-400 tabular-nums">
              {successInfo.matchesCount}
            </span>{' '}
            initial candidate match(es).
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => onSubmitted('matches')}
              className="px-5 py-2.5 bg-teal-700 hover:bg-teal-600 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
            >
              View Candidate Matches
            </button>
            <button
              type="button"
              onClick={() => onSubmitted('dashboard')}
              className="px-5 py-2.5 bg-[#18181b] border border-zinc-700 hover:border-teal-500/60 hover:bg-[#222228] text-zinc-100 text-sm font-semibold rounded-lg cursor-pointer transition-colors"
            >
              Back to Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="bg-[#0f0f12] border border-zinc-800 text-white rounded-xl p-6">
        <div className="text-xs font-mono text-teal-400 font-semibold">
          {reportType === 'LOST' ? 'STEP 01 · LOST REPORT INTAKE' : 'STEP 01 · FOUND ITEM CUSTODY INTAKE'}
        </div>
        <h1 className="mt-1 font-display text-2xl font-bold">
          {reportType === 'LOST' ? 'Report a Lost Item' : 'Report a Found Item'}
        </h1>
        <p className="mt-1.5 text-sm text-zinc-300">
          {reportType === 'LOST'
            ? 'Public fields power missing-aware candidate matching. Private cues verify ownership without ever appearing publicly.'
            : 'Found item photos and private attributes are restricted to Staff so claimants must prove ownership.'}
        </p>
      </div>

      {error && (
        <div className="p-4 bg-red-950/60 border border-red-800/70 rounded-lg text-sm text-red-200 space-y-2" role="alert">
          <div>{error}</div>
          {pendingCreated && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <span className="text-xs text-red-300">
                Report #{pendingCreated.reportId} was saved, but the photo upload did not complete.
              </span>
              <button
                type="button"
                onClick={() => setSuccessInfo(pendingCreated)}
                className="px-3 py-1 bg-zinc-900 border border-zinc-700 hover:border-teal-500 text-xs font-semibold text-white rounded cursor-pointer"
              >
                Continue without Photo
              </button>
            </div>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-[#131317] border border-zinc-800 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="rep-cat" className="block text-xs font-medium text-zinc-300 mb-1">
              Item Category
            </label>
            <select
              id="rep-cat"
              value={categoryId}
              onChange={(e) => setCategoryId(Number(e.target.value))}
              className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {selectedCategory && (
              <div className="mt-1 text-xs text-zinc-400">
                Match threshold: <span className="font-mono text-teal-400">{selectedCategory.threshold}%</span>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="rep-loc" className="block text-xs font-medium text-zinc-300 mb-1">
              {reportType === 'LOST' ? 'Last Known Location Zone' : 'Found Location Zone'}
            </label>
            <select
              id="rep-loc"
              value={locationId}
              onChange={(e) => setLocationId(Number(e.target.value))}
              className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.zoneCode} — {l.name}
                </option>
              ))}
            </select>
            {selectedLocation && (
              <div className="mt-1 text-xs text-zinc-400">
                Desk hours: {selectedLocation.deskHours || '24/7 Campus Drop'}
              </div>
            )}
          </div>
        </div>

        <div>
          <label htmlFor="rep-title" className="block text-xs font-medium text-zinc-300 mb-1">
            Item Title (Public)
          </label>
          <input
            id="rep-title"
            type="text"
            required
            minLength={3}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Matte black nylon commuter backpack"
            className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="rep-brand" className="block text-xs font-medium text-zinc-300 mb-1">
              Brand / Model (optional)
            </label>
            <input
              id="rep-brand"
              type="text"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              placeholder="e.g., Timbuk2, Anker"
              className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
          <div>
            <label htmlFor="rep-colour" className="block text-xs font-medium text-zinc-300 mb-1">
              Primary Colour
            </label>
            <input
              id="rep-colour"
              type="text"
              value={colour}
              onChange={(e) => setColour(e.target.value)}
              placeholder="e.g., Black, Navy Blue"
              className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
          <div>
            <label htmlFor="rep-time" className="block text-xs font-medium text-zinc-300 mb-1">
              {reportType === 'LOST' ? 'Approximate Time Lost' : 'Date & Time Found'}
            </label>
            <input
              id="rep-time"
              type="datetime-local"
              required
              value={incidentAt}
              onChange={(e) => setIncidentAt(e.target.value)}
              className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
        </div>

        <div>
          <label htmlFor="rep-desc" className="block text-xs font-medium text-zinc-300 mb-1">
            Public Description (omit private verification secrets)
          </label>
          <textarea
            id="rep-desc"
            required
            minLength={10}
            rows={3}
            value={publicDescription}
            onChange={(e) => setPublicDescription(e.target.value)}
            placeholder="Describe visible exterior appearance, size, and general context where it was lost or found..."
            className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {reportType === 'FOUND' && (
            <div>
              <label htmlFor="rep-custody" className="block text-xs font-medium text-zinc-300 mb-1">
                Physical Custody Status
              </label>
              <select
                id="rep-custody"
                value={custodyStatus}
                onChange={(e) =>
                  setCustodyStatus(e.target.value as 'WITH_FINDER' | 'RECEPTION' | 'SECURITY')
                }
                className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                <option value="RECEPTION">Turned in to Zone Reception Desk</option>
                <option value="SECURITY">Turned in to Campus Security Office</option>
                <option value="WITH_FINDER">Held Temporarily by Finder</option>
              </select>
            </div>
          )}

          <div>
            <label htmlFor="rep-contact" className="block text-xs font-medium text-zinc-300 mb-1">
              Contact Preference (Private)
            </label>
            <select
              id="rep-contact"
              value={contactPreference}
              onChange={(e) =>
                setContactPreference(e.target.value as 'IN_APP' | 'EMAIL' | 'PHONE')
              }
              className="w-full px-3.5 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              <option value="IN_APP">In-App Notifications</option>
              <option value="EMAIL">Institutional Email</option>
              <option value="PHONE">Phone / SMS</option>
            </select>
          </div>
        </div>

        {/* Private Distinguishing Attributes */}
        <div className="pt-5 border-t border-zinc-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-teal-400" aria-hidden="true" />
                <span>Private Distinguishing Details (Required: 2–5 Cues)</span>
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Never enter passwords, PINs, full payment card numbers, or government ID numbers.
              </p>
            </div>
            <button
              type="button"
              onClick={addAttribute}
              disabled={privateAttributes.length >= 5}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-400 hover:text-teal-300 hover:underline cursor-pointer disabled:opacity-40 whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Cue</span>
            </button>
          </div>

          {selectedCategory?.promptHints?.length > 0 && (
            <div className="text-xs text-zinc-300 bg-[#0c0c0f] border border-zinc-800 rounded-lg p-3 space-y-2">
              <div>
                Click a suggested cue for <span className="font-semibold text-white">{selectedCategory.name}</span> to populate an empty cue label:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {selectedCategory.promptHints.map((hint) => (
                  <button
                    key={hint}
                    type="button"
                    onClick={() => applyHintToAttribute(hint)}
                    className="px-2.5 py-1 bg-[#18181b] border border-zinc-700 hover:border-teal-500/60 hover:text-white rounded text-xs font-medium text-zinc-200 cursor-pointer transition-colors"
                  >
                    + {hint}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            {privateAttributes.map((attr, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  required
                  value={attr.label}
                  onChange={(e) => handleAttrChange(idx, 'label', e.target.value)}
                  placeholder="Cue label (e.g., Front pocket item)"
                  className="sm:col-span-5 px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
                <input
                  type="text"
                  required
                  value={attr.value}
                  onChange={(e) => handleAttrChange(idx, 'value', e.target.value)}
                  placeholder="Private detail known only to owner/staff"
                  className="sm:col-span-6 px-3 py-2 bg-[#0a0a0d] border border-zinc-700 rounded-lg text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
                <button
                  type="button"
                  onClick={() => removeAttribute(idx)}
                  disabled={privateAttributes.length <= 2}
                  aria-label="Remove attribute"
                  className="sm:col-span-1 p-2 text-zinc-500 hover:text-red-400 disabled:opacity-30 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Secure Photo Upload */}
        <div className="pt-5 border-t border-zinc-800">
          <label className="block text-sm font-semibold text-white mb-1">
            Item Photograph ({reportType === 'LOST' ? 'Optional — Text-Only Supported' : 'Recommended — Staff-Only Access'})
          </label>
          <p className="text-xs text-zinc-400 mb-3 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-teal-400 shrink-0" aria-hidden="true" />
            <span>JPEG, PNG, or WebP up to 5 MB. EXIF/GPS metadata is stripped server-side before private storage.</span>
          </p>

          <label className="inline-flex items-center gap-2 px-4 py-2 bg-[#18181b] hover:border-teal-500/60 hover:bg-[#222228] border border-zinc-700 rounded-lg text-xs font-medium text-zinc-100 cursor-pointer transition-colors">
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{imageMeta ? `Selected: ${imageMeta.name}` : 'Choose Photo'}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleImageSelect}
              className="hidden"
            />
          </label>

          {imageBase64 && imageMeta && (
            <div className="mt-3 p-3 bg-[#0c0c0f] border border-zinc-800 rounded-lg flex items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <img
                  src={imageBase64}
                  alt="Upload preview"
                  className="w-20 h-16 object-cover rounded-lg border border-zinc-700"
                />
                <div className="text-xs space-y-0.5">
                  <div className="font-medium text-white">{imageMeta.name}</div>
                  <div className="font-mono text-zinc-400 tabular-nums">
                    {imageMeta.mime} · {(imageMeta.sizeBytes / 1024).toFixed(1)} KB · Ready for EXIF scrub
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setImageBase64(null);
                  setImageMeta(null);
                }}
                className="text-xs text-red-400 hover:text-red-300 hover:underline cursor-pointer shrink-0"
              >
                Remove
              </button>
            </div>
          )}
        </div>

        <div className="pt-4 border-t border-zinc-800 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => onSubmitted('dashboard')}
            className="px-4 py-2.5 text-sm font-medium text-zinc-400 hover:text-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-6 py-2.5 bg-teal-700 hover:bg-teal-600 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            {submitting
              ? 'Submitting & Running Matcher...'
              : reportType === 'LOST'
                ? 'Submit Lost Report'
                : 'Submit Found Report'}
          </button>
        </div>
      </form>
    </div>
  );
}
