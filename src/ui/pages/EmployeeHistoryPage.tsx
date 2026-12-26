import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Camera, ExternalLink, Mail, MapPin, Phone } from 'lucide-react';
import {
  DEFAULT_TIMEZONE,
  buildMapsUrl,
  formatCoordinates,
  formatDate,
  formatDuration,
  formatTime,
} from '../../domain/geo';
import { useApp } from '../../state/AppContext';
import { StatusBadge } from '../components/StatusBadge';

export function EmployeeHistoryPage() {
  const { id } = useParams<{ id: string }>();
  const { tenant, employees, logs } = useApp();
  const timeZone = tenant?.settings.timezone ?? DEFAULT_TIMEZONE;
  const [dateFrom, setDateFrom] = useState('');

  const employee = useMemo(() => employees.find((e) => e.id === id) ?? null, [employees, id]);

  const employeeLogs = useMemo(() => {
    if (!id) return [];
    return logs.filter((log) => {
      if (log.employeeId !== id) return false;
      if (dateFrom && log.workDate < dateFrom) return false;
      return true;
    });
  }, [logs, id, dateFrom]);

  const totalMinutes = useMemo(
    () => employeeLogs.reduce((sum, log) => sum + (log.durationMinutes ?? 0), 0),
    [employeeLogs]
  );

  if (!employee) {
    return (
      <div className="space-y-4">
        <Link
          to="/admin/employees"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Not found
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Link
          to="/admin/employees"
          aria-label="Back"
          className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <h1 className="text-lg font-semibold tracking-tight text-slate-900">
          {employee.fullName}
        </h1>
        <StatusBadge status={employee.status} />
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
          <span className="font-semibold text-slate-900 tabular-nums">{employee.employeeCode}</span>
          <span>{employee.designation}</span>
          {employee.email && (
            <span className="inline-flex items-center gap-1">
              <Mail className="h-3.5 w-3.5 text-slate-400" />
              {employee.email}
            </span>
          )}
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Phone className="h-3.5 w-3.5 text-slate-400" />
            {employee.phoneNumber}
          </span>
          <span className="inline-flex items-center gap-1">
            <MapPin className="h-3.5 w-3.5 text-slate-400" />
            {employee.assignedZone}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <div className="rounded-xl bg-slate-50 px-3.5 py-2.5">
            <p className="text-xl font-semibold text-slate-900 tabular-nums">
              {employeeLogs.length}
            </p>
            <p className="text-[11px] font-medium text-slate-500">Shifts</p>
          </div>
          <div className="rounded-xl bg-slate-50 px-3.5 py-2.5">
            <p className="text-xl font-semibold text-slate-900 tabular-nums">
              {formatDuration(totalMinutes)}
            </p>
            <p className="text-[11px] font-medium text-slate-500">Hours</p>
          </div>
        </div>
      </div>

      <input
        type="date"
        aria-label="Filter from date"
        value={dateFrom}
        onChange={(e) => setDateFrom(e.target.value)}
        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 tabular-nums focus:border-blue-600 focus:outline-none"
      />

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="divide-y divide-slate-100">
          {employeeLogs.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-400">No logs</div>
          ) : (
            employeeLogs.map((log) => (
              <div key={log.id} className="space-y-2 px-4 py-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 tabular-nums">
                    {formatDate(log.workDate)}
                  </span>
                  <div className="flex items-center gap-1">
                    <StatusBadge status={log.sessionStatus} />
                    {log.punctuality === 'late' && <StatusBadge status="late" />}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 tabular-nums">
                  <span>
                    {formatTime(log.checkInAt, timeZone)} → {formatTime(log.checkOutAt, timeZone)}
                  </span>
                  <span className="font-semibold text-slate-800">
                    {formatDuration(log.durationMinutes)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-2">
                    {log.checkInPhoto?.previewUrl ? (
                      <img
                        src={log.checkInPhoto.watermarkPreviewUrl ?? log.checkInPhoto.previewUrl}
                        alt="In selfie"
                        className="h-9 w-9 shrink-0 rounded-lg object-cover"
                      />
                    ) : (
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-200 text-slate-400">
                        <Camera className="h-3.5 w-3.5" />
                      </span>
                    )}
                    <a
                      href={buildMapsUrl(log.checkInLocation)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-w-0 items-center gap-1 truncate text-[11px] text-blue-600 hover:underline tabular-nums"
                    >
                      <MapPin className="h-3 w-3 shrink-0" />
                      {formatCoordinates(log.checkInLocation)}
                      <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                    </a>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-2">
                    {log.checkOutPhoto?.previewUrl ? (
                      <img
                        src={
                          log.checkOutPhoto.watermarkPreviewUrl ?? log.checkOutPhoto.previewUrl
                        }
                        alt="Out selfie"
                        className="h-9 w-9 shrink-0 rounded-lg object-cover"
                      />
                    ) : (
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-200 text-slate-400">
                        <Camera className="h-3.5 w-3.5" />
                      </span>
                    )}
                    {log.checkOutLocation ? (
                      <a
                        href={buildMapsUrl(log.checkOutLocation)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-w-0 items-center gap-1 truncate text-[11px] text-slate-600 hover:text-blue-600 tabular-nums"
                      >
                        <MapPin className="h-3 w-3 shrink-0" />
                        {formatCoordinates(log.checkOutLocation)}
                      </a>
                    ) : (
                      <span className="text-[11px] text-slate-400">—</span>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
