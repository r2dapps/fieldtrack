import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { DEFAULT_TIMEZONE, formatDate, formatDuration, toTimezoneDateKey } from '../../domain/geo';
import { computePayroll, formatMoney, payFor, payrollTotals } from '../../domain/payroll';
import type { AttendanceLog } from '../../domain/types';
import { useApp } from '../../state/AppContext';

function shiftMonth(yearMonth: string, by: number): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(yearMonth: string): string {
  const [y, m] = yearMonth.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString([], { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/**
 * Pay for a month: hours actually worked (checked in and out) x each person's hourly rate.
 * Read-only: rates are set on the Team page, hours are fixed on the Calendar.
 */
export function SalaryPage() {
  const { tenant, employees, listLogsForMonth } = useApp();
  const timeZone = tenant?.settings.timezone ?? DEFAULT_TIMEZONE;
  const thisMonth = toTimezoneDateKey(new Date(), timeZone).slice(0, 7);

  const [month, setMonth] = useState(thisMonth);
  const [employeeFilter, setEmployeeFilter] = useState('all');
  const [logs, setLogs] = useState<AttendanceLog[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLogs(null);
    setError(null);
    listLogsForMonth(month)
      .then((rows) => {
        if (!cancelled) setLogs(rows);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load attendance.');
      });
    return () => {
      cancelled = true;
    };
  }, [month, listLogsForMonth]);

  const allRows = useMemo(() => computePayroll(employees, logs ?? []), [employees, logs]);
  const rows = useMemo(
    () => (employeeFilter === 'all' ? allRows : allRows.filter((r) => r.employeeId === employeeFilter)),
    [allRows, employeeFilter]
  );
  const totals = useMemo(() => payrollTotals(rows), [rows]);

  const handleExportCsv = () => {
    const cell = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
    const lines = [
      ['Employee ID', 'Name', 'Days worked', 'Hours worked', 'Salary per hour', 'Salary', 'Days without check-out'].join(','),
      ...rows.map((r) =>
        [r.employeeCode, r.fullName, r.daysWorked, (r.minutes / 60).toFixed(2), r.hourlyRate, r.amount.toFixed(2), r.openSessions]
          .map(cell)
          .join(',')
      ),
      ['', 'TOTAL', '', (totals.minutes / 60).toFixed(2), '', totals.amount.toFixed(2), totals.openSessions].map(cell).join(','),
    ];
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `salary-${month}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-semibold tracking-tight text-slate-900">Salary</h1>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={rows.length === 0}
          className="inline-flex h-10 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" />
          Export CSV
        </button>
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setMonth(shiftMonth(month, -1))}
            aria-label="Previous month"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <label className="relative flex min-h-11 flex-1 flex-col justify-center text-center">
            <span className="sr-only">Month</span>
            <span className="pointer-events-none block text-sm font-semibold text-slate-900">{monthLabel(month)}</span>
            <span className="pointer-events-none block text-[11px] text-slate-500">Tap to pick a month</span>
            <input
              type="month"
              value={month}
              max={thisMonth}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </label>
          <button
            type="button"
            onClick={() => setMonth(shiftMonth(month, 1))}
            disabled={month >= thisMonth}
            aria-label="Next month"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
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

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-3 gap-3">
        {[
          { label: month === thisMonth ? 'Salary so far' : 'Total salary', value: formatMoney(totals.amount) },
          { label: 'Hours worked', value: formatDuration(totals.minutes) },
          { label: totals.people === 1 ? 'Person' : 'People', value: String(totals.people) },
        ].map((item) => (
          <div key={item.label} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs sm:p-4">
            <p className="truncate text-base font-semibold text-slate-900 tabular-nums sm:text-xl">{item.value}</p>
            <p className="mt-1 text-[11px] font-medium text-slate-500">{item.label}</p>
          </div>
        ))}
      </div>

      {(totals.missingRate > 0 || totals.openSessions > 0) && (
        <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
          {totals.missingRate > 0 && (
            <p className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                {totals.missingRate} {totals.missingRate === 1 ? 'person has' : 'people have'} no salary per hour, so their
                salary shows as {formatMoney(0)}.{' '}
                <Link to="/admin/employees" className="-my-3 inline-block py-3 font-semibold underline">
                  Set it in Team
                </Link>
                .
              </span>
            </p>
          )}
          {totals.openSessions > 0 && (
            <p className="flex items-start gap-1.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                {totals.openSessions} {totals.openSessions === 1 ? 'day has' : 'days have'} no check-out and{' '}
                {totals.openSessions === 1 ? 'is' : 'are'} not paid yet.{' '}
                <Link to="/admin/calendar" className="-my-3 inline-block py-3 font-semibold underline">
                  Fix the times in Calendar
                </Link>
                .
              </span>
            </p>
          )}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {logs === null && !error ? (
          <p className="px-4 py-10 text-center text-xs text-slate-500">Loading {monthLabel(month)}...</p>
        ) : rows.length === 0 ? (
          <p className="px-4 py-10 text-center text-xs text-slate-500">No attendance in {monthLabel(month)}.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((row) => {
              const open = openRow === row.employeeId;
              return (
                <li key={row.employeeId}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenRow(open ? null : row.employeeId)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-sm font-semibold text-slate-700">
                      {row.fullName.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{row.fullName}</span>
                      <span className="block text-xs text-slate-500 tabular-nums">
                        {row.daysWorked} {row.daysWorked === 1 ? 'day' : 'days'} · {formatDuration(row.minutes)} ·{' '}
                        {row.hourlyRate > 0 ? `${formatMoney(row.hourlyRate)} an hour` : 'no rate set'}
                      </span>
                      {row.openSessions > 0 && (
                        <span className="block text-xs font-medium text-amber-700">
                          {row.openSessions} without check-out, not paid
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-right text-sm font-semibold text-slate-900 tabular-nums">
                      {formatMoney(row.amount)}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                  {open && (
                    <div className="border-t border-slate-100 bg-slate-50 px-4 py-2">
                      <table className="w-full text-xs tabular-nums">
                        <thead>
                          <tr className="text-left text-[11px] text-slate-500">
                            <th className="py-1.5 font-medium">Day</th>
                            <th className="py-1.5 text-right font-medium">Hours</th>
                            <th className="py-1.5 text-right font-medium">Salary</th>
                          </tr>
                        </thead>
                        <tbody>
                          {row.days.map((day) => (
                            <tr key={day.workDate} className="border-t border-slate-200/70 text-slate-700">
                              <td className="py-1.5">
                                {formatDate(day.workDate)}
                                {day.openSessions > 0 && <span className="ml-1.5 font-medium text-amber-700">no check-out</span>}
                              </td>
                              <td className="py-1.5 text-right">{formatDuration(day.minutes)}</td>
                              <td className="py-1.5 text-right">{formatMoney(payFor(day.minutes, row.hourlyRate))}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <p className="text-center text-[11px] leading-relaxed text-slate-500">
        Salary = hours worked x salary per hour. Only days with both a check-in and a check-out are counted.
      </p>
    </div>
  );
}
