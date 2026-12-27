import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ChevronRight, Clock, MapPin, UserCheck, UserMinus, UserPlus, Users } from 'lucide-react';
import { DEFAULT_TIMEZONE, formatBytes, formatDate, formatDuration, formatTime, toTimezoneDateKey } from '../../domain/geo';
import type { AttendanceLog } from '../../domain/types';
import { FREE_STORAGE_BYTES, storageLevel } from '../../domain/usage';
import { tenantRepository } from '../../repositories';
import { useApp } from '../../state/AppContext';
import { AttendanceDetail } from '../components/AttendanceDetail';
import { CopyButton } from '../components/CopyButton';
import { StatusBadge } from '../components/StatusBadge';

export function AdminDashboardPage() {
  const { tenant, employees, logs, metrics, can, liveAt } = useApp();
  const timeZone = tenant?.settings.timezone ?? DEFAULT_TIMEZONE;
  const [detail, setDetail] = useState<AttendanceLog | null>(null);

  const employeeMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  // A few times a day, publish this company's totals (counts only) for the platform operator,
  // who watches the free-plan limits but cannot read the company's data.
  const tenantId = tenant?.id;
  const [storedBytes, setStoredBytes] = useState(0);
  useEffect(() => {
    if (!tenantId) return;
    const key = `fieldtrack.usageReported.${tenantId}`;
    const bytesKey = `fieldtrack.usageBytes.${tenantId}`;
    setStoredBytes(Number(localStorage.getItem(bytesKey) ?? 0));
    if (Date.now() - Number(localStorage.getItem(key) ?? 0) < 6 * 3600_000) return;
    localStorage.setItem(key, String(Date.now()));
    tenantRepository
      .reportUsage(tenantId)
      .then((bytes) => {
        localStorage.setItem(bytesKey, String(bytes));
        setStoredBytes(bytes);
      })
      .catch(() => localStorage.removeItem(key));
  }, [tenantId]);
  const storage = storageLevel(storedBytes);

  const today = toTimezoneDateKey(new Date(), timeZone);
  const recentLogs = logs.slice(0, 8);

  /** Active employees with no check-in today: the people an admin may want to call. */
  const notCheckedIn = useMemo(() => {
    const seen = new Set(logs.filter((log) => log.workDate === today).map((log) => log.employeeId));
    return employees
      .filter((e) => e.status === 'active' && !seen.has(e.id))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [employees, logs, today]);

  const todayLabel = new Date().toLocaleDateString([], { timeZone, weekday: 'long', day: 'numeric', month: 'long' });

  const statCards = [
    { label: 'Active staff', value: metrics.totalActiveEmployees, icon: Users, tone: 'bg-slate-100 text-slate-700', to: '/admin/employees' },
    { label: 'Working now', value: metrics.workingToday, icon: UserCheck, tone: 'bg-blue-50 text-blue-700', to: '/admin/logs' },
    { label: 'Late today', value: metrics.lateToday, icon: Clock, tone: 'bg-amber-50 text-amber-700', to: '/admin/logs' },
    { label: 'Not checked in', value: metrics.absentToday, icon: UserMinus, tone: 'bg-rose-50 text-rose-700', to: '/admin/calendar' },
  ];

  return (
    <div className="space-y-5">
      {storage !== 'ok' && (
        <div
          role="alert"
          className={`flex items-start gap-3 rounded-2xl border p-4 ${
            storage === 'critical' ? 'border-rose-300 bg-rose-50' : 'border-amber-300 bg-amber-50'
          }`}
        >
          <AlertTriangle
            className={`mt-0.5 h-5 w-5 shrink-0 ${storage === 'critical' ? 'text-rose-600' : 'text-amber-600'}`}
            aria-hidden="true"
          />
          <div className="min-w-0 text-sm text-slate-800">
            <p className="font-semibold text-slate-900">
              {storage === 'critical' ? 'Storage is almost full' : 'Storage is filling up'}: about{' '}
              {formatBytes(storedBytes)} of {formatBytes(FREE_STORAGE_BYTES)} used
            </p>
            <p className="mt-1">
              When it is full, new check-ins cannot be saved. First download your records (
              <Link to="/admin/logs" className="font-medium text-blue-700 underline">
                Logs
              </Link>{' '}
              and{' '}
              <Link to="/admin/salary" className="font-medium text-blue-700 underline">
                Salary
              </Link>
              , "Export CSV"). Then the owner deletes old attendance in{' '}
              <Link to="/admin/settings" className="font-medium text-blue-700 underline">
                Settings
              </Link>
              , "Data". Photos are not in the CSV files: save the ones you need before deleting.
            </p>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500">{tenant?.branding.companyName}</p>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">Today, {todayLabel}</h1>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 tabular-nums" aria-live="polite">
            <span className={`h-2 w-2 rounded-full ${liveAt ? 'bg-emerald-500' : 'bg-slate-300'}`} aria-hidden="true" />
            {liveAt
              ? `Live · updated ${liveAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
              : 'Connecting to live updates...'}
          </p>
        </div>
        {can('employees:create') && (
          <Link
            to="/admin/employees"
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-slate-900 px-4 text-xs font-medium text-white hover:bg-slate-800"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Manage team
          </Link>
        )}
      </div>

      {/* What employees need in order to sign in */}
      {tenant && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-100 bg-blue-50/60 px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs text-slate-600">Company code — employees type this to sign in</p>
            <p className="text-base font-semibold tracking-wide text-slate-900 tabular-nums">{tenant.companyCode}</p>
          </div>
          <CopyButton text={tenant.companyCode} label="Copy code" />
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              to={card.to}
              className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition-colors hover:border-slate-300 hover:bg-slate-50"
            >
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${card.tone}`}>
                <Icon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-2xl font-semibold leading-none text-slate-900 tabular-nums">{card.value}</p>
                <p className="mt-1 text-xs font-medium text-slate-500">{card.label}</p>
              </div>
            </Link>
          );
        })}
      </div>

      {employees.length === 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs">
          <p className="text-sm font-semibold text-slate-900">Add your first employee</p>
          <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500">
            Give each person an Employee ID and a password. They sign in with the company code above.
          </p>
          <Link
            to="/admin/employees"
            className="mt-4 inline-flex h-11 items-center gap-2 rounded-full bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <UserPlus className="h-4 w-4" />
            Go to Team
          </Link>
        </section>
      ) : (
        notCheckedIn.length > 0 && (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">
              Not checked in today <span className="font-normal text-slate-500 tabular-nums">· {notCheckedIn.length}</span>
            </h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {notCheckedIn.slice(0, 12).map((e) => (
                <li key={e.id}>
                  <Link
                    to={`/admin/employees/${e.id}`}
                    className="inline-flex min-h-10 items-center gap-2 rounded-full bg-slate-100 py-1 pl-1 pr-3.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
                  >
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-xs font-semibold text-slate-700">
                      {e.fullName.slice(0, 1).toUpperCase()}
                    </span>
                    {e.fullName}
                  </Link>
                </li>
              ))}
              {notCheckedIn.length > 12 && (
                <li className="inline-flex min-h-10 items-center px-2 text-xs text-slate-500">
                  and {notCheckedIn.length - 12} more
                </li>
              )}
            </ul>
          </section>
        )
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Latest check-ins</h2>
          <Link
            to="/admin/logs"
            className="-my-2 inline-flex h-10 items-center gap-0.5 text-xs font-medium text-blue-600 hover:text-blue-700"
          >
            View all
            <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="divide-y divide-slate-100">
          {recentLogs.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-500">
              No attendance yet. It appears here as soon as someone checks in.
            </div>
          ) : (
            recentLogs.map((log) => {
              const emp = employeeMap.get(log.employeeId);
              const name = emp?.fullName ?? log.employeeCode;
              const thumb = log.checkInPhoto?.watermarkPreviewUrl ?? log.checkInPhoto?.previewUrl;
              return (
                <button
                  key={log.id}
                  type="button"
                  onClick={() => setDetail(log)}
                  aria-label={`Open ${name}, ${formatDate(log.workDate)} ${formatTime(log.checkInAt, timeZone)}`}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50"
                >
                  {thumb ? (
                    <img src={thumb} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover" />
                  ) : (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-sm font-semibold text-slate-700">
                      {name.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-semibold text-slate-900">{name}</p>
                      <span className="shrink-0 text-xs font-medium text-slate-500 tabular-nums">
                        {formatTime(log.checkInAt, timeZone)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-1 text-xs text-slate-500">
                        <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                        <span className="truncate">
                          {log.workDate === today ? '' : `${formatDate(log.workDate)} · `}
                          {log.checkInLocation.addressLabel || 'GPS location'}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px] text-slate-500 tabular-nums">
                        {formatDuration(log.durationMinutes)}
                      </span>
                    </div>
                    {log.notes && (
                      <p className="mt-1 line-clamp-2 text-xs text-slate-700">
                        <span className="font-medium text-slate-500">Reason: </span>
                        {log.notes}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <StatusBadge status={log.sessionStatus} />
                    {log.punctuality === 'late' && <StatusBadge status="late" />}
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                </button>
              );
            })
          )}
        </div>
      </section>

      {detail && (
        <AttendanceDetail
          log={detail}
          timeZone={timeZone}
          heading={employeeMap.get(detail.employeeId)?.fullName ?? detail.employeeCode}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}
