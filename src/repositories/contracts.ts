import type {
  AttendanceCorrectionInput,
  AttendanceFilter,
  AttendanceLog,
  AttendancePhotoMeta,
  AuditLogEntry,
  AdminRole,
  AuthUser,
  CheckInInput,
  CheckOutInput,
  CompanyUsage,
  CreateEmployeeInput,
  CreateTenantInput,
  DailySummary,
  Employee,
  ManagedTenant,
  ManagedTenantPatch,
  Tenant,
  TenantAdmin,
  TenantBranding,
  TenantSettings,
  TenantUsage,
  UpdateEmployeeInput,
} from '../domain/types';

export interface AuthRepository {
  getCurrentUser(): Promise<AuthUser | null>;
  signInAdmin(email: string, password: string): Promise<AuthUser>;
  /** `portal` says which door the person came through: the company portal or the platform console. */
  signInWithGoogle(portal?: 'company' | 'platform'): Promise<AuthUser>;
  /** Emails a password-reset link. Resolves the same way whether or not the address has an account. */
  sendPasswordReset(email: string): Promise<void>;
  signInEmployee(companyCode: string, identifier: string, password: string): Promise<AuthUser>;
  requestPhoneOtp(phoneNumber: string): Promise<{ verificationId: string; demoCode?: string; cooldownSeconds: number }>;
  verifyPhoneOtp(verificationId: string, code: string): Promise<Employee>;
  signOut(): Promise<void>;
}

export interface TenantRepository {
  getTenant(tenantId: string): Promise<Tenant | null>;
  updateBranding(tenantId: string, branding: Partial<TenantBranding>): Promise<Tenant>;
  updateSettings(tenantId: string, settings: Partial<TenantSettings>): Promise<Tenant>;
  getUsage(tenantId: string): Promise<TenantUsage>;
  /** Publishes this company's usage totals for the platform operator. */
  /** Reports the company's totals to the operator. Resolves with the estimated bytes stored. */
  reportUsage(tenantId: string): Promise<number>;
  listAuditLogs(tenantId: string, limit?: number): Promise<AuditLogEntry[]>;
  /** Deletes attendance and photos: everything, or only days before `beforeDate` (YYYY-MM-DD). */
  resetAttendanceData(tenantId: string, beforeDate?: string): Promise<{ deletedRecords: number }>;
  listAdmins(tenantId: string): Promise<TenantAdmin[]>;
  inviteAdmin(tenantId: string, email: string, role: AdminRole): Promise<void>;
  removeAdmin(tenantId: string, email: string): Promise<void>;
}

/** Platform-operator (SuperAdmin) operations that span companies. */
export interface PlatformRepository {
  listTenants(): Promise<ManagedTenant[]>;
  /** Usage totals as last reported by each company. */
  listUsage(): Promise<CompanyUsage[]>;
  createTenant(input: CreateTenantInput): Promise<{ tenantId: string; companyCode: string }>;
  /** Renames/re-colours a company, or suspends/reactivates it. */
  updateTenant(tenantId: string, patch: ManagedTenantPatch): Promise<void>;
  /** Deletes a company that has no owner or admins left, and frees its company code. */
  deleteTenant(tenantId: string): Promise<void>;
}

export interface EmployeeRepository {
  listEmployees(tenantId: string): Promise<Employee[]>;
  getEmployeeById(tenantId: string, id: string): Promise<Employee | null>;
  createEmployee(tenantId: string, input: CreateEmployeeInput): Promise<Employee>;
  updateEmployee(tenantId: string, id: string, input: UpdateEmployeeInput): Promise<Employee>;
  deactivateEmployee(tenantId: string, id: string): Promise<Employee>;
  reactivateEmployee(tenantId: string, id: string): Promise<Employee>;
  resetEmployeePassword(tenantId: string, id: string, newPassword: string): Promise<void>;
  deleteEmployee(tenantId: string, id: string): Promise<void>;
}

export interface AttendanceRepository {
  listLogs(tenantId: string, filter?: AttendanceFilter): Promise<AttendanceLog[]>;
  listDailySummaries(tenantId: string, yearMonth: string): Promise<DailySummary[]>;
  getOpenLogForEmployee(tenantId: string, employeeId: string): Promise<AttendanceLog | null>;
  /** Lists carry only a thumbnail; this fetches the full-size selfie for one punch. */
  getFullPhoto(tenantId: string, photo: AttendancePhotoMeta): Promise<string>;
  checkIn(input: CheckInInput): Promise<AttendanceLog>;
  checkOut(input: CheckOutInput): Promise<AttendanceLog>;
  correctAttendance(input: AttendanceCorrectionInput): Promise<AttendanceLog>;
  /**
   * Live view of one day's attendance: calls back now and again whenever someone checks in
   * or out. Resolves with the function that stops watching.
   */
  watchDay(tenantId: string, date: string, onChange: (logs: AttendanceLog[]) => void): Promise<() => void>;
}
