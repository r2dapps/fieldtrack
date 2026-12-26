import type {
  AttendanceLog,
  DailySummary,
  DashboardMetrics,
  Employee,
  GeoPoint,
  PunctualityStatus,
} from './types';

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export function toTimezoneDateKey(
  date: Date | string,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  const parsed = typeof date === 'string' ? new Date(date) : date;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(parsed);
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function toLocalDateKey(date: Date | string): string {
  return toTimezoneDateKey(date, DEFAULT_TIMEZONE);
}

export function getMinutesOfDayInTimezone(
  isoString: string,
  timeZone: string = DEFAULT_TIMEZONE
): number {
  const parsed = new Date(isoString);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(parsed);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return hour * 60 + minute;
}

export function evaluatePunctuality(
  checkInIso: string,
  lateCutoffMinutes = 570, // 09:30
  timeZone: string = DEFAULT_TIMEZONE
): PunctualityStatus {
  return getMinutesOfDayInTimezone(checkInIso, timeZone) > lateCutoffMinutes
    ? 'late'
    : 'on_time';
}

export function formatTime(
  isoString: string | null,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  if (!isoString) return '--:--';
  const date = new Date(isoString);
  return date.toLocaleTimeString([], {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatDate(dateString: string): string {
  const parsed = dateString.includes('T')
    ? new Date(dateString)
    : new Date(`${dateString}T12:00:00Z`);
  return parsed.toLocaleDateString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDuration(minutes: number | null): string {
  if (minutes === null || minutes < 0) return '—';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins}m`;
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function calculateDurationMinutes(
  checkInIso: string,
  checkOutIso: string
): number {
  const diffMs = new Date(checkOutIso).getTime() - new Date(checkInIso).getTime();
  return Math.max(0, Math.round(diffMs / 60000));
}

export function computeLiveDurationMinutes(
  checkInIso: string,
  nowMs: number = Date.now()
): number {
  const diffMs = nowMs - new Date(checkInIso).getTime();
  return Math.max(0, Math.round(diffMs / 60000));
}

export function formatCoordinates(point: GeoPoint): string {
  return `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`;
}

export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const earthRadius = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(earthRadius * c);
}

export function isSessionIncomplete(
  log: AttendanceLog,
  autoFlagHours = 16,
  nowMs: number = Date.now()
): boolean {
  if (log.checkOutAt !== null) return false;
  return computeLiveDurationMinutes(log.checkInAt, nowMs) >= autoFlagHours * 60;
}

export function computeDashboardMetrics(
  employees: Employee[],
  logs: AttendanceLog[],
  dateKey: string = toTimezoneDateKey(new Date(), DEFAULT_TIMEZONE)
): DashboardMetrics {
  const activeEmployees = employees.filter((e) => e.status === 'active');
  const activeIds = new Set(activeEmployees.map((e) => e.id));
  const todayLogs = logs.filter((log) => log.workDate === dateKey && activeIds.has(log.employeeId));

  const seenPresent = new Set<string>();
  let workingToday = 0;
  let completedToday = 0;
  let incompleteToday = 0;
  let lateToday = 0;
  let totalHoursTodayMinutes = 0;

  // "Late" counts people, judged by their first check-in of the day — not every session.
  const firstOfDay = new Map<string, AttendanceLog>();
  for (const log of todayLogs) {
    const first = firstOfDay.get(log.employeeId);
    if (!first || log.checkInAt < first.checkInAt) firstOfDay.set(log.employeeId, log);
  }
  for (const first of firstOfDay.values()) {
    if (first.punctuality === 'late') lateToday += 1;
  }

  for (const log of todayLogs) {
    seenPresent.add(log.employeeId);
    if (log.sessionStatus === 'working') {
      workingToday += 1;
      totalHoursTodayMinutes += computeLiveDurationMinutes(log.checkInAt);
    } else if (log.sessionStatus === 'completed') {
      completedToday += 1;
      totalHoursTodayMinutes += log.durationMinutes ?? 0;
    } else if (log.sessionStatus === 'incomplete') {
      incompleteToday += 1;
    }
  }

  return {
    totalEmployees: employees.length,
    totalActiveEmployees: activeEmployees.length,
    workingToday,
    completedToday,
    incompleteToday,
    lateToday,
    absentToday: Math.max(0, activeEmployees.length - seenPresent.size),
    totalHoursTodayMinutes,
  };
}

export function computeDailySummaries(
  tenantId: string,
  employees: Employee[],
  logs: AttendanceLog[]
): Map<string, DailySummary> {
  const totalActive = employees.filter((e) => e.status === 'active').length;
  const byDate = new Map<string, AttendanceLog[]>();

  for (const log of logs) {
    if (log.tenantId !== tenantId) continue;
    const bucket = byDate.get(log.workDate) ?? [];
    bucket.push(log);
    byDate.set(log.workDate, bucket);
  }

  const summaries = new Map<string, DailySummary>();
  for (const [date, items] of byDate.entries()) {
    const checkedInIds = new Set(items.map((i) => i.employeeId));
    summaries.set(date, {
      date,
      tenantId,
      totalActiveEmployees: totalActive,
      checkedInCount: checkedInIds.size,
      workingCount: items.filter((i) => i.sessionStatus === 'working').length,
      completedCount: items.filter((i) => i.sessionStatus === 'completed').length,
      incompleteCount: items.filter((i) => i.sessionStatus === 'incomplete').length,
      lateCount: items.filter((i) => i.punctuality === 'late').length,
      updatedAt: new Date().toISOString(),
    });
  }
  return summaries;
}

export function computeMonthlyMinutes(
  logs: AttendanceLog[],
  yearMonth: string, // YYYY-MM
  employeeId?: string
): number {
  return logs
    .filter((log) => {
      if (!log.workDate.startsWith(yearMonth)) return false;
      if (employeeId && log.employeeId !== employeeId) return false;
      return true;
    })
    .reduce((sum, log) => sum + (log.durationMinutes ?? 0), 0);
}

export function buildMapsUrl(point: GeoPoint): string {
  return `https://www.google.com/maps?q=${encodeURIComponent(`${point.latitude},${point.longitude}`)}`;
}

export function getMonthGridDays(year: number, monthIndex: number): Array<{
  dateKey: string;
  day: number;
  inCurrentMonth: boolean;
}> {
  const firstDay = new Date(year, monthIndex, 1);
  const startWeekday = firstDay.getDay(); // 0 = Sun
  const gridStart = new Date(year, monthIndex, 1 - startWeekday);

  const cells: Array<{ dateKey: string; day: number; inCurrentMonth: boolean }> = [];
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    cells.push({
      dateKey: `${yyyy}-${mm}-${dd}`,
      day: d.getDate(),
      inCurrentMonth: d.getMonth() === monthIndex,
    });
  }
  return cells;
}
