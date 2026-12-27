import type { AttendanceLog, Employee } from './types';

/** One day's work for one person, as it counts towards pay. */
export interface PayrollDay {
  workDate: string;
  minutes: number;
  /** Sessions that day with no check-out. They are not paid until someone corrects them. */
  openSessions: number;
}

export interface PayrollRow {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  /** Pay per hour; 0 when the admin has not set one. */
  hourlyRate: number;
  daysWorked: number;
  /** Minutes from completed sessions only (checked in AND out). */
  minutes: number;
  /** Sessions with no check-out in the period: shown as a warning, never paid. */
  openSessions: number;
  amount: number;
  days: PayrollDay[];
}

export interface PayrollTotals {
  amount: number;
  minutes: number;
  /** People with at least one record in the period. */
  people: number;
  /** People who worked but have no hourly rate yet. */
  missingRate: number;
  openSessions: number;
}

/** Hours x rate, rounded to two decimals the way a pay slip shows it. */
export function payFor(minutes: number, hourlyRate: number): number {
  return Math.round((minutes / 60) * hourlyRate * 100) / 100;
}

/**
 * Turns a period's attendance into one pay row per employee. Only completed sessions are
 * paid: a day without a check-out has no trustworthy length, so it is counted separately
 * for the admin to correct. Employees with no attendance are left out.
 */
export function computePayroll(employees: Employee[], logs: AttendanceLog[]): PayrollRow[] {
  const byEmployee = new Map<string, AttendanceLog[]>();
  for (const log of logs) {
    byEmployee.set(log.employeeId, [...(byEmployee.get(log.employeeId) ?? []), log]);
  }
  const known = new Map(employees.map((e) => [e.id, e]));

  const rows: PayrollRow[] = [];
  for (const [employeeId, own] of byEmployee) {
    const emp = known.get(employeeId);
    const dayMap = new Map<string, PayrollDay>();
    for (const log of own) {
      const day = dayMap.get(log.workDate) ?? { workDate: log.workDate, minutes: 0, openSessions: 0 };
      if (log.checkOutAt && log.durationMinutes !== null && log.durationMinutes > 0) {
        day.minutes += log.durationMinutes;
      } else if (!log.checkOutAt) {
        day.openSessions += 1;
      }
      dayMap.set(log.workDate, day);
    }
    const days = Array.from(dayMap.values()).sort((a, b) => a.workDate.localeCompare(b.workDate));
    const minutes = days.reduce((sum, d) => sum + d.minutes, 0);
    const hourlyRate = emp?.hourlyRate ?? 0;
    rows.push({
      employeeId,
      employeeCode: emp?.employeeCode ?? own[0].employeeCode,
      fullName: emp?.fullName ?? own[0].employeeCode,
      hourlyRate,
      daysWorked: days.length,
      minutes,
      openSessions: days.reduce((sum, d) => sum + d.openSessions, 0),
      amount: payFor(minutes, hourlyRate),
      days,
    });
  }
  return rows.sort((a, b) => a.fullName.localeCompare(b.fullName));
}

export function payrollTotals(rows: PayrollRow[]): PayrollTotals {
  return {
    amount: Math.round(rows.reduce((sum, r) => sum + r.amount, 0) * 100) / 100,
    minutes: rows.reduce((sum, r) => sum + r.minutes, 0),
    people: rows.length,
    missingRate: rows.filter((r) => r.hourlyRate <= 0 && r.minutes > 0).length,
    openSessions: rows.reduce((sum, r) => sum + r.openSessions, 0),
  };
}

/** "₹1,250.50" style, with no decimals when the amount is whole. */
export function formatMoney(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}
