import { Link } from 'react-router-dom';
import {
  CalendarDays,
  ChevronRight,
  Clock,
  MapPin,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import {
  DEFAULT_TIMEZONE,
  formatDuration,
  formatTime,
} from '../../domain/geo';
import { useApp } from '../../state/AppContext';
import { StatusBadge } from '../components/StatusBadge';

export function AdminDashboardPage() {
  const { tenant, employees, logs, metrics } = useApp();
  const timeZone = tenant?.settings.timezone ?? DEFAULT_TIMEZONE;
  const employeeMap = new Map(employees.map((e) => [e.id, e]));
  const recentLogs = logs.slice(0, 8);

  const statCards = [
    { label: 'Active', value: metrics.totalActiveEmployees, icon: Users, tone: 'bg-slate-100 text-slate-700' },
    { label: 'Working', value: metrics.workingToday, icon: UserCheck, tone: 'bg-blue-50 text-blue-700' },
    { label: 'Late', value: metrics.lateToday, icon: Clock, tone: 'bg-amber-50 text-amber-700' },
    { label: 'Absent', value: metrics.absentToday, icon: UserMinus, tone: 'bg-rose-50 text-rose-700' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold tracking-tight text-slate-900">Overview</h1>
        <Link
          to="/admin/calendar"
          className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 h-10 px-4 text-xs font-medium text-white hover:bg-slate-800"
        >
          <CalendarDays className="h-3.5 w-3.5" />
          Calendar
        </Link>
      </div>

      {/* 2x2 Mobile / 4-col Desktop KPI Grid */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {statCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
            >
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${card.tone}`}>
                <Icon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <p className="text-2xl font-semibold leading-none text-slate-900 tabular-nums">
                  {card.value}
                </p>
                <p className="mt-1 text-xs font-medium text-slate-500">{card.label}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Recent Feed */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Recent</h2>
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
            <div className="px-4 py-10 text-center text-xs text-slate-400">No logs</div>
          ) : (
            recentLogs.map((log) => {
              const emp = employeeMap.get(log.employeeId);
              const initial = (emp?.fullName ?? '?').slice(0, 1).toUpperCase();
              return (
                <Link
                  key={log.id}
                  to={emp ? `/admin/employees/${emp.id}` : '/admin/logs'}
                  className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50"
                >
                  {log.checkInPhoto?.previewUrl ? (
                    <img
                      src={log.checkInPhoto.watermarkPreviewUrl ?? log.checkInPhoto.previewUrl}
                      alt={emp?.fullName ?? 'Selfie'}
                      className="h-10 w-10 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-700">
                      {initial}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {emp?.fullName ?? log.employeeCode}
                      </p>
                      <span className="shrink-0 text-xs font-medium text-slate-500 tabular-nums">
                        {formatTime(log.checkInAt, timeZone)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-1 text-xs text-slate-500">
                        <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                        <span className="truncate">{log.checkInLocation.addressLabel}</span>
                      </span>
                      <span className="shrink-0 text-[11px] text-slate-400 tabular-nums">
                        {formatDuration(log.durationMinutes)}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <StatusBadge status={log.sessionStatus} />
                    {log.punctuality === 'late' && <StatusBadge status="late" />}
                  </div>
                </Link>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
