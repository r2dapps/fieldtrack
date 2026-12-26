import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Building2, ChevronDown, ExternalLink, LogOut, Pause, Pencil, Play, Plus, RefreshCw, Search, ShieldCheck, Trash2, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { formatBytes } from '../../domain/geo';
import { getRoleLabel } from '../../domain/rbac';
import type { AdminRole, CompanyUsage, ManagedTenant } from '../../domain/types';
import { platformRepository, tenantRepository } from '../../repositories';
import { CopyButton } from '../components/CopyButton';
import { Field } from '../components/Field';
import { useApp } from '../../state/AppContext';

/**
 * Platform operator console. Everything here goes through the repositories (Cloud Functions
 * in Firebase mode), never straight to the database: creating a company also has to create
 * its login code, usage counters and owner invitation, and every change is audit-logged.
 */

/** Firebase free (Spark) plan limits for the database. */
const FREE_STORAGE_BYTES = 1024 * 1024 * 1024;
/** Rough size of the small data around each record (two list thumbnails, GPS, times). */
const BYTES_PER_RECORD = 15_000;
const BYTES_PER_EMPLOYEE = 2_000;

function estimateBytes(u: CompanyUsage): number {
  return u.photoBytes + u.attendanceRecordCount * BYTES_PER_RECORD + u.employeeCount * BYTES_PER_EMPLOYEE;
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

export function SuperAdminPage() {
  const { signOut, user } = useApp();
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
  const [search, setSearch] = useState('');
  const [usage, setUsage] = useState<CompanyUsage[]>([]);
  /** Cards the operator opened or closed by hand; others follow the default below. */
  const [openById, setOpenById] = useState<Record<string, boolean>>({});
  const [refreshedAt, setRefreshedAt] = useState<Date | null>(null);
  const [editTarget, setEditTarget] = useState<ManagedTenant | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState('#2563eb');
  const [editError, setEditError] = useState<string | null>(null);

  const stats = useMemo(() => {
    const people = tenants.flatMap((t) => t.admins);
    return [
      { label: 'Companies', value: tenants.length },
      { label: 'Owners and admins', value: people.filter((a) => a.status === 'active').length },
      { label: 'Invited, not signed in yet', value: people.filter((a) => a.status === 'invited').length },
      { label: 'Companies without an owner', value: tenants.filter((t) => !t.admins.some((a) => a.role === 'owner')).length },
    ];
  }, [tenants]);

  const usageByTenant = useMemo(() => new Map(usage.map((u) => [u.tenantId, u])), [usage]);
  const usageTotals = useMemo(
    () => ({
      employees: usage.reduce((n, u) => n + u.employeeCount, 0),
      records: usage.reduce((n, u) => n + u.attendanceRecordCount, 0),
      photos: usage.reduce((n, u) => n + u.photoCount, 0),
      bytes: usage.reduce((n, u) => n + estimateBytes(u), 0),
    }),
    [usage]
  );
  const storagePercent = Math.min(100, (usageTotals.bytes / FREE_STORAGE_BYTES) * 100);
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined;

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tenants;
    return tenants.filter(
      (t) =>
        t.companyName.toLowerCase().includes(q) ||
        t.companyCode.toLowerCase().includes(q) ||
        t.admins.some((a) => a.email.toLowerCase().includes(q))
    );
  }, [tenants, search]);

  const isOpen = (id: string) => openById[id] ?? (tenants.length <= 1 || (search.trim() !== '' && shown.length <= 2));
  const allOpen = shown.length > 0 && shown.every((t) => isOpen(t.id));
  const setAllOpen = (open: boolean) => setOpenById(Object.fromEntries(tenants.map((t) => [t.id, open])));

  /** The address company owners and admins sign in at (this site, minus the /superadmin part). */
  const adminLoginUrl = `${window.location.href.split('#')[0]}#/admin/login`;

  const loadTenants = useCallback(async () => {
    try {
      setTenants(await platformRepository.listTenants());
      setPageError(null);
      // Usage is extra information: the console still works if it cannot be read.
      setUsage(await platformRepository.listUsage().catch(() => []));
      setRefreshedAt(new Date());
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

  const openEdit = (tenant: ManagedTenant) => {
    setEditTarget(tenant);
    setEditName(tenant.companyName);
    setEditColor(tenant.primaryColor);
    setEditError(null);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditError(null);
    setBusy(true);
    try {
      await platformRepository.updateTenant(editTarget.id, { companyName: editName, primaryColor: editColor });
      await loadTenants();
      setEditTarget(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSuspend = (tenant: ManagedTenant) => {
    const suspend = tenant.status !== 'suspended';
    const question = suspend
      ? `Suspend ${tenant.companyName}? Its owner, admins and employees are locked out until you reactivate it. No data is deleted.`
      : `Reactivate ${tenant.companyName}? Everyone in it can use FieldTrack again.`;
    if (!window.confirm(question)) return;
    void runAdminChange(() => platformRepository.updateTenant(tenant.id, { status: suspend ? 'suspended' : 'active' }));
  };

  const handleDeleteTenant = (tenant: ManagedTenant) => {
    if (tenant.admins.some((a) => a.status === 'active')) {
      setPageError(`Remove the owner and admins of ${tenant.companyName} first, then delete it.`);
      return;
    }
    const typed = window.prompt(
      `Delete ${tenant.companyName} for good? Pending invitations are cancelled and the code ${tenant.companyCode} is freed. This cannot be undone.\n\nType the company code to confirm:`
    );
    if (typed === null) return;
    if (typed.trim().toUpperCase() !== tenant.companyCode.toUpperCase()) {
      setPageError('The company code did not match. Nothing was deleted.');
      return;
    }
    void runAdminChange(() => platformRepository.deleteTenant(tenant.id));
  };

  const handleRemoveAdmin = (tenantId: string, email: string) => {
    if (!window.confirm(`Remove ${email}? They lose access to this company immediately.`)) return;
    void runAdminChange(() => tenantRepository.removeAdmin(tenantId, email));
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white px-4">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-900 text-white">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div className="min-w-0 leading-tight">
              <p className="text-sm font-semibold text-slate-900">SuperAdmin</p>
              {user?.email && <p className="hidden truncate text-[11px] text-slate-500 sm:block">{user.email}</p>}
            </div>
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

      <main className="mx-auto max-w-6xl space-y-4 px-4 py-6">
        {pageError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700"
          >
            {pageError}
          </div>
        )}
        {loaded && tenants.length > 0 && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {stats.map((stat) => (
                <div key={stat.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                  <p className="text-2xl font-semibold leading-none text-slate-900 tabular-nums">{stat.value}</p>
                  <p className="mt-1.5 text-xs font-medium text-slate-500">{stat.label}</p>
                </div>
              ))}
            </div>
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs" aria-label="Firebase usage">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">Firebase usage · free plan</h2>
                {projectId && (
                  <a
                    href={`https://console.firebase.google.com/project/${projectId}/usage`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-10 items-center gap-1.5 rounded-full border border-slate-200 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Exact reads and writes
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2 text-xs text-slate-600">
                <span>
                  Stored data: about{' '}
                  <strong className="font-semibold text-slate-900 tabular-nums">{formatBytes(usageTotals.bytes)}</strong> of 1 GB
                </span>
                <span className="tabular-nums">{storagePercent < 0.1 && usageTotals.bytes > 0 ? 'under 0.1' : storagePercent.toFixed(1)}%</span>
              </div>
              <div
                className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100"
                role="progressbar"
                aria-label="Storage used"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(storagePercent)}
              >
                <div
                  className={`h-full rounded-full ${storagePercent > 80 ? 'bg-rose-500' : storagePercent > 50 ? 'bg-amber-500' : 'bg-blue-600'}`}
                  style={{ width: `${Math.max(storagePercent, usageTotals.bytes > 0 ? 1 : 0)}%` }}
                />
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                {[
                  { label: 'Employees', value: usageTotals.employees },
                  { label: 'Attendance records', value: usageTotals.records },
                  { label: 'Photos', value: usageTotals.photos },
                ].map((item) => (
                  <div key={item.label} className="rounded-xl bg-slate-50 px-2 py-2.5">
                    <dd className="text-base font-semibold text-slate-900 tabular-nums">{item.value}</dd>
                    <dt className="mt-0.5 text-[11px] text-slate-500">{item.label}</dt>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
                {usage.length} of {tenants.length} {tenants.length === 1 ? 'company has' : 'companies have'} reported. A
                company's numbers refresh when its owner or admin opens their dashboard. Free plan limits: 1 GB stored,
                50,000 reads and 20,000 writes a day. Only Firebase knows the exact reads and writes used today.
              </p>
            </section>
            <div className="flex items-center gap-2">
              <label className="relative flex-1">
                <span className="sr-only">Search companies</span>
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by company, code or email"
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm focus:border-blue-600 focus:outline-none"
                />
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => void loadTenants()}
                aria-label="Reload companies"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500 tabular-nums">
              <span>
                {shown.length} of {tenants.length} {tenants.length === 1 ? 'company' : 'companies'}
                {refreshedAt &&
                  ` · updated ${refreshedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
              </span>
              {shown.length > 1 && (
                <button
                  type="button"
                  onClick={() => setAllOpen(!allOpen)}
                  className="-my-2 inline-flex h-10 items-center font-medium text-blue-600 hover:text-blue-700"
                >
                  {allOpen ? 'Collapse all' : 'Expand all'}
                </button>
              )}
            </div>
          </>
        )}
        {!loaded ? (
          <p className="py-10 text-center text-xs text-slate-500">Loading companies...</p>
        ) : tenants.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
            <Building2 className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-900">No companies yet</p>
            <p className="mx-auto mt-1 max-w-xs text-xs text-slate-500">
              Create a company, name its owner, then send the owner the admin login link.
            </p>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="mt-4 inline-flex h-11 items-center gap-1.5 rounded-full bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              Add first company
            </button>
          </div>
        ) : shown.length === 0 ? (
          <p className="rounded-2xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-500">
            No company matches "{search}".
          </p>
        ) : (
          <div className="grid items-start gap-4 xl:grid-cols-2">
          {shown.map((t) => {
            const hasOwner = t.admins.some((a) => a.role === 'owner');
            const open = isOpen(t.id);
            const reported = usageByTenant.get(t.id);
            return (
              <section key={t.id} className="min-w-0 rounded-2xl border border-slate-200 bg-white shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-label={`${open ? 'Collapse' : 'Expand'} ${t.companyName}`}
                    onClick={() => setOpenById((prev) => ({ ...prev, [t.id]: !open }))}
                    className="-m-2 flex min-w-[min(100%,16rem)] flex-1 items-center gap-3 rounded-xl p-2 text-left hover:bg-slate-50"
                  >
                    <span
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-semibold text-white"
                      style={{ backgroundColor: t.primaryColor }}
                    >
                      {t.companyName.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <h2 className="truncate text-sm font-semibold text-slate-900">{t.companyName}</h2>
                      <p className="text-xs text-slate-500 tabular-nums">
                        Code {t.companyCode}
                        {t.createdAt && ` · created ${new Date(t.createdAt).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}`}
                      </p>
                      {!open && (
                        <p className="mt-0.5 truncate text-xs text-slate-500 tabular-nums">
                          {t.admins.length} {t.admins.length === 1 ? 'manager' : 'managers'}
                          {reported ? ` · ${reported.employeeCount} ${reported.employeeCount === 1 ? 'employee' : 'employees'}` : ''}
                          {!hasOwner ? ' · no owner yet' : ''}
                        </p>
                      )}
                    </div>
                    <ChevronDown
                      className={`ml-auto h-4 w-4 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 ${
                        t.status === 'active'
                          ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
                          : 'bg-amber-50 text-amber-700 ring-amber-600/20'
                      }`}
                    >
                      {t.status === 'active' ? 'Active' : t.status === 'suspended' ? 'Suspended' : t.status}
                    </span>
                    <CopyButton
                      label="Copy login details"
                      text={`FieldTrack for ${t.companyName}\nAdmin login: ${adminLoginUrl}\nCompany code (for employees): ${t.companyCode}`}
                    />
                  </div>
                </div>

                {open && (
                <>
                <div className="flex flex-wrap gap-2 border-t border-slate-100 px-4 py-2.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openEdit(t)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full border border-slate-200 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit name and colour
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleToggleSuspend(t)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full border border-slate-200 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {t.status === 'suspended' ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                    {t.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDeleteTenant(t)}
                    aria-label={`Delete company ${t.companyName}`}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full border border-rose-200 px-3.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete company
                  </button>
                </div>

                <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-600 tabular-nums">
                  {(() => {
                    const u = usageByTenant.get(t.id);
                    if (!u) return 'No usage reported yet. It appears after the owner or admin next opens their dashboard.';
                    return `${u.employeeCount} ${u.employeeCount === 1 ? 'employee' : 'employees'} · ${u.attendanceRecordCount} ${u.attendanceRecordCount === 1 ? 'record' : 'records'} · ${u.photoCount} ${u.photoCount === 1 ? 'photo' : 'photos'} · about ${formatBytes(estimateBytes(u))}${u.updatedAt ? ` · reported ${shortDate(u.updatedAt)}` : ''}`;
                  })()}
                </p>

                <div className="border-t border-slate-100 px-4 py-3">
                  <h3 className="text-xs font-semibold text-slate-700">People who manage this company</h3>
                  {t.admins.length === 0 ? (
                    <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                      No owner yet. Nobody can manage this company until you add one below.
                    </p>
                  ) : (
                    <ul className="mt-1 divide-y divide-slate-100">
                      {t.admins.map((a) => (
                        <li key={`${a.email}-${a.status}`} className="flex items-center gap-3 py-2">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700">
                            {(a.displayName ?? a.email).slice(0, 1).toUpperCase()}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-slate-900">{a.displayName || a.email}</p>
                            <p className="truncate text-xs text-slate-500">
                              {getRoleLabel(a.role)}
                              {a.displayName ? ` · ${a.email}` : ''}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 ${
                              a.status === 'active'
                                ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'
                                : 'bg-amber-50 text-amber-700 ring-amber-600/20'
                            }`}
                          >
                            {a.status === 'active' ? 'Active' : 'Invited'}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleRemoveAdmin(t.id, a.email)}
                            aria-label={`Remove ${a.email}`}
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <form
                    className="mt-3 flex gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleAddAdmin(t);
                    }}
                  >
                    <input
                      type="email"
                      aria-label={hasOwner ? 'Admin Google email' : 'Owner Google email'}
                      value={newAdminByTenant[t.id] ?? ''}
                      onChange={(e) => setNewAdminByTenant((prev) => ({ ...prev, [t.id]: e.target.value }))}
                      placeholder={hasOwner ? 'Add an admin: their Google email' : 'Add the owner: their Google email'}
                      className="h-11 min-w-0 flex-1 rounded-xl border border-slate-200 px-3 text-sm focus:border-blue-600 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={busy || !(newAdminByTenant[t.id] ?? '').trim()}
                      className="h-11 shrink-0 rounded-xl bg-slate-900 px-4 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      {hasOwner ? 'Invite admin' : 'Invite owner'}
                    </button>
                  </form>
                  <p className="mt-2 text-[11px] text-slate-500">
                    An invited person gets access the first time they sign in with that Google account at the admin login.
                  </p>
                </div>
                </>
                )}
              </section>
            );
          })}
          </div>
        )}
      </main>

      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-labelledby="edit-company-title">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 id="edit-company-title" className="text-base font-semibold text-slate-900">
                Edit {editTarget.companyCode}
              </h2>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                aria-label="Close"
                className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {editError && (
              <div role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {editError}
              </div>
            )}
            <form onSubmit={handleSaveEdit} className="mt-4 space-y-3">
              <Field label="Company name" required value={editName} onChange={(e) => setEditName(e.target.value)} />
              <label className="flex h-11 items-center justify-between rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700">
                Brand colour
                <input
                  type="color"
                  value={editColor}
                  onChange={(e) => setEditColor(e.target.value)}
                  className="h-9 w-12 cursor-pointer border-0"
                />
              </label>
              <p className="text-[11px] text-slate-500">
                The company code cannot be changed: employees sign in with it. Attendance rules stay with the
                company owner.
              </p>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {busy ? 'Saving...' : 'Save'}
              </button>
            </form>
          </div>
        </div>
      )}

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
