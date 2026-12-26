import { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  MapPin,
} from 'lucide-react';
import {
  DEFAULT_TIMEZONE,
  buildMapsUrl,
  formatCoordinates,
  formatDate,
  formatDuration,
  formatTime,
  getMonthGridDays,
  toTimezoneDateKey,
} from '../../domain/geo';
import type { AttendanceLog, DailySummary } from '../../domain/types';
import { useApp } from '../../state/AppContext';
import { StatusBadge } from '../components/StatusBadge';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function AttendanceCalendarPage() {
  const { tenant, employees, logs, listDailySummaries, listLogsForDate } = useApp();
  const timeZone = tenant?.settings.timezone ?? DEFAULT_TIMEZONE;
  const todayKey = toTimezoneDateKey(new Date(), timeZone);

  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), monthIndex: now.getMonth() };
  });
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [employeeFilter, setEmployeeFilter] = useState<string>('all');
  const [summaries, setSummaries] = useState<DailySummary[]>([]);
  const [selectedLogs, setSelectedLogs] = useState<AttendanceLog[]>([]);
  const [loadingDay, setLoadingDay] = useState(false);

  const yearMonth = `${cursor.year}-${String(cursor.monthIndex + 1).padStart(2, '0')}`;

  useEffect(() => {
    let active = true;
    void listDailySummaries(yearMonth).then((rows) => {
      if (active) setSummaries(rows);
    });
    return () => {
      active = false;
    };
  }, [yearMonth, logs.length, listDailySummaries]);

  // Dedicated exact-date query (never relies on the 100-record dashboard cache)
  useEffect(() => {
    let active = true;
    setLoadingDay(true);
    void listLogsForDate(selectedDate, employeeFilter)
      .then((rows) => {
        if (active) setSelectedLogs(rows);
      })
      .finally(() => {
        if (active) setLoadingDay(false);
      });
    return () => {
      active = false;
    };
  }, [selectedDate, employeeFilter, listLogsForDate]);

  const summaryMap = useMemo(
    () => new Map(summaries.map((s) => [s.date, s])),
    [summaries]
  );

  const employeeMap = useMemo(
    () => new Map(employees.map((e) => [e.id, e])),
    [employees]
  );

  const gridDays = useMemo(
    () => getMonthGridDays(cursor.year, cursor.monthIndex),
    [cursor.year, cursor.monthIndex]
  );

  const monthLabel = new Date(cursor.year, cursor.monthIndex, 1).toLocaleDateString([], {
    month: 'long',
    year: 'numeric',
  });

  const shiftMonth = (delta: number) => {
    setCursor((prev) => {
      const next = new Date(prev.year, prev.monthIndex + delta, 1);
      return { year: next.getFullYear(), monthIndex: next.getMonth() };
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-semibold tracking-tight text-slate-900">Calendar</h1>
        <select
          aria-label="Filter employee"
          value={employeeFilter}
          onChange={(e) => setEmployeeFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
        >
          <option value="all">All Team</option>
          {employees.map((emp) => (
            <option key={emp.id} value={emp.id}>
              {emp.fullName}
            </option>
          ))}
        </select>
      </div>

      {/* Month Calendar Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            aria-label="Previous month"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-slate-600 hover:bg-slate-100"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="text-sm font-semibold text-slate-900">{monthLabel}</span>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            aria-label="Next month"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-slate-600 hover:bg-slate-100"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-slate-400">
          {WEEKDAYS.map((day) => (
            <div key={day} className="py-1">
              {day}
            </div>
          ))}
        </div>

        <div className="mt-1 grid grid-cols-7 gap-1">
          {gridDays.map((cell) => {
            const summary = summaryMap.get(cell.dateKey);
            const isSelected = cell.dateKey === selectedDate;
            const isToday = cell.dateKey === todayKey;

            return (
              <button
                key={cell.dateKey}
                type="button"
                onClick={() => setSelectedDate(cell.dateKey)}
                className={`flex h-12 flex-col items-center justify-center gap-1 rounded-xl text-xs font-medium tabular-nums transition-colors ${
                  isSelected
                    ? 'bg-slate-900 text-white'
                    : isToday
                    ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-600/30'
                    : cell.inCurrentMonth
                    ? 'text-slate-800 hover:bg-slate-100'
                    : 'text-slate-300'
                }`}
              >
                <span>{cell.day}</span>
                {summary && (
                  <span className="flex items-center gap-0.5">
                    {summary.workingCount > 0 && (
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                    )}
                    {summary.completedCount > 0 && (
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    )}
                    {summary.incompleteCount > 0 && (
                      <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Compact Legend */}
        <div className="mt-3 flex items-center justify-center gap-4 border-t border-slate-100 pt-2.5 text-[10px] font-medium text-slate-500">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-blue-500" />
            Working
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Done
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            Incomplete
          </span>
        </div>
      </div>

      {/* Selected Date Logs */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900 tabular-nums">
            {formatDate(selectedDate)}
          </h2>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            {loadingDay ? '...' : selectedLogs.length}
          </span>
        </div>

        <div className="divide-y divide-slate-100">
          {selectedLogs.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-400">
              No attendance on {formatDate(selectedDate)}
            </div>
          ) : (
            selectedLogs.map((log) => {
              const emp = employeeMap.get(log.employeeId);
              return (
                <div key={log.id} className="space-y-2.5 px-4 py-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {emp?.fullName ?? log.employeeCode}
                      </p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {log.employeeCode} · {formatTime(log.checkInAt, timeZone)} →{' '}
                        {formatTime(log.checkOutAt, timeZone)} ·{' '}
                        {formatDuration(log.durationMinutes)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <StatusBadge status={log.sessionStatus} />
                      {log.punctuality === 'late' && <StatusBadge status="late" />}
                    </div>
                  </div>

                  {/* Photos & GPS Row */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-2">
                      {log.checkInPhoto?.previewUrl ? (
                        <img
                          src={log.checkInPhoto.watermarkPreviewUrl ?? log.checkInPhoto.previewUrl}
                          alt="In selfie"
                          className="h-10 w-10 shrink-0 rounded-lg object-cover"
                        />
                      ) : (
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-200 text-slate-400">
                          <Camera className="h-4 w-4" />
                        </span>
                      )}
                      <div className="min-w-0 text-[11px]">
                        <p className="font-semibold text-slate-700">In</p>
                        <a
                          href={buildMapsUrl(log.checkInLocation)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 truncate text-blue-600 hover:underline tabular-nums"
                        >
                          <MapPin className="h-3 w-3 shrink-0" />
                          {formatCoordinates(log.checkInLocation)}
                          <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                        </a>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-2">
                      {log.checkOutPhoto?.previewUrl ? (
                        <img
                          src={
                            log.checkOutPhoto.watermarkPreviewUrl ?? log.checkOutPhoto.previewUrl
                          }
                          alt="Out selfie"
                          className="h-10 w-10 shrink-0 rounded-lg object-cover"
                        />
                      ) : (
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-200 text-slate-400">
                          <Camera className="h-4 w-4" />
                        </span>
                      )}
                      <div className="min-w-0 text-[11px]">
                        <p className="font-semibold text-slate-700">Out</p>
                        {log.checkOutLocation ? (
                          <a
                            href={buildMapsUrl(log.checkOutLocation)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 truncate text-blue-600 hover:underline tabular-nums"
                          >
                            <MapPin className="h-3 w-3 shrink-0" />
                            {formatCoordinates(log.checkOutLocation)}
                          </a>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
