import { useEffect, useState, type FormEvent } from 'react';
import { Building2, LogOut, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  collection,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  arrayUnion,
  arrayRemove,
} from 'firebase/firestore';
import { getFirebaseBundle } from '../../repositories/firebaseClient';
import { useApp } from '../../state/AppContext';

interface ManagedTenant {
  id: string;
  companyCode: string;
  companyName: string;
  appDisplayName: string;
  primaryColor: string;
  adminEmails: string[];
  status: string;
}

const LOCAL_TENANTS_KEY = 'fieldtrack.superadmin.tenants';

export function SuperAdminPage() {
  const { signOut } = useApp();
  const navigate = useNavigate();

  const [tenants, setTenants] = useState<ManagedTenant[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [companyName, setCompanyName] = useState('');
  const [companyCode, setCompanyCode] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#2563eb');
  const [adminEmailsInput, setAdminEmailsInput] = useState('');
  const [newAdminByTenant, setNewAdminByTenant] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadTenants = async () => {
    const fb = getFirebaseBundle();
    if (fb) {
      const snap = await getDocs(collection(fb.db, 'tenants'));
      setTenants(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            companyCode: String(data.companyCode ?? d.id),
            companyName: String(data.branding?.companyName ?? d.id),
            appDisplayName: String(data.branding?.appDisplayName ?? data.branding?.companyName ?? d.id),
            primaryColor: String(data.branding?.primaryColor ?? '#2563eb'),
            adminEmails: Array.isArray(data.adminEmails) ? data.adminEmails : [],
            status: String(data.status ?? 'active'),
          };
        })
      );
      return;
    }

    try {
      const raw = window.localStorage.getItem(LOCAL_TENANTS_KEY);
      setTenants(raw ? (JSON.parse(raw) as ManagedTenant[]) : []);
    } catch {
      setTenants([]);
    }
  };

  useEffect(() => {
    void loadTenants();
  }, []);

  const persistLocal = (next: ManagedTenant[]) => {
    window.localStorage.setItem(LOCAL_TENANTS_KEY, JSON.stringify(next));
    setTenants(next);
  };

  const handleCreateTenant = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const emails = adminEmailsInput
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      const code =
        companyCode.trim().toUpperCase() ||
        `${companyName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4)}-${Math.floor(10 + Math.random() * 89)}`;
      const id = `tenant-${code.toLowerCase().replace(/[^a-z0-9-]/g, '')}`;

      const fb = getFirebaseBundle();
      if (fb) {
        await setDoc(doc(fb.db, 'tenants', id), {
          id,
          companyCode: code,
          adminEmails: emails,
          branding: {
            companyName: companyName.trim(),
            appDisplayName: companyName.trim(),
            logoUrl: null,
            primaryColor,
            secondaryColor: '#0f172a',
          },
          settings: {
            timezone: 'Asia/Kolkata',
            lateCutoffMinutes: 570,
            maxGpsAccuracyMeters: 150,
            requirePhoneOtpVerification: false,
            requirePhotoWatermark: true,
            autoFlagIncompleteAfterHours: 16,
            retentionDays: 365,
          },
          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await loadTenants();
      } else {
        const entry: ManagedTenant = {
          id,
          companyCode: code,
          companyName: companyName.trim(),
          appDisplayName: companyName.trim(),
          primaryColor,
          adminEmails: emails,
          status: 'active',
        };
        persistLocal([entry, ...tenants]);
      }

      setCompanyName('');
      setCompanyCode('');
      setAdminEmailsInput('');
      setModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create company.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddAdmin = async (tenantId: string) => {
    const email = (newAdminByTenant[tenantId] ?? '').trim().toLowerCase();
    if (!email) return;
    const fb = getFirebaseBundle();
    if (fb) {
      await updateDoc(doc(fb.db, 'tenants', tenantId), {
        adminEmails: arrayUnion(email),
        updatedAt: serverTimestamp(),
      });
      await loadTenants();
    } else {
      persistLocal(
        tenants.map((t) =>
          t.id === tenantId && !t.adminEmails.includes(email)
            ? { ...t, adminEmails: [...t.adminEmails, email] }
            : t
        )
      );
    }
    setNewAdminByTenant((prev) => ({ ...prev, [tenantId]: '' }));
  };

  const handleRemoveAdmin = async (tenantId: string, email: string) => {
    const fb = getFirebaseBundle();
    if (fb) {
      await updateDoc(doc(fb.db, 'tenants', tenantId), {
        adminEmails: arrayRemove(email),
        updatedAt: serverTimestamp(),
      });
      await loadTenants();
    } else {
      persistLocal(
        tenants.map((t) =>
          t.id === tenantId
            ? { ...t, adminEmails: t.adminEmails.filter((e) => e !== email) }
            : t
        )
      );
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white px-4">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-900 text-white">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold text-slate-900">SuperAdmin</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Company
            </button>
            <button
              type="button"
              onClick={async () => {
                await signOut();
                navigate('/admin/login');
              }}
              aria-label="Sign out"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-slate-600 hover:bg-slate-100"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-4 px-4 py-6">
        {tenants.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
            <Building2 className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-medium text-slate-600">No companies yet</p>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              Add First Company
            </button>
          </div>
        ) : (
          tenants.map((t) => (
            <div key={t.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span
                    className="flex h-10 w-10 items-center justify-center rounded-xl text-sm font-semibold text-white"
                    style={{ backgroundColor: t.primaryColor }}
                  >
                    {t.companyName.slice(0, 1).toUpperCase()}
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">{t.companyName}</h2>
                    <p className="text-xs text-slate-500 tabular-nums">{t.companyCode}</p>
                  </div>
                </div>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-600/20">
                  {t.status}
                </span>
              </div>

              <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                <div className="flex flex-wrap gap-1.5">
                  {t.adminEmails.map((email) => (
                    <span
                      key={email}
                      className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700"
                    >
                      {email}
                      <button
                        type="button"
                        onClick={() => void handleRemoveAdmin(t.id, email)}
                        aria-label={`Remove ${email}`}
                        className="text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="email"
                    value={newAdminByTenant[t.id] ?? ''}
                    onChange={(e) =>
                      setNewAdminByTenant((prev) => ({ ...prev, [t.id]: e.target.value }))
                    }
                    placeholder="Add admin email..."
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleAddAdmin(t.id)}
                    className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </main>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-base font-semibold text-slate-900">New Company</h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {error && (
              <div className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </div>
            )}
            <form onSubmit={handleCreateTenant} className="mt-4 space-y-3">
              <input
                type="text"
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Company Name"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
              <input
                type="text"
                value={companyCode}
                onChange={(e) => setCompanyCode(e.target.value.toUpperCase())}
                placeholder="Company Code (optional)"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm uppercase"
              />
              <input
                type="text"
                required
                value={adminEmailsInput}
                onChange={(e) => setAdminEmailsInput(e.target.value)}
                placeholder="Admin emails (comma-separated)"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
              <label className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700">
                Brand Color
                <input
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="h-7 w-10 cursor-pointer border-0"
                />
              </label>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {busy ? 'Creating...' : 'Create Company'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
