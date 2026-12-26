import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Building2, LogOut, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { getRoleLabel } from '../../domain/rbac';
import type { AdminRole, ManagedTenant } from '../../domain/types';
import { platformRepository, tenantRepository } from '../../repositories';
import { Field } from '../components/Field';
import { useApp } from '../../state/AppContext';

/**
 * Platform operator console. Everything here goes through the repositories (Cloud Functions
 * in Firebase mode), never straight to the database: creating a company also has to create
 * its login code, usage counters and owner invitation, and every change is audit-logged.
 */
export function SuperAdminPage() {
  const { signOut } = useApp();
  const navigate = useNavigate();

  const [tenants, setTenants] = useState<ManagedTenant[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [companyName, setCompanyName] = useState('');
  const [companyCode, setCompanyCode] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#2563eb');
  const [adminEmailsInput, setAdminEmailsInput] = useState('');
  const [newAdminByTenant, setNewAdminByTenant] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadTenants = useCallback(async () => {
    try {
      setTenants(await platformRepository.listTenants());
      setPageError(null);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Could not load companies.');
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void loadTenants();
  }, [loadTenants]);

  const handleCreateTenant = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await platformRepository.createTenant({
        companyName,
        companyCode: companyCode.trim() || undefined,
        primaryColor,
        adminEmails: adminEmailsInput
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean),
      });
      await loadTenants();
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

  const runAdminChange = async (work: () => Promise<void>) => {
    setPageError(null);
    setBusy(true);
    try {
      await work();
      await loadTenants();
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Change failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddAdmin = (tenant: ManagedTenant) => {
    const email = (newAdminByTenant[tenant.id] ?? '').trim().toLowerCase();
    if (!email) return;
    // A company has exactly one owner; the first person added to an owner-less company is it.
    const role: AdminRole = tenant.admins.some((a) => a.role === 'owner') ? 'admin' : 'owner';
    void runAdminChange(async () => {
      await tenantRepository.inviteAdmin(tenant.id, email, role);
      setNewAdminByTenant((prev) => ({ ...prev, [tenant.id]: '' }));
    });
  };

  const handleRemoveAdmin = (tenantId: string, email: string) => {
    if (!window.confirm(`Remove ${email}? They lose access to this company immediately.`)) return;
    void runAdminChange(() => tenantRepository.removeAdmin(tenantId, email));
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
              className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 h-10 px-4 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Company
            </button>
            <button
              type="button"
              onClick={async () => {
                await signOut();
                navigate('/superadmin');
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-4 px-4 py-6">
        {pageError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700"
          >
            {pageError}
          </div>
        )}
        {!loaded ? (
          <p className="py-10 text-center text-xs text-slate-400">Loading companies...</p>
        ) : tenants.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
            <Building2 className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-medium text-slate-600">No companies yet</p>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-slate-900 h-10 px-4 text-xs font-semibold text-white"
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
                  {t.admins.length === 0 && (
                    <span className="text-xs font-medium text-amber-700">
                      No owner yet — add one below.
                    </span>
                  )}
                  {t.admins.map((a) => (
                    <span
                      key={`${a.email}-${a.status}`}
                      className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 py-0.5 pl-3 pr-0.5 text-xs text-slate-700"
                    >
                      <span className="font-semibold">{getRoleLabel(a.role)}</span>
                      {a.email}
                      {a.status === 'invited' && <span className="text-amber-700">(invited)</span>}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRemoveAdmin(t.id, a.email)}
                        aria-label={`Remove ${a.email}`}
                        className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="email"
                    aria-label={t.admins.some((a) => a.role === 'owner') ? 'Admin Google email' : 'Owner Google email'}
                    value={newAdminByTenant[t.id] ?? ''}
                    onChange={(e) =>
                      setNewAdminByTenant((prev) => ({ ...prev, [t.id]: e.target.value }))
                    }
                    placeholder={
                      t.admins.some((a) => a.role === 'owner')
                        ? 'Add an admin: their Google email'
                        : 'Add the owner: their Google email'
                    }
                    className="flex-1 rounded-xl border border-slate-200 h-10 px-3 text-sm focus:border-blue-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleAddAdmin(t)}
                    className="rounded-xl bg-slate-900 h-10 px-4 text-xs font-medium text-white hover:bg-slate-800"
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
                className="flex h-10 w-10 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100"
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
              <Field
                label="Company name"
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
              />
              <Field
                label="Company code"
                optional
                placeholder="e.g. ACME-01"
                hint="Employees type this to sign in. Leave empty to generate one."
                value={companyCode}
                onChange={(e) => setCompanyCode(e.target.value.toUpperCase())}
              />
              <Field
                label="Owner and admin emails"
                required
                placeholder="owner@gmail.com, admin@gmail.com"
                hint="Google emails, separated by commas. The first one becomes the owner."
                value={adminEmailsInput}
                onChange={(e) => setAdminEmailsInput(e.target.value)}
              />
              <label className="flex h-11 items-center justify-between rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700">
                Brand color
                <input
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="h-9 w-12 cursor-pointer border-0"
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
