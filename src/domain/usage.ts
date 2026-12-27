/** Firebase free (Spark) plan limit for everything stored in the database, all companies together. */
export const FREE_STORAGE_BYTES = 1024 * 1024 * 1024;
/** Rough size of the small data around each record (two list thumbnails, GPS, times). */
const BYTES_PER_RECORD = 15_000;
const BYTES_PER_EMPLOYEE = 2_000;

export type StorageLevel = 'ok' | 'warn' | 'critical';

export function estimateCompanyBytes(u: {
  photoBytes: number;
  attendanceRecordCount: number;
  employeeCount: number;
}): number {
  return u.photoBytes + u.attendanceRecordCount * BYTES_PER_RECORD + u.employeeCount * BYTES_PER_EMPLOYEE;
}

/** Warn at 70% of the free space, and urgently at 90%: when it is full, check-ins stop saving. */
export function storageLevel(bytes: number): StorageLevel {
  const share = bytes / FREE_STORAGE_BYTES;
  return share >= 0.9 ? 'critical' : share >= 0.7 ? 'warn' : 'ok';
}
