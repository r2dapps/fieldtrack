import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, Download, ExternalLink, MapPin } from 'lucide-react';
import {
  DEFAULT_TIMEZONE,
  buildMapsUrl,
  formatCoordinates,
  formatDate,
  formatDuration,
  formatTime,
} from '../../domain/geo';
import type { SessionStatus } from '../../domain/types';
import { useApp } from '../../state/AppContext';
import { PhotoThumb } from '../components/PhotoThumb';
import { StatusBadge } from '../components/StatusBadge';

export function AttendanceLogsPage() {
  const { tenant, employees, logs } = useApp();
  const timeZone = tenant?.settings.timezone ?? DEFAULT_TIMEZONE;
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | SessionStatus>('all');
  const [dateFrom, setDateFrom] = useState('');

  const employeeMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  const filtered = useMemo(() => {
    return logs.filter((log) => {
      if (employeeFilter !== 'all' && log.employeeId !== employeeFilter) return false;
      if (statusFilter !== 'all' && log.sessionStatus !== statusFilter) return false;
      if (dateFrom && log.workDate < dateFrom) return false;
      return true;
    });
  }, [logs, employeeFilter, statusFilter, dateFrom]);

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

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <label className="col-span-2 text-xs font-medium text-slate-600 sm:col-span-1">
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
        <label className="text-xs font-medium text-slate-600">
          Status
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | SessionStatus)}
            className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-blue-600 focus:outline-none"
          >
            <option value="all">Any</option>
            <option value="working">Working</option>
            <option value="completed">Done</option>
            <option value="incomplete">No check-out</option>
          </select>
        </label>
        <label className="text-xs font-medium text-slate-600">
          From date
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 tabular-nums focus:border-blue-600 focus:outline-none"
          />
        </label>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="divide-y divide-slate-100">
          {filtered.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-400">No logs</div>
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
                      <span className="shrink-0 text-xs font-medium text-slate-500 tabular-nums">
                        {formatDate(log.workDate)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                      <span>
                        {formatTime(log.checkInAt, timeZone)} →{' '}
                        {formatTime(log.checkOutAt, timeZone)}
                      </span>
                      <span className="font-medium text-slate-700">
                        {formatDuration(log.durationMinutes)}
                      </span>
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
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <StatusBadge status={log.sessionStatus} />
                    {log.punctuality === 'late' && <StatusBadge status="late" />}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
