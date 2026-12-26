import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, ExternalLink, MapPin } from 'lucide-react';
import {
  buildMapsUrl,
  formatCoordinates,
  formatDate,
  formatDuration,
  formatTime,
} from '../../domain/geo';
import type { AttendanceStatus } from '../../domain/types';
import { useApp } from '../../state/AppContext';
import { StatusBadge } from '../components/StatusBadge';

export function AttendanceLogsPage() {
  const { employees, logs } = useApp();
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | AttendanceStatus>('all');
  const [dateFrom, setDateFrom] = useState('');

  const employeeMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  const filtered = useMemo(() => {
    return logs.filter((log) => {
      if (employeeFilter !== 'all' && log.employeeId !== employeeFilter) return false;
      if (statusFilter !== 'all' && log.status !== statusFilter) return false;
      if (dateFrom && log.workDate < dateFrom) return false;
      return true;
    });
  }, [logs, employeeFilter, statusFilter, dateFrom]);

  const handleExportCsv = () => {
    const headers = ['Code', 'Name', 'Date', 'In', 'Out', 'Minutes', 'LatLng', 'Status'];
    const escapeCell = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const rows = filtered.map((log) => {
      const emp = employeeMap.get(log.employeeId);
      return [
        emp?.employeeCode ?? 'N/A',
        emp?.fullName ?? 'Deleted',
        log.workDate,
        formatTime(log.checkInAt),
        formatTime(log.checkOutAt),
        log.durationMinutes === null ? '' : String(log.durationMinutes),
        formatCoordinates(log.checkInLocation),
        log.status,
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
          className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" />
          CSV
        </button>
      </div>

      {/* Compact Filters */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <select
          aria-label="Filter employee"
          value={employeeFilter}
          onChange={(e) => setEmployeeFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
        >
          <option value="all">All Team</option>
          {employees.map((emp) => (
            <option key={emp.id} value={emp.id}>
              {emp.fullName}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | AttendanceStatus)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
        >
          <option value="all">All Status</option>
          <option value="checked_in">Checked In</option>
          <option value="checked_out">Checked Out</option>
          <option value="late">Late</option>
        </select>
        <input
          type="date"
          aria-label="From date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 tabular-nums focus:border-blue-600 focus:outline-none"
        />
      </div>

      {/* Compact Feed Rows */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="divide-y divide-slate-100">
          {filtered.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-400">No logs</div>
          ) : (
            filtered.map((log) => {
              const emp = employeeMap.get(log.employeeId);
              return (
                <div key={log.id} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      {emp ? (
                        <Link
                          to={`/admin/employees/${emp.id}`}
                          className="truncate text-sm font-semibold text-slate-900 hover:text-blue-600"
                        >
                          {emp.fullName}
                        </Link>
                      ) : (
                        <span className="text-sm text-slate-500">Deleted</span>
                      )}
                      <span className="shrink-0 text-xs font-medium text-slate-500 tabular-nums">
                        {formatDate(log.workDate)}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                      <span>{formatTime(log.checkInAt)} → {formatTime(log.checkOutAt)}</span>
                      <span className="font-medium text-slate-700">
                        {formatDuration(log.durationMinutes)}
                      </span>
                      <a
                        href={buildMapsUrl(log.checkInLocation)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                      >
                        <MapPin className="h-3 w-3" />
                        {formatCoordinates(log.checkInLocation)}
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    </div>
                  </div>
                  <StatusBadge status={log.status} />
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
