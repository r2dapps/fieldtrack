import {
  DEFAULT_TIMEZONE,
  calculateDurationMinutes,
  computeDailySummaries,
  evaluatePunctuality,
  toTimezoneDateKey,
} from '../domain/geo';
import type {
  AdminRole,
  CompanyUsage,
  AttendancePhotoMeta,
  AttendanceCorrectionInput,
  AttendanceFilter,
  AttendanceLog,
  AuditLogEntry,
  AuthUser,
  CheckInInput,
  CheckOutInput,
  CreateEmployeeInput,
  CreateTenantInput,
  DailySummary,
  Employee,
  ManagedTenant,
  ManagedTenantPatch,
  RegisterCompanyInput,
  Tenant,
  TenantAdmin,
  TenantBranding,
  TenantSettings,
  TenantUsage,
  UpdateEmployeeInput,
} from '../domain/types';
import {
  normalizeEmail,
  normalizeEmployeeCode,
  normalizePhone,
  validateCompanyRegistration,
  validateEmployeeInput,
  validateGeoPoint,
  validateHexColor,
  validateOtp,
  validatePassword,
  validatePhone,
  normalizeHourlyRate,
} from '../domain/validation';
import { estimateCompanyBytes } from '../domain/usage';
import type {
  AttendanceRepository,
  AuthRepository,
  EmployeeRepository,
  PlatformRepository,
  TenantRepository,
} from './contracts';
import {
  ADMIN_DEMO_EMAIL,
  ADMIN_DEMO_PASSWORD,
  DEFAULT_TENANT_ID,
  EMPLOYEE_DEMO_PASSWORD,
  createSeedAttendanceLogs,
  createSeedAuditLogs,
  createSeedEmployees,
  createSeedTenants,
  createSeedUsage,
} from './seedData';

const KEYS = {
  auth: 'fieldtrack.v2.auth',
  tenants: 'fieldtrack.v2.tenants',
  employees: 'fieldtrack.v2.employees',
  attendance: 'fieldtrack.v2.attendance',
  usage: 'fieldtrack.v2.usage',
  audit: 'fieldtrack.v2.audit',
  credentials: 'fieldtrack.v2.creds', // Local preview only (never used in Firebase mode)
  otp: 'fieldtrack.v2.otp',
} as const;

interface StoredCredential {
  tenantId: string;
  userId: string;
  role: 'owner' | 'admin' | 'employee';
  displayName: string;
  email: string;
  employeeId: string | null;
  employeeCode: string | null;
  phoneNumber: string | null;
  passwordHash: string;
}

interface PendingOtp {
  verificationId: string;
  phoneNumber: string;
  code: string;
  expiresAt: number;
  resendAllowedAt: number;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  window.localStorage.setItem(key, JSON.stringify(value));
}

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

// Deterministic non-reversible preview hash for localStorage mode ONLY.
// In Firebase mode, authentication is handled exclusively by Firebase Auth.
function previewHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `ph_${(h >>> 0).toString(16)}`;
}

function loadTenants(): Tenant[] {
  const existing = readJson<Tenant[] | null>(KEYS.tenants, null);
  if (existing && existing.length > 0) return existing;
  const seeded = createSeedTenants();
  writeJson(KEYS.tenants, seeded);
  return seeded;
}

function loadEmployees(): Employee[] {
  const existing = readJson<Employee[] | null>(KEYS.employees, null);
  // Records saved before salary existed have no rate.
  if (existing) return existing.map((e) => ({ ...e, hourlyRate: e.hourlyRate ?? 0 }));
  const seeded = createSeedEmployees();
  writeJson(KEYS.employees, seeded);
  return seeded;
}

function loadLogs(): AttendanceLog[] {
  const existing = readJson<AttendanceLog[] | null>(KEYS.attendance, null);
  if (existing) return existing;
  const seeded = createSeedAttendanceLogs();
  writeJson(KEYS.attendance, seeded);
  return seeded;
}

function loadUsageMap(): Record<string, TenantUsage> {
  const existing = readJson<Record<string, TenantUsage> | null>(KEYS.usage, null);
  if (existing) return existing;
  const seeded: Record<string, TenantUsage> = {
    [DEFAULT_TENANT_ID]: createSeedUsage(DEFAULT_TENANT_ID),
  };
  writeJson(KEYS.usage, seeded);
  return seeded;
}

function bumpUsage(
  tenantId: string,
  delta: Partial<Omit<TenantUsage, 'tenantId' | 'lastUpdatedAt'>>
): void {
  const map = loadUsageMap();
  const current = map[tenantId] ?? createSeedUsage(tenantId);
  map[tenantId] = {
    ...current,
    employeeCount: current.employeeCount + (delta.employeeCount ?? 0),
    attendanceRecordCount: current.attendanceRecordCount + (delta.attendanceRecordCount ?? 0),
    photoCount: current.photoCount + (delta.photoCount ?? 0),
    estimatedStorageBytes: Math.max(
      0,
      current.estimatedStorageBytes + (delta.estimatedStorageBytes ?? 0)
    ),
    uploadCount: current.uploadCount + (delta.uploadCount ?? 0),
    uploadFailureCount: current.uploadFailureCount + (delta.uploadFailureCount ?? 0),
    estimatedFirestoreReads:
      current.estimatedFirestoreReads + (delta.estimatedFirestoreReads ?? 0),
    estimatedFirestoreWrites:
      current.estimatedFirestoreWrites + (delta.estimatedFirestoreWrites ?? 0),
    estimatedFunctionCalls:
      current.estimatedFunctionCalls + (delta.estimatedFunctionCalls ?? 0),
    estimatedStorageDownloads:
      current.estimatedStorageDownloads + (delta.estimatedStorageDownloads ?? 0),
    lastUpdatedAt: new Date().toISOString(),
  };
  writeJson(KEYS.usage, map);
}

/** Who is performing the current action (local preview keeps the session in localStorage). */
function currentActor(): Pick<AuditLogEntry, 'actorUid' | 'actorRole'> {
  const user = readJson<AuthUser | null>(KEYS.auth, null);
  return { actorUid: user?.id ?? 'system', actorRole: user?.role ?? 'owner' };
}

function appendAudit(entry: Omit<AuditLogEntry, 'id' | 'createdAt'>): void {
  const existing = readJson<AuditLogEntry[] | null>(KEYS.audit, null) ?? createSeedAuditLogs();
  const next: AuditLogEntry = {
    ...entry,
    id: genId('audit'),
    createdAt: new Date().toISOString(),
  };
  writeJson(KEYS.audit, [next, ...existing].slice(0, 200));
}

function loadCredentials(): StoredCredential[] {
  const existing = readJson<StoredCredential[] | null>(KEYS.credentials, null);
  if (existing && existing.length > 0) return existing;

  const emps = loadEmployees();
  const seeded: StoredCredential[] = [
    {
      tenantId: DEFAULT_TENANT_ID,
      userId: 'admin-demo-1',
      role: 'owner',
      displayName: 'Operations Admin',
      email: ADMIN_DEMO_EMAIL,
      employeeId: null,
      employeeCode: null,
      phoneNumber: '+919800000001',
      passwordHash: previewHash(ADMIN_DEMO_PASSWORD),
    },
    ...emps.map((emp) => ({
      tenantId: emp.tenantId,
      userId: emp.uid ?? `uid-${emp.id}`,
      role: 'employee' as const,
      displayName: emp.fullName,
      email: emp.email,
      employeeId: emp.id,
      employeeCode: emp.employeeCode,
      phoneNumber: emp.phoneNumber,
      passwordHash: previewHash(EMPLOYEE_DEMO_PASSWORD),
    })),
  ];
  writeJson(KEYS.credentials, seeded);
  return seeded;
}

export class LocalTenantRepository implements TenantRepository {
  async getTenant(tenantId: string): Promise<Tenant | null> {
    return loadTenants().find((t) => t.id === tenantId) ?? null;
  }

  async updateBranding(tenantId: string, branding: Partial<TenantBranding>): Promise<Tenant> {
    if (branding.primaryColor && validateHexColor(branding.primaryColor)) {
      throw new Error('Invalid primary hex color.');
    }
    if (branding.secondaryColor && validateHexColor(branding.secondaryColor)) {
      throw new Error('Invalid secondary hex color.');
    }
    const tenants = loadTenants();
    const idx = tenants.findIndex((t) => t.id === tenantId);
    if (idx === -1) throw new Error('Company tenant not found.');

    const updated: Tenant = {
      ...tenants[idx],
      branding: { ...tenants[idx].branding, ...branding },
      updatedAt: new Date().toISOString(),
    };
    const next = [...tenants];
    next[idx] = updated;
    writeJson(KEYS.tenants, next);
    bumpUsage(tenantId, { estimatedFirestoreWrites: 1 });
    appendAudit({
      tenantId,
      ...currentActor(),
      action: 'BRANDING_UPDATED',
      targetType: 'tenant',
      targetId: tenantId,
      summary: `Updated company branding (${updated.branding.appDisplayName})`,
    });
    return updated;
  }

  async updateSettings(tenantId: string, settings: Partial<TenantSettings>): Promise<Tenant> {
    const tenants = loadTenants();
    const idx = tenants.findIndex((t) => t.id === tenantId);
    if (idx === -1) throw new Error('Company tenant not found.');

    const updated: Tenant = {
      ...tenants[idx],
      settings: { ...tenants[idx].settings, ...settings },
      updatedAt: new Date().toISOString(),
    };
    const next = [...tenants];
    next[idx] = updated;
    writeJson(KEYS.tenants, next);
    bumpUsage(tenantId, { estimatedFirestoreWrites: 1 });
    return updated;
  }

  async getUsage(tenantId: string): Promise<TenantUsage> {
    const map = loadUsageMap();
    const base = map[tenantId] ?? createSeedUsage(tenantId);
    const employees = loadEmployees().filter((e) => e.tenantId === tenantId);
    const logs = loadLogs().filter((l) => l.tenantId === tenantId);
    const photoCount = logs.reduce(
      (sum, l) => sum + (l.checkInPhoto ? 1 : 0) + (l.checkOutPhoto ? 1 : 0),
      0
    );
    const storageBytes = logs.reduce(
      (sum, l) =>
        sum + (l.checkInPhoto?.sizeBytes ?? 0) + (l.checkOutPhoto?.sizeBytes ?? 0),
      0
    );
    return {
      ...base,
      employeeCount: employees.length,
      attendanceRecordCount: logs.length,
      photoCount,
      estimatedStorageBytes: storageBytes,
    };
  }

  async reportUsage(tenantId: string): Promise<number> {
    // Demo mode: the operator console reads the local data directly.
    const usage = await this.getUsage(tenantId);
    return estimateCompanyBytes({
      photoBytes: usage.estimatedStorageBytes,
      attendanceRecordCount: usage.attendanceRecordCount,
      employeeCount: usage.employeeCount,
    });
  }

  async listAuditLogs(tenantId: string, limit = 25): Promise<AuditLogEntry[]> {
    const all = readJson<AuditLogEntry[] | null>(KEYS.audit, null) ?? createSeedAuditLogs();
    return all.filter((a) => a.tenantId === tenantId).slice(0, limit);
  }

  async resetAttendanceData(tenantId: string, beforeDate?: string): Promise<{ deletedRecords: number }> {
    const logs = loadLogs();
    const goes = (l: AttendanceLog) => l.tenantId === tenantId && (!beforeDate || l.workDate < beforeDate);
    const gone = new Set(logs.filter(goes).map((l) => l.id));
    const kept = logs.filter((l) => !gone.has(l.id));
    const deletedRecords = gone.size;
    writeJson(KEYS.attendance, kept);

    const employees = loadEmployees().map((emp) =>
      emp.tenantId === tenantId && emp.activeSessionId && gone.has(emp.activeSessionId)
        ? { ...emp, activeSessionId: null }
        : emp
    );
    writeJson(KEYS.employees, employees);

    const remaining = kept.filter((l) => l.tenantId === tenantId);
    const map = loadUsageMap();
    map[tenantId] = {
      ...(map[tenantId] ?? createSeedUsage(tenantId)),
      attendanceRecordCount: remaining.length,
      ...(beforeDate ? {} : { photoCount: 0, estimatedStorageBytes: 0 }),
      lastUpdatedAt: new Date().toISOString(),
    };
    writeJson(KEYS.usage, map);

    appendAudit({
      tenantId,
      ...currentActor(),
      action: 'ATTENDANCE_RESET',
      targetType: 'tenant',
      targetId: tenantId,
      summary: `Cleared ${deletedRecords} tenant attendance records.`,
    });
    return { deletedRecords };
  }

  async listAdmins(tenantId: string): Promise<TenantAdmin[]> {
    return loadCredentials()
      .filter((c) => c.tenantId === tenantId && c.role !== 'employee')
      .map((c) => ({
        email: c.email,
        role: c.role as AdminRole,
        status: 'active' as const,
        uid: c.userId,
        displayName: c.displayName,
      }))
      .sort((a, b) => (a.role === b.role ? a.email.localeCompare(b.email) : a.role === 'owner' ? -1 : 1));
  }

  /**
   * Local preview has no real Google sign-in, so an "invite" simply creates an admin login
   * that uses the demo password. In Firebase mode the invite is accepted on Google sign-in.
   */
  async inviteAdmin(tenantId: string, email: string, role: AdminRole): Promise<void> {
    const clean = normalizeEmail(email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) throw new Error('A valid email address is required.');
    if (!loadTenants().some((t) => t.id === tenantId)) throw new Error('Company not found.');
    const creds = loadCredentials();
    if (creds.some((c) => c.email && normalizeEmail(c.email) === clean)) {
      throw new Error(`${clean} already belongs to a company account.`);
    }
    if (role === 'owner' && creds.some((c) => c.tenantId === tenantId && c.role === 'owner')) {
      throw new Error('This company already has an owner. Remove them first.');
    }
    writeJson(KEYS.credentials, [
      ...creds,
      {
        tenantId,
        userId: genId('admin'),
        role,
        displayName: clean.split('@')[0],
        email: clean,
        employeeId: null,
        employeeCode: null,
        phoneNumber: null,
        passwordHash: previewHash(ADMIN_DEMO_PASSWORD),
      } satisfies StoredCredential,
    ]);
    appendAudit({
      tenantId,
      ...currentActor(),
      action: 'ADMIN_INVITED',
      targetType: 'member',
      targetId: clean,
      summary: `Invited ${clean} as ${role}`,
    });
  }

  async removeAdmin(tenantId: string, email: string): Promise<void> {
    const clean = normalizeEmail(email);
    const actor = readJson<AuthUser | null>(KEYS.auth, null);
    const creds = loadCredentials();
    const target = creds.find(
      (c) => c.tenantId === tenantId && c.role !== 'employee' && normalizeEmail(c.email) === clean
    );
    if (!target) throw new Error('No such admin in this company.');
    if (target.userId === actor?.id) throw new Error('You cannot remove your own access.');
    if (target.role === 'owner' && actor?.role !== 'superadmin') {
      throw new Error('Only the platform operator can remove a company owner.');
    }
    writeJson(KEYS.credentials, creds.filter((c) => c !== target));
    appendAudit({
      tenantId,
      ...currentActor(),
      action: 'ADMIN_REMOVED',
      targetType: 'member',
      targetId: clean,
      summary: `Removed admin access for ${clean}`,
    });
  }
}

function makeLocalTenant(companyName: string, companyCode: string, ownerUid: string, primaryColor: string, timezone: string): Tenant {
  const now = new Date().toISOString();
  return {
    id: genId('tenant'),
    companyCode,
    ownerUid,
    branding: {
      appDisplayName: companyName,
      companyName,
      logoUrl: null,
      primaryColor,
      secondaryColor: '#0f172a',
    },
    settings: {
      timezone,
      lateCutoffMinutes: 570,
      maxGpsAccuracyMeters: 150,
      requirePhoneOtpVerification: false,
      requirePhotoWatermark: true,
      autoFlagIncompleteAfterHours: 16,
      retentionDays: 365,
    },
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };
}

function makeLocalCompanyCode(companyName: string): string {
  const prefix = companyName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4).padEnd(4, 'X');
  return `${prefix}-${Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, '0')}`;
}

export class LocalPlatformRepository implements PlatformRepository {
  async listUsage(): Promise<CompanyUsage[]> {
    const tenantRepo = new LocalTenantRepository();
    return Promise.all(
      loadTenants().map(async (t) => {
        const usage = await tenantRepo.getUsage(t.id);
        return {
          tenantId: t.id,
          employeeCount: usage.employeeCount,
          attendanceRecordCount: usage.attendanceRecordCount,
          photoCount: usage.photoCount,
          photoBytes: usage.estimatedStorageBytes,
          updatedAt: new Date().toISOString(),
        };
      })
    );
  }

  async listTenants(): Promise<ManagedTenant[]> {
    const tenantRepo = new LocalTenantRepository();
    return Promise.all(
      loadTenants().map(async (t) => ({
        id: t.id,
        companyCode: t.companyCode,
        companyName: t.branding.companyName,
        primaryColor: t.branding.primaryColor,
        status: t.status,
        createdAt: t.createdAt,
        admins: await tenantRepo.listAdmins(t.id),
      }))
    );
  }

  async updateTenant(tenantId: string, patch: ManagedTenantPatch): Promise<void> {
    const tenants = loadTenants();
    const current = tenants.find((t) => t.id === tenantId);
    if (!current) throw new Error('Company not found.');
    const branding = { ...current.branding };
    if (patch.companyName !== undefined) {
      const name = patch.companyName.trim();
      if (name.length < 2 || name.length > 80) throw new Error('Company name must be 2 to 80 characters.');
      if (branding.appDisplayName === branding.companyName) branding.appDisplayName = name;
      branding.companyName = name;
    }
    if (patch.primaryColor !== undefined) {
      if (validateHexColor(patch.primaryColor)) throw new Error('Pick a valid colour.');
      branding.primaryColor = patch.primaryColor;
    }
    const updated: Tenant = {
      ...current,
      branding,
      status: patch.status ?? current.status,
      updatedAt: new Date().toISOString(),
    };
    writeJson(KEYS.tenants, tenants.map((t) => (t.id === tenantId ? updated : t)));
  }

  async deleteTenant(tenantId: string): Promise<void> {
    if (loadCredentials().some((c) => c.tenantId === tenantId && c.role !== 'employee')) {
      throw new Error('Remove the owner and admins of this company first.');
    }
    writeJson(KEYS.tenants, loadTenants().filter((t) => t.id !== tenantId));
  }

  async createTenant(input: CreateTenantInput): Promise<{ tenantId: string; companyCode: string }> {
    const companyName = input.companyName.trim();
    if (companyName.length < 2) throw new Error('Company name is required.');
    const emails = Array.from(new Set(input.adminEmails.map(normalizeEmail).filter(Boolean)));
    if (emails.length === 0) throw new Error('At least one owner email is required.');

    const tenants = loadTenants();
    const companyCode =
      input.companyCode?.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') ||
      makeLocalCompanyCode(companyName);
    if (tenants.some((t) => t.companyCode.toUpperCase() === companyCode)) {
      throw new Error('Company code is already in use.');
    }
    const taken = loadCredentials();
    const clash = emails.find((e) => taken.some((c) => c.email && normalizeEmail(c.email) === e));
    if (clash) throw new Error(`${clash} already belongs to a company account.`);

    const tenant = makeLocalTenant(
      companyName,
      companyCode,
      '',
      input.primaryColor && !validateHexColor(input.primaryColor) ? input.primaryColor : '#2563eb',
      DEFAULT_TIMEZONE
    );
    writeJson(KEYS.tenants, [tenant, ...tenants]);

    const tenantRepo = new LocalTenantRepository();
    for (const [index, email] of emails.entries()) {
      await tenantRepo.inviteAdmin(tenant.id, email, index === 0 ? 'owner' : 'admin');
    }
    return { tenantId: tenant.id, companyCode };
  }
}

export class LocalAuthRepository implements AuthRepository {
  async getCurrentUser(): Promise<AuthUser | null> {
    return readJson<AuthUser | null>(KEYS.auth, null);
  }

  async registerCompany(
    input: RegisterCompanyInput
  ): Promise<{ user: AuthUser; tenant: Tenant }> {
    const validation = validateCompanyRegistration(input);
    if (!validation.valid) {
      throw new Error(Object.values(validation.errors)[0] ?? 'Invalid registration.');
    }
    const email = normalizeEmail(input.email);
    const creds = loadCredentials();
    if (creds.some((c) => normalizeEmail(c.email) === email)) {
      throw new Error('An account with this email already exists.');
    }

    const ownerUid = genId('admin');
    const tenant = makeLocalTenant(
      input.companyName.trim(),
      makeLocalCompanyCode(input.companyName),
      ownerUid,
      '#2563eb',
      input.timezone || DEFAULT_TIMEZONE
    );
    const tenantId = tenant.id;

    const tenants = loadTenants();
    writeJson(KEYS.tenants, [tenant, ...tenants]);

    const cred: StoredCredential = {
      tenantId,
      userId: ownerUid,
      role: 'owner',
      displayName: input.adminName.trim(),
      email,
      employeeId: null,
      employeeCode: null,
      phoneNumber: null,
      passwordHash: previewHash(input.password),
    };
    writeJson(KEYS.credentials, [cred, ...creds]);

    const user: AuthUser = {
      id: ownerUid,
      tenantId,
      role: 'owner',
      displayName: input.adminName.trim(),
      email,
      phoneNumber: null,
      provider: 'email',
      employeeId: null,
      employeeCode: null,
      emailVerified: true,
      phoneVerified: false,
    };
    writeJson(KEYS.auth, user);
    bumpUsage(tenantId, { estimatedFirestoreWrites: 4, estimatedFunctionCalls: 1 });
    appendAudit({
      tenantId,
      actorUid: ownerUid,
      actorRole: 'owner',
      action: 'COMPANY_CREATED',
      targetType: 'tenant',
      targetId: tenantId,
      summary: `Registered company ${tenant.branding.companyName}`,
    });

    return { user, tenant };
  }

  async signInAdmin(email: string, password: string): Promise<AuthUser> {
    const cleanEmail = normalizeEmail(email);
    const cred = loadCredentials().find((c) => c.email && normalizeEmail(c.email) === cleanEmail);
    if (!cred || cred.passwordHash !== previewHash(password)) {
      throw new Error('Invalid email or password.');
    }
    if (cred.role === 'employee') {
      throw new Error('This is an employee account. Use the Employee Portal to sign in.');
    }
    const user: AuthUser = {
      id: cred.userId,
      tenantId: cred.tenantId,
      role: cred.role,
      displayName: cred.displayName,
      email: cred.email,
      phoneNumber: cred.phoneNumber,
      provider: 'email',
      employeeId: null,
      employeeCode: null,
      emailVerified: true,
      phoneVerified: Boolean(cred.phoneNumber),
    };
    writeJson(KEYS.auth, user);
    return user;
  }

  async sendPasswordReset(): Promise<void> {
    throw new Error('Password reset emails are not sent in preview mode.');
  }

  async signInWithGoogle(): Promise<AuthUser> {
    const user: AuthUser = {
      id: 'superadmin-local',
      tenantId: '',
      role: 'superadmin',
      displayName: 'Platform SuperAdmin',
      email: 'superadmin@fieldtrack.app',
      phoneNumber: null,
      provider: 'google',
      employeeId: null,
      employeeCode: null,
      emailVerified: true,
      phoneVerified: false,
    };
    writeJson(KEYS.auth, user);
    return user;
  }

  async signInEmployee(
    companyCode: string,
    identifier: string,
    password: string
  ): Promise<AuthUser> {
    const raw = identifier.trim();
    if (!companyCode.trim() || !raw || !password) {
      throw new Error('Enter Company Code, Employee ID or mobile, and password.');
    }

    const cleanCompany = companyCode.trim().toUpperCase();
    const tenant = loadTenants().find((t) => t.companyCode.toUpperCase() === cleanCompany);
    if (!tenant) {
      throw new Error('Invalid company code or credentials.');
    }

    const codeCandidate = normalizeEmployeeCode(raw);
    const phoneCandidate = normalizePhone(raw);

    const cred = loadCredentials().find((c) => {
      if (c.role !== 'employee' || c.tenantId !== tenant.id) return false;
      if (c.employeeCode && normalizeEmployeeCode(c.employeeCode) === codeCandidate) return true;
      if (c.phoneNumber && normalizePhone(c.phoneNumber) === phoneCandidate) return true;
      return false;
    });

    if (!cred || cred.passwordHash !== previewHash(password)) {
      throw new Error('Invalid Employee ID / mobile number or password.');
    }

    const emp = loadEmployees().find(
      (e) => e.tenantId === cred.tenantId && e.id === cred.employeeId
    );
    if (!emp) throw new Error('Employee account not found.');
    if (emp.status === 'inactive') {
      throw new Error('Your account is deactivated. Contact your admin.');
    }
    if (emp.status === 'pending_verification') {
      throw new Error('Mobile verification required before sign-in.');
    }

    const user: AuthUser = {
      id: cred.userId,
      tenantId: cred.tenantId,
      role: 'employee',
      displayName: emp.fullName,
      email: emp.email || null,
      phoneNumber: emp.phoneNumber,
      provider: raw.includes('+') || /^\d/.test(raw) ? 'phone' : 'employee_id',
      employeeId: emp.id,
      employeeCode: emp.employeeCode,
      emailVerified: false,
      phoneVerified: emp.phoneVerified,
    };
    writeJson(KEYS.auth, user);
    return user;
  }

  async requestPhoneOtp(
    phoneNumber: string
  ): Promise<{ verificationId: string; demoCode?: string; cooldownSeconds: number }> {
    const phoneError = validatePhone(phoneNumber);
    if (phoneError) throw new Error(phoneError);

    const existing = readJson<PendingOtp | null>(KEYS.otp, null);
    if (existing && Date.now() < existing.resendAllowedAt) {
      const wait = Math.ceil((existing.resendAllowedAt - Date.now()) / 1000);
      throw new Error(`Please wait ${wait}s before requesting another code.`);
    }

    const normalized = normalizePhone(phoneNumber);
    const emp = loadEmployees().find((e) => normalizePhone(e.phoneNumber) === normalized);
    if (!emp) throw new Error('No employee found for this mobile number.');
    if (emp.status === 'inactive') throw new Error('Account is inactive.');

    const pending: PendingOtp = {
      verificationId: genId('otp'),
      phoneNumber: normalized,
      code: '482910',
      expiresAt: Date.now() + 5 * 60 * 1000,
      resendAllowedAt: Date.now() + 30 * 1000,
    };
    writeJson(KEYS.otp, pending);
    return {
      verificationId: pending.verificationId,
      demoCode: pending.code,
      cooldownSeconds: 30,
    };
  }

  async verifyPhoneOtp(verificationId: string, code: string): Promise<Employee> {
    const otpErr = validateOtp(code);
    if (otpErr) throw new Error(otpErr);

    const pending = readJson<PendingOtp | null>(KEYS.otp, null);
    if (!pending || pending.verificationId !== verificationId) {
      throw new Error('Verification session expired.');
    }
    if (Date.now() > pending.expiresAt) {
      window.localStorage.removeItem(KEYS.otp);
      throw new Error('Verification code expired.');
    }
    if (code.trim() !== pending.code) {
      throw new Error('Incorrect verification code.');
    }
    window.localStorage.removeItem(KEYS.otp);

    const employees = loadEmployees();
    const idx = employees.findIndex(
      (e) => normalizePhone(e.phoneNumber) === pending.phoneNumber
    );
    if (idx === -1) throw new Error('Employee not found.');

    const updated: Employee = {
      ...employees[idx],
      phoneVerified: true,
      status: 'active',
      updatedAt: new Date().toISOString(),
    };
    const next = [...employees];
    next[idx] = updated;
    writeJson(KEYS.employees, next);
    return updated;
  }

  async signOut(): Promise<void> {
    window.localStorage.removeItem(KEYS.auth);
  }
}

export class LocalEmployeeRepository implements EmployeeRepository {
  async listEmployees(tenantId: string): Promise<Employee[]> {
    bumpUsage(tenantId, { estimatedFirestoreReads: 1 });
    return loadEmployees()
      .filter((e) => e.tenantId === tenantId)
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  async getEmployeeById(tenantId: string, id: string): Promise<Employee | null> {
    return loadEmployees().find((e) => e.tenantId === tenantId && e.id === id) ?? null;
  }

  async createEmployee(tenantId: string, input: CreateEmployeeInput): Promise<Employee> {
    const validation = validateEmployeeInput(input);
    if (!validation.valid) {
      throw new Error(Object.values(validation.errors)[0] ?? 'Invalid employee input.');
    }
    const password = input.password?.trim() || EMPLOYEE_DEMO_PASSWORD;
    const passError = validatePassword(password);
    if (passError) throw new Error(passError);

    const all = loadEmployees();
    const tenantEmps = all.filter((e) => e.tenantId === tenantId);
    const phone = normalizePhone(input.phoneNumber);
    const email = input.email ? normalizeEmail(input.email) : '';
    const code = input.employeeCode
      ? normalizeEmployeeCode(input.employeeCode)
      : `FT-${tenantEmps.length + 101}`;

    if (tenantEmps.some((e) => normalizePhone(e.phoneNumber) === phone)) {
      throw new Error('Mobile number already exists in this company.');
    }
    if (tenantEmps.some((e) => normalizeEmployeeCode(e.employeeCode) === code)) {
      throw new Error('Employee ID already exists in this company.');
    }

    const tenant = loadTenants().find((t) => t.id === tenantId);
    const requireOtp = tenant?.settings.requirePhoneOtpVerification ?? false;
    const now = new Date().toISOString();
    const id = genId('emp');
    const uid = genId('uid');

    const employee: Employee = {
      id,
      tenantId,
      uid,
      employeeCode: code,
      fullName: input.fullName.trim(),
      email,
      phoneNumber: phone,
      phoneVerified: !requireOtp,
      department: (input.department ?? '').trim() || 'Field Ops',
      designation: (input.designation ?? '').trim() || 'Field Staff',
      assignedZone: (input.assignedZone ?? '').trim() || 'General Zone',
      hourlyRate: normalizeHourlyRate(input.hourlyRate),
      status: requireOtp ? 'pending_verification' : 'active',
      activeSessionId: null,
      createdAt: now,
      updatedAt: now,
    };

    writeJson(KEYS.employees, [employee, ...all]);
    const creds = loadCredentials();
    writeJson(KEYS.credentials, [
      {
        tenantId,
        userId: uid,
        role: 'employee',
        displayName: employee.fullName,
        email: employee.email,
        employeeId: id,
        employeeCode: code,
        phoneNumber: phone,
        passwordHash: previewHash(password),
      },
      ...creds,
    ]);

    bumpUsage(tenantId, {
      employeeCount: 1,
      estimatedFirestoreWrites: 3,
      estimatedFunctionCalls: 1,
    });
    appendAudit({
      tenantId,
      ...currentActor(),
      action: 'EMPLOYEE_CREATED',
      targetType: 'employee',
      targetId: id,
      summary: `Created ${code} (${employee.fullName})`,
    });
    return employee;
  }

  async updateEmployee(
    tenantId: string,
    id: string,
    input: UpdateEmployeeInput
  ): Promise<Employee> {
    const all = loadEmployees();
    const idx = all.findIndex((e) => e.tenantId === tenantId && e.id === id);
    if (idx === -1) throw new Error('Employee not found.');

    const current = all[idx];
    const updated: Employee = {
      ...current,
      fullName: input.fullName !== undefined ? input.fullName.trim() : current.fullName,
      email: input.email !== undefined ? normalizeEmail(input.email) : current.email,
      phoneNumber:
        input.phoneNumber !== undefined ? normalizePhone(input.phoneNumber) : current.phoneNumber,
      department: input.department !== undefined ? input.department.trim() : current.department,
      designation:
        input.designation !== undefined ? input.designation.trim() : current.designation,
      assignedZone:
        input.assignedZone !== undefined ? input.assignedZone.trim() : current.assignedZone,
      hourlyRate: input.hourlyRate !== undefined ? normalizeHourlyRate(input.hourlyRate) : current.hourlyRate ?? 0,
      status: input.status ?? current.status,
      phoneVerified: input.phoneVerified ?? current.phoneVerified,
      updatedAt: new Date().toISOString(),
    };

    const next = [...all];
    next[idx] = updated;
    writeJson(KEYS.employees, next);
    bumpUsage(tenantId, { estimatedFirestoreWrites: 1 });
    return updated;
  }

  async deactivateEmployee(tenantId: string, id: string): Promise<Employee> {
    return this.updateEmployee(tenantId, id, { status: 'inactive' });
  }

  async reactivateEmployee(tenantId: string, id: string): Promise<Employee> {
    return this.updateEmployee(tenantId, id, { status: 'active' });
  }

  async resetEmployeePassword(
    tenantId: string,
    id: string,
    newPassword: string
  ): Promise<void> {
    const passError = validatePassword(newPassword);
    if (passError) throw new Error(passError);
    const creds = loadCredentials();
    const idx = creds.findIndex((c) => c.tenantId === tenantId && c.employeeId === id);
    if (idx === -1) throw new Error('Employee credentials not found.');
    const next = [...creds];
    next[idx] = { ...next[idx], passwordHash: previewHash(newPassword) };
    writeJson(KEYS.credentials, next);
    appendAudit({
      tenantId,
      ...currentActor(),
      action: 'EMPLOYEE_PASSWORD_RESET',
      targetType: 'employee',
      targetId: id,
      summary: `Reset password for ${next[idx].employeeCode ?? id}`,
    });
  }

  async deleteEmployee(tenantId: string, id: string): Promise<void> {
    const all = loadEmployees();
    const target = all.find((e) => e.tenantId === tenantId && e.id === id);
    if (!target) throw new Error('Employee not found.');
    writeJson(
      KEYS.employees,
      all.filter((e) => !(e.tenantId === tenantId && e.id === id))
    );
    const creds = loadCredentials().filter(
      (c) => !(c.tenantId === tenantId && c.employeeId === id)
    );
    writeJson(KEYS.credentials, creds);
    bumpUsage(tenantId, { estimatedFirestoreWrites: 2 });
    appendAudit({
      tenantId,
      ...currentActor(),
      action: 'EMPLOYEE_DELETED',
      targetType: 'employee',
      targetId: id,
      summary: `Deleted ${target.employeeCode} (${target.fullName})`,
    });
  }
}

export class LocalAttendanceRepository implements AttendanceRepository {
  async listLogs(tenantId: string, filter?: AttendanceFilter): Promise<AttendanceLog[]> {
    bumpUsage(tenantId, { estimatedFirestoreReads: 1 });
    return loadLogs()
      .filter((log) => {
        if (log.tenantId !== tenantId) return false;
        if (filter?.employeeId && log.employeeId !== filter.employeeId) return false;
        if (filter?.date && log.workDate !== filter.date) return false;
        if (filter?.dateFrom && log.workDate < filter.dateFrom) return false;
        if (filter?.dateTo && log.workDate > filter.dateTo) return false;
        if (
          filter?.sessionStatus &&
          filter.sessionStatus !== 'all' &&
          log.sessionStatus !== filter.sessionStatus
        ) {
          return false;
        }
        if (
          filter?.punctuality &&
          filter.punctuality !== 'all' &&
          log.punctuality !== filter.punctuality
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.checkInAt).getTime() - new Date(a.checkInAt).getTime());
  }

  async listDailySummaries(tenantId: string, yearMonth: string): Promise<DailySummary[]> {
    const employees = loadEmployees().filter((e) => e.tenantId === tenantId);
    const logs = loadLogs().filter(
      (l) => l.tenantId === tenantId && l.workDate.startsWith(yearMonth)
    );
    return Array.from(computeDailySummaries(tenantId, employees, logs).values());
  }

  async watchDay(tenantId: string, date: string, onChange: (logs: AttendanceLog[]) => void): Promise<() => void> {
    // Demo mode: another tab of the same browser writing attendance triggers a "storage" event.
    const push = () => onChange(loadLogs().filter((l) => l.tenantId === tenantId && l.workDate === date));
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEYS.attendance) push();
    };
    window.addEventListener('storage', onStorage);
    push();
    return () => window.removeEventListener('storage', onStorage);
  }

  async getOpenLogForEmployee(
    tenantId: string,
    employeeId: string
  ): Promise<AttendanceLog | null> {
    return (
      loadLogs().find(
        (l) => l.tenantId === tenantId && l.employeeId === employeeId && l.checkOutAt === null
      ) ?? null
    );
  }

  async getFullPhoto(_tenantId: string, photo: AttendancePhotoMeta): Promise<string> {
    return photo.watermarkPreviewUrl ?? photo.previewUrl;
  }

  async checkIn(input: CheckInInput): Promise<AttendanceLog> {
    const tenant = loadTenants().find((t) => t.id === input.tenantId);
    if (!tenant) throw new Error('Company tenant not found.');

    const geoValidation = validateGeoPoint(
      input.location,
      tenant.settings.maxGpsAccuracyMeters
    );
    if (!geoValidation.valid) {
      throw new Error(Object.values(geoValidation.errors)[0] ?? 'Invalid GPS fix.');
    }

    const employees = loadEmployees();
    const empIdx = employees.findIndex(
      (e) => e.tenantId === input.tenantId && e.id === input.employeeId
    );
    if (empIdx === -1) throw new Error('Employee not found.');
    const emp = employees[empIdx];
    if (emp.status !== 'active') throw new Error('Account is not active.');

    const open = await this.getOpenLogForEmployee(input.tenantId, input.employeeId);
    if (open) {
      throw new Error('Already checked in. Check out first.');
    }

    const nowIso = new Date().toISOString();
    const workDate = toTimezoneDateKey(nowIso, tenant.settings.timezone);
    const punctuality = evaluatePunctuality(
      nowIso,
      tenant.settings.lateCutoffMinutes,
      tenant.settings.timezone
    );
    const sessionId = genId('sess');

    const log: AttendanceLog = {
      id: sessionId,
      tenantId: input.tenantId,
      employeeId: emp.id,
      employeeUid: emp.uid ?? emp.id,
      employeeCode: emp.employeeCode,
      workDate,
      checkInAt: nowIso,
      checkOutAt: null,
      checkInClientAt: input.location.capturedAt,
      checkOutClientAt: null,
      checkInLocation: input.location,
      checkOutLocation: null,
      checkInPhoto: {
        storagePath: `tenants/${input.tenantId}/attendance/${emp.uid ?? emp.id}/${sessionId}/check_in_original.jpg`,
        previewUrl: input.photo.previewUrl,
        watermarkPath: input.photo.watermarkPreviewUrl
          ? `tenants/${input.tenantId}/attendance/${emp.uid ?? emp.id}/${sessionId}/check_in_watermark.jpg`
          : null,
        watermarkPreviewUrl: input.photo.watermarkPreviewUrl ?? null,
        sizeBytes: input.photo.sizeBytes,
        mimeType: input.photo.mimeType,
        capturedAt: input.photo.capturedAt,
      },
      checkOutPhoto: null,
      durationMinutes: null,
      sessionStatus: 'working',
      punctuality,
      notes: (input.notes ?? '').trim(),
      correctionCount: 0,
      updatedAt: nowIso,
    };

    writeJson(KEYS.attendance, [log, ...loadLogs()]);
    const nextEmps = [...employees];
    nextEmps[empIdx] = { ...emp, activeSessionId: sessionId, updatedAt: nowIso };
    writeJson(KEYS.employees, nextEmps);

    bumpUsage(input.tenantId, {
      attendanceRecordCount: 1,
      photoCount: 1,
      uploadCount: 1,
      estimatedStorageBytes: input.photo.sizeBytes,
      estimatedFirestoreWrites: 3,
      estimatedFunctionCalls: 1,
    });

    return log;
  }

  async checkOut(input: CheckOutInput): Promise<AttendanceLog> {
    const tenant = loadTenants().find((t) => t.id === input.tenantId);
    if (!tenant) throw new Error('Company tenant not found.');

    const geoValidation = validateGeoPoint(
      input.location,
      tenant.settings.maxGpsAccuracyMeters
    );
    if (!geoValidation.valid) {
      throw new Error(Object.values(geoValidation.errors)[0] ?? 'Invalid GPS fix.');
    }

    const logs = loadLogs();
    const idx = logs.findIndex(
      (l) =>
        l.tenantId === input.tenantId &&
        l.id === input.sessionId &&
        l.employeeId === input.employeeId
    );
    if (idx === -1) throw new Error('Active session not found.');
    const current = logs[idx];
    if (current.checkOutAt) throw new Error('Session already checked out.');

    const nowIso = new Date().toISOString();
    const durationMinutes = calculateDurationMinutes(current.checkInAt, nowIso);
    // IMPORTANT: Keep `current.punctuality` intact when checking out!
    const updated: AttendanceLog = {
      ...current,
      checkOutAt: nowIso,
      checkOutClientAt: input.location.capturedAt,
      checkOutLocation: input.location,
      checkOutPhoto: {
        storagePath: `tenants/${input.tenantId}/attendance/${current.employeeUid}/${current.id}/check_out_original.jpg`,
        previewUrl: input.photo.previewUrl,
        watermarkPath: input.photo.watermarkPreviewUrl
          ? `tenants/${input.tenantId}/attendance/${current.employeeUid}/${current.id}/check_out_watermark.jpg`
          : null,
        watermarkPreviewUrl: input.photo.watermarkPreviewUrl ?? null,
        sizeBytes: input.photo.sizeBytes,
        mimeType: input.photo.mimeType,
        capturedAt: input.photo.capturedAt,
      },
      durationMinutes,
      sessionStatus: 'completed',
      notes: input.notes?.trim()
        ? current.notes
          ? `${current.notes} | Out: ${input.notes.trim()}`
          : input.notes.trim()
        : current.notes,
      updatedAt: nowIso,
    };

    const nextLogs = [...logs];
    nextLogs[idx] = updated;
    writeJson(KEYS.attendance, nextLogs);

    const employees = loadEmployees().map((e) =>
      e.tenantId === input.tenantId && e.id === input.employeeId
        ? { ...e, activeSessionId: null, updatedAt: nowIso }
        : e
    );
    writeJson(KEYS.employees, employees);

    bumpUsage(input.tenantId, {
      photoCount: 1,
      uploadCount: 1,
      estimatedStorageBytes: input.photo.sizeBytes,
      estimatedFirestoreWrites: 3,
      estimatedFunctionCalls: 1,
    });

    return updated;
  }

  async correctAttendance(input: AttendanceCorrectionInput): Promise<AttendanceLog> {
    if (!input.reason.trim()) throw new Error('Correction reason is required.');
    const logs = loadLogs();
    const idx = logs.findIndex(
      (l) => l.tenantId === input.tenantId && l.id === input.sessionId
    );
    if (idx === -1) throw new Error('Attendance session not found.');

    const current = logs[idx];
    const checkInAt = input.checkInAt ?? current.checkInAt;
    const checkOutAt = input.checkOutAt !== undefined ? input.checkOutAt : current.checkOutAt;
    const durationMinutes =
      checkOutAt !== null ? calculateDurationMinutes(checkInAt, checkOutAt) : null;

    const updated: AttendanceLog = {
      ...current,
      checkInAt,
      checkOutAt,
      durationMinutes,
      sessionStatus:
        input.sessionStatus ?? (checkOutAt ? 'completed' : current.sessionStatus),
      punctuality: input.punctuality ?? current.punctuality,
      correctionCount: current.correctionCount + 1,
      notes: `${current.notes ? `${current.notes} | ` : ''}Admin edit: ${input.reason.trim()}`,
      updatedAt: new Date().toISOString(),
    };

    const next = [...logs];
    next[idx] = updated;
    writeJson(KEYS.attendance, next);
    appendAudit({
      tenantId: input.tenantId,
      ...currentActor(),
      action: 'ATTENDANCE_CORRECTED',
      targetType: 'attendance_session',
      targetId: current.id,
      summary: `Corrected ${current.employeeCode} (${current.workDate}): ${input.reason.trim()}`,
    });
    return updated;
  }
}

export const defaultAuthRepository: AuthRepository = new LocalAuthRepository();
export const defaultTenantRepository: TenantRepository = new LocalTenantRepository();
export const defaultEmployeeRepository: EmployeeRepository = new LocalEmployeeRepository();
export const defaultAttendanceRepository: AttendanceRepository = new LocalAttendanceRepository();
export const defaultPlatformRepository: PlatformRepository = new LocalPlatformRepository();
