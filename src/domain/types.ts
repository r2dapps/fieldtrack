export type UserRole = 'superadmin' | 'owner' | 'admin' | 'employee';

export type EmployeeStatus = 'pending_verification' | 'active' | 'inactive';

export type SessionStatus = 'working' | 'completed' | 'incomplete';

export type PunctualityStatus = 'on_time' | 'late';

export type AttendanceEventType = 'CHECK_IN' | 'CHECK_OUT';

export type AuthProviderType = 'email' | 'employee_id' | 'phone' | 'google';

export interface TenantBranding {
  appDisplayName: string;
  companyName: string;
  logoUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
}

export interface TenantSettings {
  timezone: string; // Default: Asia/Kolkata
  lateCutoffMinutes: number; // Minutes from midnight, e.g., 570 = 09:30
  maxGpsAccuracyMeters: number; // e.g., 100
  requirePhoneOtpVerification: boolean;
  requirePhotoWatermark: boolean;
  /** Refuse check-in/out from browsers: only the Android app, which detects fake GPS. */
  requireAppCheckIn?: boolean;
  autoFlagIncompleteAfterHours: number; // e.g., 16
  retentionDays: number; // e.g., 365
}

export interface Tenant {
  id: string;
  companyCode: string;
  ownerUid: string;
  branding: TenantBranding;
  settings: TenantSettings;
  status: 'active' | 'suspended' | 'deleting';
  createdAt: string;
  updatedAt: string;
}

export type AdminRole = 'owner' | 'admin';

/** A person who administers a company: already active, or invited and not yet signed in. */
export interface TenantAdmin {
  email: string;
  role: AdminRole;
  status: 'active' | 'invited';
  uid: string | null;
  displayName: string | null;
}

/** A company as seen by the platform operator (SuperAdmin). */
export interface ManagedTenant {
  id: string;
  companyCode: string;
  companyName: string;
  primaryColor: string;
  status: string;
  createdAt: string | null;
  admins: TenantAdmin[];
}

/** What the platform operator may change on a company. */
export interface ManagedTenantPatch {
  companyName?: string;
  primaryColor?: string;
  status?: 'active' | 'suspended';
}

export interface CreateTenantInput {
  companyName: string;
  companyCode?: string;
  primaryColor?: string;
  /** First email becomes the owner, the rest become admins. */
  adminEmails: string[];
}

export interface AuthUser {
  id: string;
  tenantId: string;
  role: UserRole;
  displayName: string;
  email: string | null;
  phoneNumber: string | null;
  provider: AuthProviderType;
  employeeId: string | null;
  employeeCode: string | null;
  emailVerified: boolean;
  phoneVerified: boolean;
}

export interface Employee {
  id: string;
  tenantId: string;
  uid: string | null; // Linked Firebase Auth UID
  employeeCode: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  phoneVerified: boolean;
  department: string;
  designation: string;
  assignedZone: string;
  /** Pay for one hour of work, in the company's currency. 0 means not set. */
  hourlyRate: number;
  status: EmployeeStatus;
  activeSessionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GeoPoint {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  addressLabel: string;
  capturedAt: string; // Client ISO timestamp
  isMockSuspected?: boolean;
  /** 'android_app' fixes are checked for fake GPS by native code; 'browser' fixes are not. */
  source?: 'android_app' | 'browser';
  /** Warning signs reported by the Android app (e.g. 'developer_options', 'rooted'). */
  integrityFlags?: string[];
}

export interface AttendancePhotoMeta {
  storagePath: string; // Private Firebase Storage path or local blob ref
  previewUrl: string; // Authenticated download URL or local data/object URL for UI
  watermarkPath?: string | null;
  watermarkPreviewUrl?: string | null;
  sizeBytes: number;
  mimeType: string;
  capturedAt: string;
}

export interface AttendanceLog {
  id: string;
  tenantId: string;
  employeeId: string;
  employeeUid: string;
  employeeCode: string;
  workDate: string; // YYYY-MM-DD in company timezone
  checkInAt: string; // Authoritative ISO timestamp (server timestamp in Firebase)
  checkOutAt: string | null;
  checkInClientAt: string;
  checkOutClientAt: string | null;
  checkInLocation: GeoPoint;
  checkOutLocation: GeoPoint | null;
  checkInPhoto: AttendancePhotoMeta | null;
  checkOutPhoto: AttendancePhotoMeta | null;
  durationMinutes: number | null;
  sessionStatus: SessionStatus;
  punctuality: PunctualityStatus;
  notes: string;
  correctionCount: number;
  updatedAt: string;
}

export interface DailySummary {
  date: string; // YYYY-MM-DD
  tenantId: string;
  totalActiveEmployees: number;
  checkedInCount: number;
  workingCount: number;
  completedCount: number;
  incompleteCount: number;
  lateCount: number;
  updatedAt: string;
}

/**
 * Usage numbers a company's own admin session reports for the platform operator. The
 * operator cannot read a company's employees, attendance or photos, only these totals.
 */
export interface CompanyUsage {
  tenantId: string;
  employeeCount: number;
  attendanceRecordCount: number;
  photoCount: number;
  photoBytes: number;
  /** When the company last reported, or null if it never has. */
  updatedAt: string | null;
}

export interface TenantUsage {
  tenantId: string;
  employeeCount: number;
  attendanceRecordCount: number;
  photoCount: number;
  estimatedStorageBytes: number;
  uploadCount: number;
  uploadFailureCount: number;
  estimatedFirestoreReads: number;
  estimatedFirestoreWrites: number;
  estimatedFunctionCalls: number;
  estimatedStorageDownloads: number;
  lastUpdatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  tenantId: string;
  actorUid: string;
  actorRole: UserRole;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt: string;
}

export interface RegisterCompanyInput {
  companyName: string;
  adminName: string;
  email: string;
  password: string;
  timezone?: string;
}

export interface CreateEmployeeInput {
  employeeCode?: string;
  fullName: string;
  email?: string;
  phoneNumber: string;
  password?: string;
  department?: string;
  designation?: string;
  assignedZone?: string;
  hourlyRate?: number;
}

export interface UpdateEmployeeInput {
  fullName?: string;
  email?: string;
  phoneNumber?: string;
  department?: string;
  designation?: string;
  assignedZone?: string;
  hourlyRate?: number;
  status?: EmployeeStatus;
  phoneVerified?: boolean;
}

export interface CapturedPhotoPayload {
  originalBlob: Blob;
  watermarkBlob?: Blob | null;
  previewUrl: string;
  watermarkPreviewUrl?: string | null;
  sizeBytes: number;
  mimeType: string;
  capturedAt: string;
}

export interface CheckInInput {
  tenantId: string;
  employeeId: string;
  location: GeoPoint;
  photo: CapturedPhotoPayload;
  notes?: string;
}

export interface CheckOutInput {
  tenantId: string;
  sessionId: string;
  employeeId: string;
  location: GeoPoint;
  photo: CapturedPhotoPayload;
  notes?: string;
}

export interface AttendanceCorrectionInput {
  tenantId: string;
  sessionId: string;
  checkInAt?: string;
  checkOutAt?: string | null;
  sessionStatus?: SessionStatus;
  punctuality?: PunctualityStatus;
  reason: string;
}

export interface AttendanceFilter {
  tenantId?: string;
  employeeId?: string;
  date?: string; // Exact YYYY-MM-DD
  dateFrom?: string;
  dateTo?: string;
  sessionStatus?: SessionStatus | 'all';
  punctuality?: PunctualityStatus | 'all';
  /** Cap on rows returned (newest first). */
  maxRows?: number;
}

export interface DashboardMetrics {
  totalEmployees: number;
  totalActiveEmployees: number;
  workingToday: number;
  completedToday: number;
  incompleteToday: number;
  lateToday: number;
  absentToday: number;
  totalHoursTodayMinutes: number;
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}
