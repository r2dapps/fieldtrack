import { DEFAULT_TIMEZONE, toTimezoneDateKey } from '../domain/geo';
import type {
  AttendanceLog,
  AuditLogEntry,
  Employee,
  Tenant,
  TenantUsage,
} from '../domain/types';

export const DEFAULT_TENANT_ID = 'tenant-demo-1';
export const DEFAULT_COMPANY_CODE = 'DEMO-01';
export const ADMIN_DEMO_EMAIL = 'admin@fieldtrack.app';
export const ADMIN_DEMO_PASSWORD = 'password123';
export const EMPLOYEE_DEMO_CODE = 'FT-101';
export const EMPLOYEE_DEMO_PHONE = '+919811223344';
export const EMPLOYEE_DEMO_PASSWORD = 'password123';

function isoAt(daysAgo: number, hour: number, minute: number): string {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

export function createSeedTenants(): Tenant[] {
  const now = isoAt(30, 9, 0);
  return [
    {
      id: DEFAULT_TENANT_ID,
      companyCode: DEFAULT_COMPANY_CODE,
      ownerUid: 'admin-demo-1',
      branding: {
        appDisplayName: 'FieldTrack',
        companyName: 'FieldTrack Demo Ops',
        logoUrl: null,
        primaryColor: '#2563eb',
        secondaryColor: '#0f172a',
      },
      settings: {
        timezone: DEFAULT_TIMEZONE,
        lateCutoffMinutes: 570, // 09:30
        maxGpsAccuracyMeters: 150,
        requirePhoneOtpVerification: false,
        requirePhotoWatermark: true,
        autoFlagIncompleteAfterHours: 16,
        retentionDays: 365,
      },
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function createSeedEmployees(): Employee[] {
  const created = isoAt(45, 9, 0);
  return [
    {
      id: 'emp-101',
      tenantId: DEFAULT_TENANT_ID,
      uid: 'uid-emp-101',
      employeeCode: 'FT-101',
      fullName: 'Aarav Mehta',
      email: 'aarav.mehta@fieldtrack.app',
      phoneNumber: '+919811223344',
      phoneVerified: true,
      department: 'Field Service',
      designation: 'Senior Technician',
      assignedZone: 'North Zone — Delhi NCR',
      hourlyRate: 150,
      status: 'active',
      activeSessionId: 'log-1001',
      createdAt: created,
      updatedAt: created,
    },
    {
      id: 'emp-102',
      tenantId: DEFAULT_TENANT_ID,
      uid: 'uid-emp-102',
      employeeCode: 'FT-102',
      fullName: 'Priya Nair',
      email: 'priya.nair@fieldtrack.app',
      phoneNumber: '+919822334455',
      phoneVerified: true,
      department: 'Sales Operations',
      designation: 'Territory Executive',
      assignedZone: 'West Zone — Mumbai',
      hourlyRate: 120,
      status: 'active',
      activeSessionId: 'log-1002',
      createdAt: created,
      updatedAt: created,
    },
    {
      id: 'emp-103',
      tenantId: DEFAULT_TENANT_ID,
      uid: 'uid-emp-103',
      employeeCode: 'FT-103',
      fullName: 'Rohan Kulkarni',
      email: 'rohan.kulkarni@fieldtrack.app',
      phoneNumber: '+919833445566',
      phoneVerified: true,
      department: 'Infrastructure',
      designation: 'Site Engineer',
      assignedZone: 'West Zone — Pune',
      hourlyRate: 120,
      status: 'active',
      activeSessionId: null,
      createdAt: created,
      updatedAt: created,
    },
    {
      id: 'emp-104',
      tenantId: DEFAULT_TENANT_ID,
      uid: 'uid-emp-104',
      employeeCode: 'FT-104',
      fullName: 'Sneha Reddy',
      email: 'sneha.reddy@fieldtrack.app',
      phoneNumber: '+919844556677',
      phoneVerified: true,
      department: 'Field Service',
      designation: 'Maintenance Specialist',
      assignedZone: 'South Zone — Hyderabad',
      hourlyRate: 100,
      status: 'active',
      activeSessionId: null,
      createdAt: created,
      updatedAt: created,
    },
    {
      id: 'emp-105',
      tenantId: DEFAULT_TENANT_ID,
      uid: 'uid-emp-105',
      employeeCode: 'FT-105',
      fullName: 'Vikram Singh',
      email: 'vikram.singh@fieldtrack.app',
      phoneNumber: '+919855667788',
      phoneVerified: true,
      department: 'Logistics',
      designation: 'Route Coordinator',
      assignedZone: 'South Zone — Bengaluru',
      hourlyRate: 90,
      status: 'inactive',
      activeSessionId: null,
      createdAt: created,
      updatedAt: isoAt(6, 17, 15),
    },
  ];
}

export function createSeedAttendanceLogs(): AttendanceLog[] {
  const today = toTimezoneDateKey(new Date(), DEFAULT_TIMEZONE);
  const d1 = toTimezoneDateKey(isoAt(1, 9, 0), DEFAULT_TIMEZONE);
  const d2 = toTimezoneDateKey(isoAt(2, 9, 0), DEFAULT_TIMEZONE);
  const d3 = toTimezoneDateKey(isoAt(3, 9, 0), DEFAULT_TIMEZONE);

  return [
    {
      id: 'log-1001',
      tenantId: DEFAULT_TENANT_ID,
      employeeId: 'emp-101',
      employeeUid: 'uid-emp-101',
      employeeCode: 'FT-101',
      workDate: today,
      checkInAt: isoAt(0, 9, 12),
      checkOutAt: null,
      checkInClientAt: isoAt(0, 9, 12),
      checkOutClientAt: null,
      checkInLocation: {
        latitude: 28.61394,
        longitude: 77.20902,
        accuracyMeters: 12,
        addressLabel: 'Connaught Place, New Delhi',
        capturedAt: isoAt(0, 9, 12),
      },
      checkOutLocation: null,
      checkInPhoto: null,
      checkOutPhoto: null,
      durationMinutes: null,
      sessionStatus: 'working',
      punctuality: 'on_time',
      notes: 'Morning site inspection.',
      correctionCount: 0,
      updatedAt: isoAt(0, 9, 12),
    },
    {
      id: 'log-1002',
      tenantId: DEFAULT_TENANT_ID,
      employeeId: 'emp-102',
      employeeUid: 'uid-emp-102',
      employeeCode: 'FT-102',
      workDate: today,
      checkInAt: isoAt(0, 9, 48),
      checkOutAt: null,
      checkInClientAt: isoAt(0, 9, 48),
      checkOutClientAt: null,
      checkInLocation: {
        latitude: 19.07609,
        longitude: 72.87742,
        accuracyMeters: 18,
        addressLabel: 'Bandra Kurla Complex, Mumbai',
        capturedAt: isoAt(0, 9, 48),
      },
      checkOutLocation: null,
      checkInPhoto: null,
      checkOutPhoto: null,
      durationMinutes: null,
      sessionStatus: 'working',
      punctuality: 'late',
      notes: 'Traffic delay.',
      correctionCount: 0,
      updatedAt: isoAt(0, 9, 48),
    },
    {
      id: 'log-1003',
      tenantId: DEFAULT_TENANT_ID,
      employeeId: 'emp-103',
      employeeUid: 'uid-emp-103',
      employeeCode: 'FT-103',
      workDate: today,
      checkInAt: isoAt(0, 8, 55),
      checkOutAt: isoAt(0, 12, 10),
      checkInClientAt: isoAt(0, 8, 55),
      checkOutClientAt: isoAt(0, 12, 10),
      checkInLocation: {
        latitude: 18.52043,
        longitude: 73.85674,
        accuracyMeters: 9,
        addressLabel: 'Hinjawadi Phase 2, Pune',
        capturedAt: isoAt(0, 8, 55),
      },
      checkOutLocation: {
        latitude: 18.53142,
        longitude: 73.84461,
        accuracyMeters: 11,
        addressLabel: 'Baner Tech Park, Pune',
        capturedAt: isoAt(0, 12, 10),
      },
      checkInPhoto: null,
      checkOutPhoto: null,
      durationMinutes: 195,
      sessionStatus: 'completed',
      punctuality: 'on_time',
      notes: 'Completed tower calibration.',
      correctionCount: 0,
      updatedAt: isoAt(0, 12, 10),
    },
    {
      id: 'log-1004',
      tenantId: DEFAULT_TENANT_ID,
      employeeId: 'emp-101',
      employeeUid: 'uid-emp-101',
      employeeCode: 'FT-101',
      workDate: d1,
      checkInAt: isoAt(1, 9, 5),
      checkOutAt: isoAt(1, 18, 2),
      checkInClientAt: isoAt(1, 9, 5),
      checkOutClientAt: isoAt(1, 18, 2),
      checkInLocation: {
        latitude: 28.53552,
        longitude: 77.39103,
        accuracyMeters: 14,
        addressLabel: 'Sector 62, Noida',
        capturedAt: isoAt(1, 9, 5),
      },
      checkOutLocation: {
        latitude: 28.54945,
        longitude: 77.20013,
        accuracyMeters: 16,
        addressLabel: 'Hauz Khas, New Delhi',
        capturedAt: isoAt(1, 18, 2),
      },
      checkInPhoto: null,
      checkOutPhoto: null,
      durationMinutes: 537,
      sessionStatus: 'completed',
      punctuality: 'on_time',
      notes: 'Resolved 4 tickets.',
      correctionCount: 0,
      updatedAt: isoAt(1, 18, 2),
    },
    {
      id: 'log-1005',
      tenantId: DEFAULT_TENANT_ID,
      employeeId: 'emp-103',
      employeeUid: 'uid-emp-103',
      employeeCode: 'FT-103',
      workDate: d2,
      checkInAt: isoAt(2, 9, 44),
      checkOutAt: isoAt(2, 18, 15),
      checkInClientAt: isoAt(2, 9, 44),
      checkOutClientAt: isoAt(2, 18, 15),
      checkInLocation: {
        latitude: 18.50741,
        longitude: 73.80774,
        accuracyMeters: 19,
        addressLabel: 'Kothrud Depot, Pune',
        capturedAt: isoAt(2, 9, 44),
      },
      checkOutLocation: {
        latitude: 18.52043,
        longitude: 73.85674,
        accuracyMeters: 11,
        addressLabel: 'Shivajinagar Hub, Pune',
        capturedAt: isoAt(2, 18, 15),
      },
      checkInPhoto: null,
      checkOutPhoto: null,
      durationMinutes: 511,
      sessionStatus: 'completed',
      punctuality: 'late',
      notes: 'Hardware delivery held at gate.',
      correctionCount: 0,
      updatedAt: isoAt(2, 18, 15),
    },
    {
      id: 'log-1006',
      tenantId: DEFAULT_TENANT_ID,
      employeeId: 'emp-102',
      employeeUid: 'uid-emp-102',
      employeeCode: 'FT-102',
      workDate: d3,
      checkInAt: isoAt(3, 9, 10),
      checkOutAt: null,
      checkInClientAt: isoAt(3, 9, 10),
      checkOutClientAt: null,
      checkInLocation: {
        latitude: 19.11364,
        longitude: 72.86973,
        accuracyMeters: 10,
        addressLabel: 'Andheri East, Mumbai',
        capturedAt: isoAt(3, 9, 10),
      },
      checkOutLocation: null,
      checkInPhoto: null,
      checkOutPhoto: null,
      durationMinutes: null,
      sessionStatus: 'incomplete',
      punctuality: 'on_time',
      notes: 'Forgot to check out.',
      correctionCount: 0,
      updatedAt: isoAt(3, 9, 10),
    },
  ];
}

export function createSeedUsage(tenantId: string = DEFAULT_TENANT_ID): TenantUsage {
  return {
    tenantId,
    employeeCount: 5,
    attendanceRecordCount: 6,
    photoCount: 0,
    estimatedStorageBytes: 0,
    uploadCount: 0,
    uploadFailureCount: 0,
    estimatedFirestoreReads: 42,
    estimatedFirestoreWrites: 18,
    estimatedFunctionCalls: 12,
    estimatedStorageDownloads: 0,
    lastUpdatedAt: new Date().toISOString(),
  };
}

export function createSeedAuditLogs(tenantId: string = DEFAULT_TENANT_ID): AuditLogEntry[] {
  return [
    {
      id: 'audit-1',
      tenantId,
      actorUid: 'admin-demo-1',
      actorRole: 'owner',
      action: 'TENANT_INITIALIZED',
      targetType: 'tenant',
      targetId: tenantId,
      summary: 'Initialized company workspace.',
      createdAt: isoAt(30, 9, 0),
    },
  ];
}
