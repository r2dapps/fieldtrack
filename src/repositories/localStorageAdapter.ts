import {
  calculateDurationMinutes,
  isLateCheckIn,
  toLocalDateKey,
} from '../domain/geo';
import type {
  AttendanceFilter,
  AttendanceLog,
  AuthUser,
  CheckInInput,
  CheckOutInput,
  CreateEmployeeInput,
  Employee,
  UpdateEmployeeInput,
} from '../domain/types';
import {
  normalizeEmail,
  normalizePhone,
  validateEmail,
  validateEmployeeInput,
  validateGeoPoint,
  validateOtp,
  validatePhone,
} from '../domain/validation';
import type {
  AttendanceRepository,
  AuthRepository,
  EmployeeRepository,
} from './contracts';
import {
  ADMIN_DEMO_EMAIL,
  ADMIN_DEMO_PHONE,
  createSeedAttendanceLogs,
  createSeedEmployees,
} from './seedData';

const STORAGE_KEYS = {
  auth: 'fieldtrack.auth.v1',
  employees: 'fieldtrack.employees.v1',
  attendance: 'fieldtrack.attendance.v1',
  pendingOtp: 'fieldtrack.otp.v1',
} as const;

interface PendingOtp {
  verificationId: string;
  phoneNumber: string;
  code: string;
  expiresAt: number;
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

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

function loadOrSeedEmployees(): Employee[] {
  const existing = readJson<Employee[] | null>(STORAGE_KEYS.employees, null);
  if (existing && Array.isArray(existing) && existing.length > 0) {
    return existing;
  }
  const seeded = createSeedEmployees();
  writeJson(STORAGE_KEYS.employees, seeded);
  return seeded;
}

function loadOrSeedLogs(): AttendanceLog[] {
  const existing = readJson<AttendanceLog[] | null>(STORAGE_KEYS.attendance, null);
  if (existing && Array.isArray(existing)) {
    return existing;
  }
  const seeded = createSeedAttendanceLogs();
  writeJson(STORAGE_KEYS.attendance, seeded);
  return seeded;
}

export class LocalEmployeeRepository implements EmployeeRepository {
  async listEmployees(): Promise<Employee[]> {
    const list = loadOrSeedEmployees();
    return [...list].sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  async getEmployeeById(id: string): Promise<Employee | null> {
    const list = loadOrSeedEmployees();
    return list.find((emp) => emp.id === id) ?? null;
  }

  async createEmployee(input: CreateEmployeeInput): Promise<Employee> {
    const validation = validateEmployeeInput(input);
    if (!validation.valid) {
      const firstError = Object.values(validation.errors)[0] ?? 'Invalid employee details.';
      throw new Error(firstError);
    }

    const list = loadOrSeedEmployees();
    const email = normalizeEmail(input.email);
    const phoneNumber = normalizePhone(input.phoneNumber);

    if (list.some((emp) => normalizeEmail(emp.email) === email)) {
      throw new Error('An employee with this email address already exists.');
    }
    if (list.some((emp) => normalizePhone(emp.phoneNumber) === phoneNumber)) {
      throw new Error('An employee with this phone number already exists.');
    }

    const nextSeq = list.length + 101;
    const now = new Date().toISOString();
    const newEmployee: Employee = {
      id: generateId('emp'),
      employeeCode: `FT-${nextSeq}`,
      fullName: input.fullName.trim(),
      email,
      phoneNumber,
      department: input.department.trim(),
      designation: input.designation.trim(),
      assignedZone: input.assignedZone.trim(),
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };

    writeJson(STORAGE_KEYS.employees, [newEmployee, ...list]);
    return newEmployee;
  }

  async updateEmployee(id: string, input: UpdateEmployeeInput): Promise<Employee> {
    const list = loadOrSeedEmployees();
    const index = list.findIndex((emp) => emp.id === id);
    if (index === -1) {
      throw new Error('Employee record not found.');
    }

    const current = list[index];
    const nextEmail = input.email !== undefined ? normalizeEmail(input.email) : current.email;
    const nextPhone =
      input.phoneNumber !== undefined ? normalizePhone(input.phoneNumber) : current.phoneNumber;

    const validation = validateEmployeeInput({
      fullName: input.fullName ?? current.fullName,
      email: nextEmail,
      phoneNumber: nextPhone,
      department: input.department ?? current.department,
      designation: input.designation ?? current.designation,
      assignedZone: input.assignedZone ?? current.assignedZone,
    });
    if (!validation.valid) {
      const firstError = Object.values(validation.errors)[0] ?? 'Invalid employee update.';
      throw new Error(firstError);
    }

    if (list.some((emp) => emp.id !== id && normalizeEmail(emp.email) === nextEmail)) {
      throw new Error('Another employee already uses this email address.');
    }
    if (list.some((emp) => emp.id !== id && normalizePhone(emp.phoneNumber) === nextPhone)) {
      throw new Error('Another employee already uses this phone number.');
    }

    const updated: Employee = {
      ...current,
      fullName: input.fullName !== undefined ? input.fullName.trim() : current.fullName,
      email: nextEmail,
      phoneNumber: nextPhone,
      department: input.department !== undefined ? input.department.trim() : current.department,
      designation: input.designation !== undefined ? input.designation.trim() : current.designation,
      assignedZone:
        input.assignedZone !== undefined ? input.assignedZone.trim() : current.assignedZone,
      status: input.status ?? current.status,
      updatedAt: new Date().toISOString(),
    };

    const nextList = [...list];
    nextList[index] = updated;
    writeJson(STORAGE_KEYS.employees, nextList);
    return updated;
  }

  async deleteEmployee(id: string): Promise<void> {
    const list = loadOrSeedEmployees();
    const exists = list.some((emp) => emp.id === id);
    if (!exists) {
      throw new Error('Employee record not found.');
    }
    writeJson(
      STORAGE_KEYS.employees,
      list.filter((emp) => emp.id !== id)
    );
  }
}

export class LocalAttendanceRepository implements AttendanceRepository {
  async listLogs(filter?: AttendanceFilter): Promise<AttendanceLog[]> {
    const logs = loadOrSeedLogs();
    return logs
      .filter((log) => {
        if (filter?.employeeId && log.employeeId !== filter.employeeId) return false;
        if (filter?.dateFrom && log.workDate < filter.dateFrom) return false;
        if (filter?.dateTo && log.workDate > filter.dateTo) return false;
        if (filter?.status && filter.status !== 'all' && log.status !== filter.status) return false;
        return true;
      })
      .sort((a, b) => new Date(b.checkInAt).getTime() - new Date(a.checkInAt).getTime());
  }

  async getOpenLogForEmployee(employeeId: string): Promise<AttendanceLog | null> {
    const logs = loadOrSeedLogs();
    return (
      logs.find((log) => log.employeeId === employeeId && log.checkOutAt === null) ?? null
    );
  }

  async checkIn(input: CheckInInput): Promise<AttendanceLog> {
    const geoValidation = validateGeoPoint(input.location);
    if (!geoValidation.valid) {
      const firstError = Object.values(geoValidation.errors)[0] ?? 'Invalid GPS coordinates.';
      throw new Error(firstError);
    }

    const employees = loadOrSeedEmployees();
    const employee = employees.find((emp) => emp.id === input.employeeId);
    if (!employee) {
      throw new Error('Employee profile not found.');
    }
    if (employee.status !== 'active') {
      throw new Error('Inactive employees cannot record attendance.');
    }

    const openLog = await this.getOpenLogForEmployee(input.employeeId);
    if (openLog) {
      throw new Error('You already have an active check-in. Check out before starting a new shift.');
    }

    const checkInAt = new Date().toISOString();
    const newLog: AttendanceLog = {
      id: generateId('log'),
      employeeId: input.employeeId,
      workDate: toLocalDateKey(checkInAt),
      checkInAt,
      checkOutAt: null,
      checkInLocation: input.location,
      checkOutLocation: null,
      durationMinutes: null,
      status: isLateCheckIn(checkInAt) ? 'late' : 'checked_in',
      notes: (input.notes ?? '').trim(),
    };

    const logs = loadOrSeedLogs();
    writeJson(STORAGE_KEYS.attendance, [newLog, ...logs]);
    return newLog;
  }

  async checkOut(input: CheckOutInput): Promise<AttendanceLog> {
    const geoValidation = validateGeoPoint(input.location);
    if (!geoValidation.valid) {
      const firstError = Object.values(geoValidation.errors)[0] ?? 'Invalid GPS coordinates.';
      throw new Error(firstError);
    }

    const logs = loadOrSeedLogs();
    const index = logs.findIndex(
      (log) => log.id === input.logId && log.employeeId === input.employeeId
    );
    if (index === -1) {
      throw new Error('Open attendance session not found.');
    }

    const current = logs[index];
    if (current.checkOutAt) {
      throw new Error('This attendance session is already checked out.');
    }

    const checkOutAt = new Date().toISOString();
    const updated: AttendanceLog = {
      ...current,
      checkOutAt,
      checkOutLocation: input.location,
      durationMinutes: calculateDurationMinutes(current.checkInAt, checkOutAt),
      status: 'checked_out',
      notes: input.notes?.trim()
        ? current.notes
          ? `${current.notes} | Out: ${input.notes.trim()}`
          : input.notes.trim()
        : current.notes,
    };

    const nextLogs = [...logs];
    nextLogs[index] = updated;
    writeJson(STORAGE_KEYS.attendance, nextLogs);
    return updated;
  }
}

export class LocalAuthRepository implements AuthRepository {
  async getCurrentUser(): Promise<AuthUser | null> {
    return readJson<AuthUser | null>(STORAGE_KEYS.auth, null);
  }

  async signInWithGoogle(email: string): Promise<AuthUser> {
    const emailError = validateEmail(email);
    if (emailError) {
      throw new Error(emailError);
    }

    const normalized = normalizeEmail(email);
    if (normalized === ADMIN_DEMO_EMAIL) {
      const adminUser: AuthUser = {
        id: 'admin-1',
        role: 'admin',
        displayName: 'Operations Admin',
        email: normalized,
        phoneNumber: ADMIN_DEMO_PHONE,
        provider: 'google',
        employeeId: null,
      };
      writeJson(STORAGE_KEYS.auth, adminUser);
      return adminUser;
    }

    const employees = loadOrSeedEmployees();
    const matched = employees.find((emp) => normalizeEmail(emp.email) === normalized);
    if (!matched) {
      throw new Error('No employee account matches this Gmail address.');
    }
    if (matched.status !== 'active') {
      throw new Error('This employee account is inactive. Contact your administrator.');
    }

    const employeeUser: AuthUser = {
      id: `user-${matched.id}`,
      role: 'employee',
      displayName: matched.fullName,
      email: matched.email,
      phoneNumber: matched.phoneNumber,
      provider: 'google',
      employeeId: matched.id,
    };
    writeJson(STORAGE_KEYS.auth, employeeUser);
    return employeeUser;
  }

  async requestPhoneOtp(
    phoneNumber: string
  ): Promise<{ verificationId: string; demoCode: string }> {
    const phoneError = validatePhone(phoneNumber);
    if (phoneError) {
      throw new Error(phoneError);
    }

    const normalized = normalizePhone(phoneNumber);
    const employees = loadOrSeedEmployees();
    const isAdmin = normalized === normalizePhone(ADMIN_DEMO_PHONE);
    const matched = employees.find((emp) => normalizePhone(emp.phoneNumber) === normalized);

    if (!isAdmin && !matched) {
      throw new Error('No admin or employee account matches this phone number.');
    }
    if (matched && matched.status !== 'active') {
      throw new Error('This employee account is inactive. Contact your administrator.');
    }

    const pending: PendingOtp = {
      verificationId: generateId('otp'),
      phoneNumber: normalized,
      code: '482910',
      expiresAt: Date.now() + 5 * 60 * 1000,
    };
    writeJson(STORAGE_KEYS.pendingOtp, pending);
    return { verificationId: pending.verificationId, demoCode: pending.code };
  }

  async verifyPhoneOtp(verificationId: string, code: string): Promise<AuthUser> {
    const otpError = validateOtp(code);
    if (otpError) {
      throw new Error(otpError);
    }

    const pending = readJson<PendingOtp | null>(STORAGE_KEYS.pendingOtp, null);
    if (!pending || pending.verificationId !== verificationId) {
      throw new Error('Verification session expired. Request a new OTP code.');
    }
    if (Date.now() > pending.expiresAt) {
      window.localStorage.removeItem(STORAGE_KEYS.pendingOtp);
      throw new Error('OTP code expired. Request a new code.');
    }
    if (code.trim() !== pending.code) {
      throw new Error('Incorrect OTP code. Please try again.');
    }

    window.localStorage.removeItem(STORAGE_KEYS.pendingOtp);

    if (pending.phoneNumber === normalizePhone(ADMIN_DEMO_PHONE)) {
      const adminUser: AuthUser = {
        id: 'admin-1',
        role: 'admin',
        displayName: 'Operations Admin',
        email: ADMIN_DEMO_EMAIL,
        phoneNumber: ADMIN_DEMO_PHONE,
        provider: 'phone',
        employeeId: null,
      };
      writeJson(STORAGE_KEYS.auth, adminUser);
      return adminUser;
    }

    const employees = loadOrSeedEmployees();
    const matched = employees.find(
      (emp) => normalizePhone(emp.phoneNumber) === pending.phoneNumber
    );
    if (!matched) {
      throw new Error('Employee profile not found.');
    }

    const employeeUser: AuthUser = {
      id: `user-${matched.id}`,
      role: 'employee',
      displayName: matched.fullName,
      email: matched.email,
      phoneNumber: matched.phoneNumber,
      provider: 'phone',
      employeeId: matched.id,
    };
    writeJson(STORAGE_KEYS.auth, employeeUser);
    return employeeUser;
  }

  async signOut(): Promise<void> {
    window.localStorage.removeItem(STORAGE_KEYS.auth);
  }
}

export const defaultAuthRepository: AuthRepository = new LocalAuthRepository();
export const defaultEmployeeRepository: EmployeeRepository = new LocalEmployeeRepository();
export const defaultAttendanceRepository: AttendanceRepository = new LocalAttendanceRepository();
