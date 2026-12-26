import { beforeEach, describe, expect, it } from 'vitest';
import {
  calculateDurationMinutes,
  computeDailySummaries,
  computeMonthlyMinutes,
  evaluatePunctuality,
  formatBytes,
  formatDuration,
  getMonthGridDays,
  toTimezoneDateKey,
} from '../geo';
import {
  validateCompanyRegistration,
  validateEmployeeInput,
  validateGeoPoint,
  validateHexColor,
  validateOtp,
} from '../validation';
import {
  LocalAttendanceRepository,
  LocalAuthRepository,
  LocalEmployeeRepository,
  LocalTenantRepository,
} from '../../repositories/localStorageAdapter';
import {
  ADMIN_DEMO_EMAIL,
  ADMIN_DEMO_PASSWORD,
  DEFAULT_COMPANY_CODE,
  DEFAULT_TENANT_ID,
  EMPLOYEE_DEMO_CODE,
  EMPLOYEE_DEMO_PASSWORD,
  EMPLOYEE_DEMO_PHONE,
} from '../../repositories/seedData';
import type { CapturedPhotoPayload } from '../types';

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: mockStorage },
    configurable: true,
    writable: true,
  });
}

function makeFakePhoto(): CapturedPhotoPayload {
  return {
    originalBlob: new Blob(['jpeg-bytes'], { type: 'image/jpeg' }),
    previewUrl: 'data:image/jpeg;base64,ZmFrZQ==',
    sizeBytes: 120_000,
    mimeType: 'image/jpeg',
    capturedAt: new Date().toISOString(),
  };
}

describe('domain validation & working hours', () => {
  it('validates registration, employee input, OTP, hex colors, and GPS limits', () => {
    expect(
      validateCompanyRegistration({
        companyName: 'Acme Field',
        adminName: 'Ravi',
        email: 'ravi@acme.com',
        password: 'strongpassword',
      }).valid
    ).toBe(true);

    expect(
      validateEmployeeInput({
        fullName: 'Kiran',
        phoneNumber: '+919876543210',
        password: 'password123',
      }).valid
    ).toBe(true);

    expect(validateOtp('482910')).toBeNull();
    expect(validateOtp('12')).not.toBeNull();
    expect(validateHexColor('#2563eb')).toBeNull();
    expect(validateHexColor('blue')).not.toBeNull();

    expect(
      validateGeoPoint(
        {
          latitude: 28.6139,
          longitude: 77.209,
          accuracyMeters: 250,
          addressLabel: 'Far',
          capturedAt: new Date().toISOString(),
        },
        150
      ).valid
    ).toBe(false);
  });

  it('computes duration, bytes, timezone punctuality, and calendar grid', () => {
    expect(calculateDurationMinutes('2026-12-26T09:00:00Z', '2026-12-26T12:30:00Z')).toBe(210);
    expect(formatDuration(210)).toBe('3h 30m');
    expect(formatDuration(null)).toBe('Working');
    expect(formatBytes(1024 * 1024)).toBe('1.00 MB');

    // 04:15 UTC = 09:45 IST (late past 09:30 IST = 570 min)
    expect(evaluatePunctuality('2026-12-26T04:15:00Z', 570, 'Asia/Kolkata')).toBe('late');
    // 03:45 UTC = 09:15 IST (on_time)
    expect(evaluatePunctuality('2026-12-26T03:45:00Z', 570, 'Asia/Kolkata')).toBe('on_time');

    const grid = getMonthGridDays(2026, 11);
    expect(grid).toHaveLength(42);
    expect(grid.some((c) => c.dateKey === '2026-12-26' && c.inCurrentMonth)).toBe(true);
  });
});

describe('multi-tenant SaaS & attendance QA flows', () => {
  beforeEach(() => {
    installMockLocalStorage();
  });

  it('isolates Company A and Company B data completely', async () => {
    const auth = new LocalAuthRepository();
    const empRepo = new LocalEmployeeRepository();
    const attRepo = new LocalAttendanceRepository();
    const tenantRepo = new LocalTenantRepository();

    const { user: ownerB, tenant: tenantB } = await auth.registerCompany({
      companyName: 'Beta Services',
      adminName: 'Beta Owner',
      email: 'owner@beta.com',
      password: 'password123',
    });

    const empB = await empRepo.createEmployee(tenantB.id, {
      employeeCode: 'BT-001',
      fullName: 'Beta Worker',
      phoneNumber: '+919900001111',
      password: 'password123',
    });

    // Tenant A cannot see Tenant B employees
    const listA = await empRepo.listEmployees(DEFAULT_TENANT_ID);
    expect(listA.some((e) => e.id === empB.id)).toBe(false);
    expect(await empRepo.getEmployeeById(DEFAULT_TENANT_ID, empB.id)).toBeNull();

    // Resetting Tenant A attendance must NOT touch Tenant B
    await attRepo.checkIn({
      tenantId: tenantB.id,
      employeeId: empB.id,
      location: {
        latitude: 19.076,
        longitude: 72.877,
        accuracyMeters: 15,
        addressLabel: 'Mumbai',
        capturedAt: new Date().toISOString(),
      },
      photo: makeFakePhoto(),
    });

    await tenantRepo.resetAttendanceData(DEFAULT_TENANT_ID);
    const logsB = await attRepo.listLogs(tenantB.id);
    expect(logsB).toHaveLength(1);
    expect(ownerB.tenantId).toBe(tenantB.id);
  });

  it('supports Admin login, Employee ID login, and Mobile login resolving to same employee', async () => {
    const auth = new LocalAuthRepository();
    const admin = await auth.signInAdmin(ADMIN_DEMO_EMAIL, ADMIN_DEMO_PASSWORD);
    expect(admin.role).toBe('owner');

    const byCode = await auth.signInEmployee(
      DEFAULT_COMPANY_CODE,
      EMPLOYEE_DEMO_CODE,
      EMPLOYEE_DEMO_PASSWORD
    );
    const byPhone = await auth.signInEmployee(
      DEFAULT_COMPANY_CODE,
      EMPLOYEE_DEMO_PHONE,
      EMPLOYEE_DEMO_PASSWORD
    );
    expect(byCode.employeeId).toBe(byPhone.employeeId);

    // Wrong company code must fail
    await expect(
      auth.signInEmployee('WRONG-99', EMPLOYEE_DEMO_CODE, EMPLOYEE_DEMO_PASSWORD)
    ).rejects.toThrow();
    await expect(
      auth.signInEmployee(DEFAULT_COMPANY_CODE, EMPLOYEE_DEMO_CODE, 'wrongpass')
    ).rejects.toThrow();
  });

  it('handles OTP verification flow and rejects bad OTP or cooldown abuse', async () => {
    const auth = new LocalAuthRepository();
    const otp = await auth.requestPhoneOtp('+919844556677');
    await expect(auth.requestPhoneOtp('+919844556677')).rejects.toThrow(/wait/i);
    await expect(auth.verifyPhoneOtp(otp.verificationId, '000000')).rejects.toThrow(/incorrect/i);

    const verified = await auth.verifyPhoneOtp(otp.verificationId, otp.demoCode!);
    expect(verified.phoneVerified).toBe(true);
    expect(verified.status).toBe('active');
  });

  it('blocks deactivated employee login and supports white-label branding updates', async () => {
    const auth = new LocalAuthRepository();
    const empRepo = new LocalEmployeeRepository();
    const tenantRepo = new LocalTenantRepository();

    await empRepo.deactivateEmployee(DEFAULT_TENANT_ID, 'emp-103');
    await expect(
      auth.signInEmployee(DEFAULT_COMPANY_CODE, 'FT-103', EMPLOYEE_DEMO_PASSWORD)
    ).rejects.toThrow(/deactivated/i);

    await empRepo.reactivateEmployee(DEFAULT_TENANT_ID, 'emp-103');
    await empRepo.resetEmployeePassword(DEFAULT_TENANT_ID, 'emp-103', 'NewPass#123');
    const signedIn = await auth.signInEmployee(DEFAULT_COMPANY_CODE, 'FT-103', 'NewPass#123');
    expect(signedIn.employeeCode).toBe('FT-103');

    const updated = await tenantRepo.updateBranding(DEFAULT_TENANT_ID, {
      appDisplayName: 'AcmeTrack',
      primaryColor: '#0f766e',
    });
    expect(updated.branding.appDisplayName).toBe('AcmeTrack');
  });

  it('preserves late punctuality after checkout and enforces single active session', async () => {
    const auth = new LocalAuthRepository();
    const empRepo = new LocalEmployeeRepository();
    const attRepo = new LocalAttendanceRepository();

    const { tenant } = await auth.registerCompany({
      companyName: 'Punctuality Corp',
      adminName: 'Admin',
      email: 'admin@pcorp.com',
      password: 'password123',
    });
    // Force cutoff to 0 so any check-in is marked late
    await new LocalTenantRepository().updateSettings(tenant.id, { lateCutoffMinutes: -1 });

    const emp = await empRepo.createEmployee(tenant.id, {
      employeeCode: 'PC-1',
      fullName: 'Late Tester',
      phoneNumber: '+919911223344',
      password: 'password123',
    });

    const loc = {
      latitude: 28.6139,
      longitude: 77.209,
      accuracyMeters: 12,
      addressLabel: 'Site A',
      capturedAt: new Date().toISOString(),
    };

    const opened = await attRepo.checkIn({
      tenantId: tenant.id,
      employeeId: emp.id,
      location: loc,
      photo: makeFakePhoto(),
    });
    expect(opened.sessionStatus).toBe('working');
    expect(opened.punctuality).toBe('late');

    await expect(
      attRepo.checkIn({
        tenantId: tenant.id,
        employeeId: emp.id,
        location: loc,
        photo: makeFakePhoto(),
      })
    ).rejects.toThrow(/already checked in/i);

    const closed = await attRepo.checkOut({
      tenantId: tenant.id,
      sessionId: opened.id,
      employeeId: emp.id,
      location: loc,
      photo: makeFakePhoto(),
    });
    expect(closed.sessionStatus).toBe('completed');
    expect(closed.punctuality).toBe('late'); // MUST remain late!

    const ym = toTimezoneDateKey(new Date()).slice(0, 7);
    const summaries = computeDailySummaries(tenant.id, [emp], [closed]);
    expect(summaries.get(closed.workDate)?.completedCount).toBe(1);
    expect(summaries.get(closed.workDate)?.lateCount).toBe(1);
    expect(computeMonthlyMinutes([closed], ym, emp.id)).toBe(closed.durationMinutes);

    // Admin correction adds audit record
    const corrected = await attRepo.correctAttendance({
      tenantId: tenant.id,
      sessionId: closed.id,
      punctuality: 'on_time',
      reason: 'Approved shift adjustment',
    });
    expect(corrected.punctuality).toBe('on_time');
    expect(corrected.correctionCount).toBe(1);
  });
});
