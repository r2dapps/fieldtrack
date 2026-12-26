import type { AttendanceLog, DashboardMetrics, Employee, GeoPoint } from './types';

export function toLocalDateKey(date: Date | string): string {
  const parsed = typeof date === 'string' ? new Date(date) : date;
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatTime(isoString: string | null): string {
  if (!isoString) return '--:--';
  const date = new Date(isoString);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
}

export function formatDate(dateString: string): string {
  const parsed = dateString.includes('T') ? new Date(dateString) : new Date(`${dateString}T00:00:00`);
  return parsed.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDuration(minutes: number | null): string {
  if (minutes === null || minutes < 0) return 'In progress';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins}m`;
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

export function calculateDurationMinutes(checkInIso: string, checkOutIso: string): number {
  const diffMs = new Date(checkOutIso).getTime() - new Date(checkInIso).getTime();
  return Math.max(0, Math.round(diffMs / 60000));
}

export function formatCoordinates(point: GeoPoint): string {
  return `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`;
}

export function isLateCheckIn(checkInIso: string, cutoffHour = 9, cutoffMinute = 30): boolean {
  const dt = new Date(checkInIso);
  const totalMinutes = dt.getHours() * 60 + dt.getMinutes();
  const cutoffMinutes = cutoffHour * 60 + cutoffMinute;
  return totalMinutes > cutoffMinutes;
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
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(earthRadius * c);
}

export function computeDashboardMetrics(
  employees: Employee[],
  logs: AttendanceLog[],
  dateKey: string = toLocalDateKey(new Date())
): DashboardMetrics {
  const activeEmployees = employees.filter((e) => e.status === 'active');
  const activeIds = new Set(activeEmployees.map((e) => e.id));
  const todayLogs = logs.filter((log) => log.workDate === dateKey && activeIds.has(log.employeeId));

  const seenPresent = new Set<string>();
  let checkedInToday = 0;
  let checkedOutToday = 0;
  let lateToday = 0;

  for (const log of todayLogs) {
    seenPresent.add(log.employeeId);
    if (log.checkOutAt) {
      checkedOutToday += 1;
    } else {
      checkedInToday += 1;
    }
    if (log.status === 'late') {
      lateToday += 1;
    }
  }

  return {
    totalActiveEmployees: activeEmployees.length,
    checkedInToday,
    checkedOutToday,
    lateToday,
    absentToday: Math.max(0, activeEmployees.length - seenPresent.size),
  };
}

export function buildMapsUrl(point: GeoPoint): string {
  return `https://www.google.com/maps?q=${encodeURIComponent(`${point.latitude},${point.longitude}`)}`;
}
