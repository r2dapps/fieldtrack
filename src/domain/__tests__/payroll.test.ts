import { describe, expect, it } from 'vitest';
import { computePayroll, payFor, payrollTotals } from '../payroll';
import type { AttendanceLog, Employee } from '../types';

const emp = (id: string, name: string, hourlyRate: number) =>
  ({ id, fullName: name, employeeCode: id.toUpperCase(), hourlyRate }) as Employee;

const log = (employeeId: string, workDate: string, minutes: number | null, out = true) =>
  ({
    id: `${employeeId}-${workDate}-${minutes}`,
    employeeId,
    employeeCode: employeeId.toUpperCase(),
    workDate,
    checkInAt: `${workDate}T04:00:00.000Z`,
    checkOutAt: out ? `${workDate}T12:00:00.000Z` : null,
    durationMinutes: minutes,
  }) as AttendanceLog;

describe('payroll', () => {
  it('pays hours x rate to two decimals', () => {
    expect(payFor(480, 100)).toBe(800);
    expect(payFor(50, 100)).toBe(83.33);
    expect(payFor(480, 0)).toBe(0);
  });

  it('adds up completed sessions per person and per day', () => {
    const rows = computePayroll(
      [emp('a', 'Asha', 100), emp('b', 'Bala', 0), emp('c', 'Never came', 500)],
      [log('a', '2026-12-01', 480), log('a', '2026-12-01', 60), log('a', '2026-12-02', 240), log('b', '2026-12-01', 300)]
    );
    expect(rows.map((r) => r.fullName)).toEqual(['Asha', 'Bala']);
    expect(rows[0]).toMatchObject({ daysWorked: 2, minutes: 780, amount: 1300, openSessions: 0 });
    expect(rows[0].days[0]).toMatchObject({ workDate: '2026-12-01', minutes: 540 });
    expect(payrollTotals(rows)).toMatchObject({ amount: 1300, minutes: 1080, people: 2, missingRate: 1 });
  });

  it('never pays a day with no check-out, and reports it', () => {
    const rows = computePayroll([emp('a', 'Asha', 100)], [log('a', '2026-12-03', null, false), log('a', '2026-12-04', 60)]);
    expect(rows[0]).toMatchObject({ minutes: 60, amount: 100, openSessions: 1, daysWorked: 2 });
    expect(payrollTotals(rows).openSessions).toBe(1);
  });
});
