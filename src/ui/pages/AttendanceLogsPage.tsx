import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Camera, ChevronRight, Download, ExternalLink, MapPin, X } from 'lucide-react';
import {
  DEFAULT_TIMEZONE,
  buildMapsUrl,
  formatCoordinates,
  formatDate,
  formatDuration,
  formatTime,
  toTimezoneDateKey,
} from '../../domain/geo';
import type { AttendanceLog, SessionStatus } from '../../domain/types';
import { useApp } from '../../state/AppContext';
import { AttendanceDetail } from '../components/AttendanceDetail';
import { PhotoThumb } from '../components/PhotoThumb';
import { StatusBadge } from '../components/StatusBadge';

type Period = 'all' | 'today' | 'yesterday' | 'week' | 'month' | 'custom';

const PERIODS: { key: Period; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'week', label: 'Last 7 days' },
  { key: 'month', label: 'This month' },
  { key: 'custom', label: 'Pick dates' },
];

const STATUSES: { key: 'all' | SessionStatus; label: string }[] = [
  { key: 'all', label: 'Any' },
  { key: 'working', label: 'Working' },
  { key: 'completed', label: 'Done' },
  { key: 'incomplete', label: 'No check-out' },
];

/** How many records the admin screens load; older ones are reached through the Calendar. */
const LOADED_LIMIT = 100;

function chipClass(active: boolean): string {
  return `inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium transition-colors ${
    active ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
  }`;
}

export function AttendanceLogsPage() {
  const { tenant, employees, logs } = useApp();
  const timeZone = tenant?.settings.timezone ?? DEFAULT_TIMEZONE;
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SessionStatus>('all');
  const [period, setPeriod] = useState<Period>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [detail, setDetail] = useState<AttendanceLog | null>(null);

  const employeeMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  const today = toTimezoneDateKey(new Date(), timeZone);
  /** First and last day (YYYY-MM-DD) of the chosen period; an empty string means no limit. */
  const [dateFrom, dateTo] = useMemo((): [string, string] => {
    const daysAgo = (n: number) => toTimezoneDateKey(new Date(Date.now() - n * 86_400_000), timeZone);
    switch (period) {
      case 'today':
        return [today, today];
      case 'yesterday':
        return [daysAgo(1), daysAgo(1)];
      case 'week':
        return [daysAgo(6), today];
      case 'month':
        return [`${today.slice(0, 7)}-01`, today];
      case 'custom':
        return [customFrom, customTo];
      default:
        return ['', ''];
    }
  }, [period, today, timeZone, customFrom, customTo]);

  const filtered = useMemo(() => {
    return logs.filter((log) => {
      if (employeeFilter !== 'all' && log.employeeId !== employeeFilter) return false;
      if (statusFilter !== 'all' && log.sessionStatus !== statusFilter) return false;
      if (dateFrom && log.workDate < dateFrom) return false;
      if (dateTo && log.workDate > dateTo) return false;
      return true;
    });
  }, [logs, employeeFilter, statusFilter, dateFrom, dateTo]);

  const summary = useMemo(
    () => ({
      people: new Set(filtered.map((log) => log.employeeId)).size,
      minutes: filtered.reduce((sum, log) => sum + (log.durationMinutes ?? 0), 0),
      late: filtered.filter((log) => log.punctuality === 'late').length,
    }),
    [filtered]
  );

  const filtersOn = period !== 'all' || statusFilter !== 'all' || employeeFilter !== 'all';
  const clearFilters = () => {
    setPeriod('all');
    setStatusFilter('all');
    setEmployeeFilter('all');
  };

  const handleExportCsv = () => {
    const headers = [
      'Code',
      'Name',
      'Date',
      'In',
      'Out',
      'Minutes',
      'In GPS',
      'In Accuracy (m)',
      'Out GPS',
      'Status',
      'Punctuality',
      'Reason / notes',
    ];
    const escapeCell = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const rows = filtered.map((log) => {
      const emp = employeeMap.get(log.employeeId);
      return [
        log.employeeCode,
        emp?.fullName ?? log.employeeCode,
        log.workDate,
        formatTime(log.checkInAt, timeZone),
        formatTime(log.checkOutAt, timeZone),
        log.durationMinutes === null ? '' : String(log.durationMinutes),
        formatCoordinates(log.checkInLocation),
        String(Math.round(log.checkInLocation.accuracyMeters)),
        log.checkOutLocation ? formatCoordinates(log.checkOutLocation) : '',
        log.sessionStatus,
        log.punctuality,
        log.notes ?? '',
      ]
        .map(escapeCell)
        .join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `attendance-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold tracking-tight text-slate-900">Logs</h1>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={filtered.length === 0}
          className="inline-flex h-10 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" />
          Export CSV
        </button>
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
        <div>
          <p className="text-xs font-medium text-slate-600">Days</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {PERIODS.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={period === item.key}
                onClick={() => setPeriod(item.key)}
                className={chipClass(period === item.key)}
              >
                {item.key === 'custom' && <CalendarDays className="h-3.5 w-3.5" />}
                {item.label}
              </button>
            ))}
          </div>
          {period === 'custom' && (
            <div className="mt-2 grid grid-cols-2 gap-2">
              <label className="text-xs font-medium text-slate-600">
                From
                <input
                  type="date"
                  value={customFrom}
                  max={customTo || today}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 tabular-nums focus:border-blue-600 focus:outline-none"
                />
              </label>
              <label className="text-xs font-medium text-slate-600">
                To
                <input
                  type="date"
                  value={customTo}
                  min={customFrom}
                  max={today}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 tabular-nums focus:border-blue-600 focus:outline-none"
                />
              </label>
            </div>
          )}
        </div>

        <div>
          <p className="text-xs font-medium text-slate-600">Status</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {STATUSES.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={statusFilter === item.key}
                onClick={() => setStatusFilter(item.key)}
                className={chipClass(statusFilter === item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <label className="block text-xs font-medium text-slate-600">
          Employee
          <select
            value={employeeFilter}
            onChange={(e) => setEmployeeFilter(e.target.value)}
            className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-blue-600 focus:outline-none"
          >
            <option value="all">Everyone</option>
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.fullName}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-600 tabular-nums">
        <span>
          <strong className="font-semibold text-slate-900">{filtered.length}</strong>{' '}
          {filtered.length === 1 ? 'record' : 'records'} · {summary.people} {summary.people === 1 ? 'person' : 'people'} ·{' '}
          {formatDuration(summary.minutes)} worked · {summary.late} late
        </span>
        {filtersOn && (
          <button
            type="button"
            onClick={clearFilters}
            className="-my-2 inline-flex h-10 items-center gap-1 font-medium text-blue-600 hover:text-blue-700"
          >
            <X className="h-3.5 w-3.5" />
            Clear filters
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="divide-y divide-slate-100">
          {filtered.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-500">
              {filtersOn ? 'No records match these filters.' : 'No attendance yet.'}
            </div>
          ) : (
            filtered.map((log) => {
              const emp = employeeMap.get(log.employeeId);
              return (
                <div key={log.id} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
                  {log.checkInPhoto?.previewUrl ? (
                    <PhotoThumb photo={log.checkInPhoto} alt="Check-in selfie" className="h-10 w-10 shrink-0 rounded-xl object-cover" />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
                      <Camera className="h-4 w-4" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      {emp ? (
                        <Link
                          to={`/admin/employees/${emp.id}`}
                          className="-my-2.5 truncate py-2.5 text-sm font-semibold text-slate-900 hover:text-blue-600"
                        >
                          {emp.fullName}
                        </Link>
                      ) : (
                        <span className="text-sm text-slate-500">{log.employeeCode}</span>
                      )}
                      <span className="hidden shrink-0 text-xs font-medium text-slate-500 tabular-nums sm:inline">
                        {formatDate(log.workDate)}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1 sm:hidden">
                      <span className="mr-1 text-xs font-medium text-slate-500 tabular-nums">
                        {formatDate(log.workDate)}
                      </span>
                      <StatusBadge status={log.sessionStatus} />
                      {log.punctuality === 'late' && <StatusBadge status="late" />}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                      <span>
                        {formatTime(log.checkInAt, timeZone)} →{' '}
                        {formatTime(log.checkOutAt, timeZone)}
                      </span>
                      <span className="font-medium text-slate-700">
                        {formatDuration(log.durationMinutes)}
                      </span>
                      {log.checkInLocation.addressLabel && (
                        <span className="w-full truncate text-slate-600">{log.checkInLocation.addressLabel}</span>
                      )}
                      <a
                        href={buildMapsUrl(log.checkInLocation)}
                        target="_blank"
                        rel="noreferrer"
                        className="-my-3 inline-flex items-center gap-1 py-3 text-blue-600 hover:underline"
                      >
                        <MapPin className="h-3 w-3" />
                        {formatCoordinates(log.checkInLocation)}
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                      <span
                        className={
                          log.checkInLocation.source === 'android_app'
                            ? 'font-medium text-emerald-700'
                            : 'font-medium text-amber-700'
                        }
                      >
                        {log.checkInLocation.source === 'android_app' ? 'App GPS' : 'Browser GPS (unverified)'}
                        {(log.checkInLocation.integrityFlags ?? []).includes('rooted') && ' · rooted phone'}
                      </span>
                    </div>
                    {log.notes && (
                      <p className="mt-1 line-clamp-2 text-xs text-slate-700">
                        <span className="font-medium text-slate-500">Reason: </span>
                        {log.notes}
                      </p>
                    )}
                  </div>
                  <div className="hidden shrink-0 sm:flex flex-col items-end gap-1">
                    <StatusBadge status={log.sessionStatus} />
                    {log.punctuality === 'late' && <StatusBadge status="late" />}
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetail(log)}
                    aria-label={`Open record of ${emp?.fullName ?? log.employeeCode}, ${formatDate(log.workDate)}`}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
      {logs.length >= LOADED_LIMIT && (
        <p className="text-center text-xs text-slate-500">
          This list holds the latest {LOADED_LIMIT} records. For older days, open the{' '}
          <Link to="/admin/calendar" className="font-medium text-blue-600 hover:underline">
            Calendar
          </Link>
          .
        </p>
      )}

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
