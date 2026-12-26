export type UserRole = 'admin' | 'employee';

export type EmployeeStatus = 'active' | 'inactive';

export type AuthProviderType = 'google' | 'phone';

export interface AuthUser {
  id: string;
  role: UserRole;
  displayName: string;
  email: string | null;
  phoneNumber: string | null;
  provider: AuthProviderType;
  employeeId: string | null;
}

export interface Employee {
  id: string;
  employeeCode: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  department: string;
  designation: string;
  assignedZone: string;
  status: EmployeeStatus;
  createdAt: string; // ISO-8601
  updatedAt: string; // ISO-8601
}

export interface GeoPoint {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  addressLabel: string;
  capturedAt: string; // ISO-8601
}

export type AttendanceStatus = 'checked_in' | 'checked_out' | 'late';

export interface AttendanceLog {
  id: string;
  employeeId: string;
  workDate: string; // YYYY-MM-DD
  checkInAt: string; // ISO-8601
  checkOutAt: string | null; // ISO-8601
  checkInLocation: GeoPoint;
  checkOutLocation: GeoPoint | null;
  durationMinutes: number | null;
  status: AttendanceStatus;
  notes: string;
}

export interface CreateEmployeeInput {
  fullName: string;
  email: string;
  phoneNumber: string;
  department: string;
  designation: string;
  assignedZone: string;
}

export interface UpdateEmployeeInput {
  fullName?: string;
  email?: string;
  phoneNumber?: string;
  department?: string;
  designation?: string;
  assignedZone?: string;
  status?: EmployeeStatus;
}

export interface CheckInInput {
  employeeId: string;
  location: GeoPoint;
  notes?: string;
}

export interface CheckOutInput {
  logId: string;
  employeeId: string;
  location: GeoPoint;
  notes?: string;
}

export interface AttendanceFilter {
  employeeId?: string;
  dateFrom?: string; // YYYY-MM-DD
  dateTo?: string; // YYYY-MM-DD
  status?: AttendanceStatus | 'all';
}

export interface DashboardMetrics {
  totalActiveEmployees: number;
  checkedInToday: number;
  checkedOutToday: number;
  lateToday: number;
  absentToday: number;
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}
