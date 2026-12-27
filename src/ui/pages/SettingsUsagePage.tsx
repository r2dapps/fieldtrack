import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Database,
  HardDrive,
  Palette,
  ShieldCheck,
  Sliders,
  Trash2,
} from 'lucide-react';
import { formatBytes } from '../../domain/geo';
import { getRoleLabel, type Permission } from '../../domain/rbac';
import type { TenantAdmin } from '../../domain/types';
import { useApp } from '../../state/AppContext';
import { Field } from '../components/Field';
import { ConfirmDialog } from '../components/ConfirmDialog';

type SettingsTab = 'branding' | 'policy' | 'admins' | 'usage' | 'data';

// Each tab is visible only to roles holding its permission (see domain/rbac.ts).
const TABS: { key: SettingsTab; label: string; icon: typeof Palette; permission: Permission }[] = [
  { key: 'branding', label: 'Brand', icon: Palette, permission: 'tenant:manage_branding' },
  { key: 'policy', label: 'Policy', icon: Sliders, permission: 'tenant:manage_policy' },
  { key: 'admins', label: 'Admins', icon: ShieldCheck, permission: 'tenant:manage_admins' },
  { key: 'usage', label: 'Usage', icon: HardDrive, permission: 'tenant:view_usage' },
  { key: 'data', label: 'Data', icon: Database, permission: 'tenant:view_audit' },
];

export function SettingsUsagePage() {
  const {
    user,
    tenant,
    usage,
    auditLogs,
    loadUsageAndAudit,
    can,
    updateBranding,
    updateSettings,
    resetAttendanceData,
    listAdmins,
    inviteAdmin,
    removeAdmin,
  } = useApp();
  const canResetData = can('tenant:reset_data');
  const visibleTabs = TABS.filter((t) => can(t.permission));

  const [tab, setTab] = useState<SettingsTab>(visibleTabs[0]?.key ?? 'usage');
  const [admins, setAdmins] = useState<TenantAdmin[]>([]);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [removeTarget, setRemoveTarget] = useState<TenantAdmin | null>(null);
  const [appDisplayName, setAppDisplayName] = useState(
    tenant?.branding.appDisplayName ?? 'FieldTrack'
  );
  const [companyName, setCompanyName] = useState(
    tenant?.branding.companyName ?? ''
  );
  const [primaryColor, setPrimaryColor] = useState(
    tenant?.branding.primaryColor ?? '#2563eb'
  );
  const [secondaryColor, setSecondaryColor] = useState(
    tenant?.branding.secondaryColor ?? '#0f172a'
  );

  const [timezone, setTimezone] = useState(tenant?.settings.timezone ?? 'Asia/Kolkata');
  const [lateAfter, setLateAfter] = useState(() => {
    const minutes = tenant?.settings.lateCutoffMinutes ?? 570;
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  });
  const [maxGpsAccuracy, setMaxGpsAccuracy] = useState(
    String(tenant?.settings.maxGpsAccuracyMeters ?? 150)
  );
  const [requireOtp, setRequireOtp] = useState(
    tenant?.settings.requirePhoneOtpVerification ?? false
  );
  const [requireApp, setRequireApp] = useState(tenant?.settings.requireAppCheckIn ?? false);
  const [requireWatermark, setRequireWatermark] = useState(
    tenant?.settings.requirePhotoWatermark ?? true
  );
  const [retentionDays, setRetentionDays] = useState(
    String(tenant?.settings.retentionDays ?? 365)
  );

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  /** Months of attendance to keep when deleting old records; null while no dialog is open. */
  const [keepMonths, setKeepMonths] = useState('6');
  const [pruneOpen, setPruneOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleSaveBranding = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      await updateBranding({ appDisplayName, companyName, primaryColor, secondaryColor });
      setFeedback('Branding saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePolicy = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      const [lateHours, lateMinutes] = lateAfter.split(':').map(Number);
      if (!Number.isFinite(lateHours) || !Number.isFinite(lateMinutes)) {
        throw new Error('Choose the time after which a check-in is late.');
      }
      await updateSettings({
        timezone,
        lateCutoffMinutes: lateHours * 60 + lateMinutes,
        maxGpsAccuracyMeters: Number(maxGpsAccuracy) || 150,
        requirePhoneOtpVerification: requireOtp,
        requirePhotoWatermark: requireWatermark,
        requireAppCheckIn: requireApp,
        retentionDays: Number(retentionDays) || 365,
      });
      setFeedback('Policy saved');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReset = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await resetAttendanceData();
      setFeedback(`Cleared ${res.deletedRecords} attendance records`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed');
    } finally {
      setResetOpen(false);
      setBusy(false);
    }
  };

  /** First day that is kept: the 1st of the month, `keepMonths` months back. */
  const pruneBefore = (() => {
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth() - Number(keepMonths), 1);
    return `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}-01`;
  })();
  const pruneBeforeLabel = new Date(`${pruneBefore}T00:00:00`).toLocaleDateString([], {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const handleConfirmPrune = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await resetAttendanceData(pruneBefore);
      setFeedback(
        res.deletedRecords
          ? `Deleted ${res.deletedRecords} attendance records from before ${pruneBeforeLabel}`
          : `Nothing to delete: there is no attendance from before ${pruneBeforeLabel}`
      );
      void loadUsageAndAudit();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setPruneOpen(false);
      setBusy(false);
    }
  };

  const loadAdmins = useCallback(async () => {
    try {
      setAdmins(await listAdmins());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load admins');
    }
  }, [listAdmins]);

  useEffect(() => {
    if (tab === 'admins') void loadAdmins();
    if (tab === 'usage' || tab === 'data') void loadUsageAndAudit();
  }, [tab, loadAdmins, loadUsageAndAudit]);

  const handleInviteAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    setBusy(true);
    try {
      await inviteAdmin(newAdminEmail);
      setFeedback(`Invited ${newAdminEmail.trim().toLowerCase()} as Admin`);
      setNewAdminEmail('');
      await loadAdmins();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invite failed');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRemoveAdmin = async () => {
    if (!removeTarget) return;
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      await removeAdmin(removeTarget.email);
      setFeedback(`Removed ${removeTarget.email}`);
      await loadAdmins();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Remove failed');
    } finally {
      setRemoveTarget(null);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold tracking-tight text-slate-900">Settings</h1>

      {/* Compact Tab Bar */}
      <div
        className="grid gap-1 rounded-xl bg-slate-200/70 p-1"
        style={{ gridTemplateColumns: `repeat(${visibleTabs.length}, minmax(0, 1fr))` }}
      >
        {visibleTabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setTab(item.key);
                setFeedback(null);
                setError(null);
              }}
              className={`flex items-center justify-center gap-1.5 h-10 rounded-lg text-xs font-medium transition-colors ${
                active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-700">
          {feedback}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700"
        >
          {error}
        </div>
      )}

      {tab === 'branding' && can('tenant:manage_branding') && (
        <form
          onSubmit={handleSaveBranding}
          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <Field
            label="App name"
            hint="Shown at the top of the app and on the login screen."
            required
            value={appDisplayName}
            onChange={(e) => setAppDisplayName(e.target.value)}
          />
          <Field
            label="Company name"
            required
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <label className="flex items-center justify-between rounded-xl border border-slate-200 h-12 px-3 text-xs font-medium text-slate-700">
              Primary
              <input
                type="color"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                className="h-10 w-12 cursor-pointer rounded border-0"
              />
            </label>
            <label className="flex items-center justify-between rounded-xl border border-slate-200 h-12 px-3 text-xs font-medium text-slate-700">
              Secondary
              <input
                type="color"
                value={secondaryColor}
                onChange={(e) => setSecondaryColor(e.target.value)}
                className="h-10 w-12 cursor-pointer rounded border-0"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Save
          </button>
        </form>
      )}

      {tab === 'admins' && can('tenant:manage_admins') && (
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs text-slate-500">
            Admins run day-to-day operations: team, attendance and corrections. Only you (the
            owner) can change branding and policy, manage admins, delete employees, or reset data.
          </p>
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {admins.map((a) => (
              <div key={`${a.email}-${a.status}`} className="flex items-center gap-3 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900">{a.email}</p>
                  <p className="text-[11px] text-slate-500">
                    {getRoleLabel(a.role)}
                    {a.status === 'invited' ? ' · invited, has not signed in yet' : ''}
                    {a.uid === user?.id ? ' · you' : ''}
                  </p>
                </div>
                {a.role === 'admin' && a.uid !== user?.id && (
                  <button
                    type="button"
                    onClick={() => setRemoveTarget(a)}
                    aria-label={`Remove ${a.email}`}
                    className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
          <form onSubmit={handleInviteAdmin} className="flex items-end gap-2">
            <Field
              className="min-w-0 flex-1"
              label="Invite an admin"
              type="email"
              required
              placeholder="their Google email"
              value={newAdminEmail}
              onChange={(e) => setNewAdminEmail(e.target.value)}
            />
            <button
              type="submit"
              disabled={busy}
              className="h-11 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              Invite
            </button>
          </form>
        </div>
      )}

      {tab === 'policy' && can('tenant:manage_policy') && (
        <form
          onSubmit={handleSavePolicy}
          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <label htmlFor="policy-timezone" className="block text-xs font-medium text-slate-700">
            Time zone
          </label>
          <select
            id="policy-timezone"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="!mt-1 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
            <option value="UTC">UTC</option>
            <option value="Asia/Dubai">Asia/Dubai (GST)</option>
            <option value="America/New_York">America/New_York (ET)</option>
          </select>
          <label htmlFor="policy-late-after" className="block text-xs font-medium text-slate-700">
            Late after
          </label>
          <input
            id="policy-late-after"
            type="time"
            required
            value={lateAfter}
            onChange={(e) => setLateAfter(e.target.value)}
            className="!mt-1 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm tabular-nums"
          />
          <p className="!mt-1 text-xs text-slate-500">
            A first check-in after this time is marked Late, and the employee must write a reason. Changing it
            also changes which earlier days show as late.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs font-medium text-slate-600">
              Max GPS (m)
              <input
                type="number"
                value={maxGpsAccuracy}
                onChange={(e) => setMaxGpsAccuracy(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 h-11 px-3 text-sm tabular-nums"
              />
            </label>
            <label className="text-xs font-medium text-slate-600">
              Retention (days)
              <input
                type="number"
                value={retentionDays}
                onChange={(e) => setRetentionDays(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 h-11 px-3 text-sm tabular-nums"
              />
            </label>
          </div>
          {import.meta.env.VITE_ENABLE_PHONE_OTP === 'true' && (
            <label className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-700">
              Require OTP verification
              <input
                type="checkbox"
                checked={requireOtp}
                onChange={(e) => setRequireOtp(e.target.checked)}
                className="h-4 w-4 accent-blue-600"
              />
            </label>
          )}
          <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-700">
            <span>
              Check-in only from the Android app
              <span className="mt-0.5 block text-[11px] text-slate-500">
                Refuses browsers, where a location can be faked. The app detects fake-GPS tools.
              </span>
            </span>
            <input
              type="checkbox"
              checked={requireApp}
              onChange={(e) => setRequireApp(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-blue-600"
            />
          </label>
          <label className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-700">
            Stamp time and GPS on every photo
            <input
              type="checkbox"
              checked={requireWatermark}
              onChange={(e) => setRequireWatermark(e.target.checked)}
              className="h-4 w-4 accent-blue-600"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Save
          </button>
        </form>
      )}

      {tab === 'usage' && usage && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              { label: 'Employees', value: usage.employeeCount },
              { label: 'Records', value: usage.attendanceRecordCount },
              { label: 'Photos', value: usage.photoCount },
              { label: 'Est. Storage', value: formatBytes(usage.estimatedStorageBytes) },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
              >
                <p className="text-xl font-semibold text-slate-900 tabular-nums">{item.value}</p>
                <p className="mt-1 text-[11px] font-medium text-slate-500">{item.label}</p>
              </div>
            ))}
          </div>
          <p className="text-center text-[11px] text-slate-400">
            Live counts for this company. Photos are stored compressed in the database.
          </p>
        </div>
      )}

      {tab === 'data' && (
        <div className="space-y-4">
          {canResetData && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-sm font-semibold text-slate-900">Delete old attendance</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Frees storage. Deletes records and photos from before {pruneBeforeLabel}. Download them first in
                Logs and Salary ("Export CSV"): this cannot be undone.
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <label htmlFor="prune-keep" className="sr-only">
                  How much to keep
                </label>
                <select
                  id="prune-keep"
                  value={keepMonths}
                  onChange={(e) => setKeepMonths(e.target.value)}
                  className="h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 text-sm sm:flex-1"
                >
                  <option value="1">Keep this month and last month</option>
                  <option value="3">Keep the last 3 months</option>
                  <option value="6">Keep the last 6 months</option>
                  <option value="12">Keep the last 12 months</option>
                </select>
                <button
                  type="button"
                  onClick={() => setPruneOpen(true)}
                  className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-rose-300 px-4 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete old
                </button>
              </div>
            </div>
          )}
          {canResetData && (
            <div className="flex items-center justify-between rounded-2xl border border-rose-200 bg-white p-4">
              <div>
                <p className="text-sm font-semibold text-slate-900">Reset Attendance</p>
                <p className="text-xs text-slate-500">Deletes all attendance. Owner only.</p>
              </div>
              <button
                type="button"
                onClick={() => setResetOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 h-11 px-4 text-xs font-semibold text-white hover:bg-rose-700"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Reset
              </button>
            </div>
          )}

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="border-b border-slate-100 px-4 py-3 text-xs font-semibold text-slate-700">
              Audit Log
            </div>
            <div className="divide-y divide-slate-100">
              {auditLogs.map((a) => (
                <div key={a.id} className="px-4 py-2.5 text-xs">
                  <p className="font-medium text-slate-800">{a.summary}</p>
                  <p className="text-[11px] text-slate-400 tabular-nums">
                    {a.action} · {new Date(a.createdAt).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title={`Remove ${removeTarget?.email ?? ''}?`}
        description="They lose admin access to this company immediately."
        confirmLabel="Remove"
        destructive
        busy={busy}
        onConfirm={() => void handleConfirmRemoveAdmin()}
        onCancel={() => setRemoveTarget(null)}
      />

      <ConfirmDialog
        open={pruneOpen}
        title={`Delete attendance from before ${pruneBeforeLabel}?`}
        description="Those records and their photos are deleted for good. Newer attendance, employees and salary rates stay."
        confirmLabel="Delete old"
        destructive
        busy={busy}
        onConfirm={() => void handleConfirmPrune()}
        onCancel={() => setPruneOpen(false)}
      />

      <ConfirmDialog
        open={resetOpen}
        title="Reset company attendance?"
        description="Deletes only this company's attendance records and photos."
        confirmLabel="Reset Data"
        destructive
        busy={busy}
        onConfirm={() => void handleConfirmReset()}
        onCancel={() => setResetOpen(false)}
      />
    </div>
  );
}
