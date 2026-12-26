import { beforeEach, describe, expect, it } from 'vitest';
import {
  calculateDistanceMeters,
  calculateDurationMinutes,
  computeDashboardMetrics,
  formatDuration,
  isLateCheckIn,
  toLocalDateKey,
} from '../geo';
import {
  normalizeEmail,
  normalizePhone,
  validateEmail,
  validateEmployeeInput,
  validateGeoPoint,
  validateOtp,
  validatePhone,
} from '../validation';
import {
  LocalAttendanceRepository,
  LocalAuthRepository,
  LocalEmployeeRepository,
} from '../../repositories/localStorageAdapter';
import { ADMIN_DEMO_EMAIL, ADMIN_DEMO_PHONE } from '../../repositories/seedData';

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

describe('domain validation', () => {
  it('validates and normalizes email and phone', () => {
    expect(normalizeEmail('  User@FieldTrack.APP ')).toBe('user@fieldtrack.app');
    expect(validateEmail('valid@example.com')).toBeNull();
    expect(validateEmail('bad-email')).not.toBeNull();

    expect(normalizePhone('98112 23344')).toBe('+9811223344');
    expect(validatePhone('+919811223344')).toBeNull();
    expect(validatePhone('123')).not.toBeNull();
  });

  it('validates 6-digit OTP code', () => {
    expect(validateOtp('482910')).toBeNull();
    expect(validateOtp('1234')).not.toBeNull();
    expect(validateOtp('abcdef')).not.toBeNull();
  });

  it('validates employee input fields', () => {
    const valid = validateEmployeeInput({
      fullName: 'Kiran Patel',
      email: 'kiran@fieldtrack.app',
      phoneNumber: '+919876543210',
      department: 'Field Service',
      designation: 'Technician',
      assignedZone: 'West Zone',
    });
    expect(valid.valid).toBe(true);

    const invalid = validateEmployeeInput({
      fullName: 'A',
      email: 'invalid',
      phoneNumber: '12',
      department: '',
      designation: '',
      assignedZone: '',
    });
    expect(invalid.valid).toBe(false);
    expect(Object.keys(invalid.errors)).toHaveLength(6);
  });

  it('validates GPS coordinates', () => {
    expect(
      validateGeoPoint({
        latitude: 28.6139,
        longitude: 77.209,
        accuracyMeters: 10,
        addressLabel: 'Delhi',
        capturedAt: new Date().toISOString(),
      }).valid
    ).toBe(true);

    expect(
      validateGeoPoint({
        latitude: 120,
        longitude: 77.209,
        accuracyMeters: -5,
        addressLabel: 'Invalid',
        capturedAt: new Date().toISOString(),
      }).valid
    ).toBe(false);
  });
});

describe('geo and attendance calculations', () => {
  it('computes duration, formatting, and distance', () => {
    expect(calculateDurationMinutes('2026-12-26T09:00:00Z', '2026-12-26T12:30:00Z')).toBe(210);
    expect(formatDuration(210)).toBe('3h 30m');
    expect(formatDuration(45)).toBe('45m');
    expect(formatDuration(null)).toBe('In progress');

    const meters = calculateDistanceMeters(28.6139, 77.209, 28.6139, 77.209);
    expect(meters).toBe(0);
  });

  it('detects late check-in after 09:30', () => {
    const onTime = new Date(2026, 11, 26, 9, 15, 0).toISOString();
    const late = new Date(2026, 11, 26, 9, 45, 0).toISOString();
    expect(isLateCheckIn(onTime)).toBe(false);
    expect(isLateCheckIn(late)).toBe(true);
  });

  it('computes dashboard metrics accurately', () => {
    const today = toLocalDateKey(new Date());
    const metrics = computeDashboardMetrics(
      [
        {
          id: 'e1',
          employeeCode: 'FT-1',
          fullName: 'One',
          email: 'one@test.com',
          phoneNumber: '+911111111111',
          department: 'Ops',
          designation: 'Tech',
          assignedZone: 'Z1',
          status: 'active',
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 'e2',
          employeeCode: 'FT-2',
          fullName: 'Two',
          email: 'two@test.com',
          phoneNumber: '+912222222222',
          department: 'Ops',
          designation: 'Tech',
          assignedZone: 'Z1',
          status: 'active',
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 'e3',
          employeeCode: 'FT-3',
          fullName: 'Three',
          email: 'three@test.com',
          phoneNumber: '+913333333333',
          department: 'Ops',
          designation: 'Tech',
          assignedZone: 'Z1',
          status: 'inactive',
          createdAt: '',
          updatedAt: '',
        },
      ],
      [
        {
          id: 'l1',
          employeeId: 'e1',
          workDate: today,
          checkInAt: new Date().toISOString(),
          checkOutAt: null,
          checkInLocation: {
            latitude: 28.6,
            longitude: 77.2,
            accuracyMeters: 10,
            addressLabel: 'HQ',
            capturedAt: new Date().toISOString(),
          },
          checkOutLocation: null,
          durationMinutes: null,
          status: 'late',
          notes: '',
        },
      ],
      today
    );

    expect(metrics.totalActiveEmployees).toBe(2);
    expect(metrics.checkedInToday).toBe(1);
    expect(metrics.lateToday).toBe(1);
    expect(metrics.absentToday).toBe(1);
  });
});

describe('local repositories QA flow', () => {
  beforeEach(() => {
    installMockLocalStorage();
  });

  it('supports employee create, duplicate rejection, update, and delete', async () => {
    const repo = new LocalEmployeeRepository();
    const initial = await repo.listEmployees();
    expect(initial.length).toBeGreaterThanOrEqual(4);

    const created = await repo.createEmployee({
      fullName: 'Devika Sharma',
      email: 'devika.sharma@fieldtrack.app',
      phoneNumber: '+919900112233',
      department: 'Field Service',
      designation: 'Inspector',
      assignedZone: 'North Zone — Jaipur',
    });
    expect(created.status).toBe('active');

    await expect(
      repo.createEmployee({
        fullName: 'Duplicate Email',
        email: 'devika.sharma@fieldtrack.app',
        phoneNumber: '+919900112244',
        department: 'Ops',
        designation: 'Tech',
        assignedZone: 'North Zone',
      })
    ).rejects.toThrow(/email/i);

    const updated = await repo.updateEmployee(created.id, { status: 'inactive' });
    expect(updated.status).toBe('inactive');

    await repo.deleteEmployee(created.id);
    expect(await repo.getEmployeeById(created.id)).toBeNull();
  });

  it('supports Google and Phone OTP authentication flows', async () => {
    const auth = new LocalAuthRepository();
    const admin = await auth.signInWithGoogle(ADMIN_DEMO_EMAIL);
    expect(admin.role).toBe('admin');

    await auth.signOut();
    expect(await auth.getCurrentUser()).toBeNull();

    const otp = await auth.requestPhoneOtp(ADMIN_DEMO_PHONE);
    const verified = await auth.verifyPhoneOtp(otp.verificationId, otp.demoCode);
    expect(verified.role).toBe('admin');
    expect(verified.provider).toBe('phone');

    await expect(auth.signInWithGoogle('unknown@example.com')).rejects.toThrow();
  });

  it('supports check-in and check-out lifecycle with duplicate check-in guard', async () => {
    const empRepo = new LocalEmployeeRepository();
    const attRepo = new LocalAttendanceRepository();
    const emp = await empRepo.createEmployee({
      fullName: 'Field Tester',
      email: 'tester@fieldtrack.app',
      phoneNumber: '+919988776655',
      department: 'QA',
      designation: 'Field Engineer',
      assignedZone: 'Test Zone',
    });

    const loc = {
      latitude: 19.07609,
      longitude: 72.87742,
      accuracyMeters: 12,
      addressLabel: 'Mumbai Test Site',
      capturedAt: new Date().toISOString(),
    };

    const opened = await attRepo.checkIn({ employeeId: emp.id, location: loc, notes: 'Start' });
    expect(opened.checkOutAt).toBeNull();

    await expect(
      attRepo.checkIn({ employeeId: emp.id, location: loc })
    ).rejects.toThrow(/already have an active check-in/i);

    const closed = await attRepo.checkOut({
      logId: opened.id,
      employeeId: emp.id,
      location: loc,
      notes: 'Done',
    });
    expect(closed.status).toBe('checked_out');
    expect(closed.durationMinutes).not.toBeNull();
  });
});
