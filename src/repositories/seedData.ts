import { toLocalDateKey } from '../domain/geo';
import type { AttendanceLog, Employee } from '../domain/types';

export const ADMIN_DEMO_EMAIL = 'admin@fieldtrack.app';
export const ADMIN_DEMO_PHONE = '+919800000001';

function isoAt(daysAgo: number, hour: number, minute: number): string {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

export function createSeedEmployees(): Employee[] {
  const created = isoAt(45, 9, 0);
  return [
    {
      id: 'emp-101',
      employeeCode: 'FT-101',
      fullName: 'Aarav Mehta',
      email: 'aarav.mehta@fieldtrack.app',
      phoneNumber: '+919811223344',
      department: 'Field Service',
      designation: 'Senior Technician',
      assignedZone: 'North Zone — Delhi NCR',
      status: 'active',
      createdAt: created,
      updatedAt: created,
    },
    {
      id: 'emp-102',
      employeeCode: 'FT-102',
      fullName: 'Priya Nair',
      email: 'priya.nair@fieldtrack.app',
      phoneNumber: '+919822334455',
      department: 'Sales Operations',
      designation: 'Territory Executive',
      assignedZone: 'West Zone — Mumbai',
      status: 'active',
      createdAt: created,
      updatedAt: created,
    },
    {
      id: 'emp-103',
      employeeCode: 'FT-103',
      fullName: 'Rohan Kulkarni',
      email: 'rohan.kulkarni@fieldtrack.app',
      phoneNumber: '+919833445566',
      department: 'Infrastructure',
      designation: 'Site Engineer',
      assignedZone: 'West Zone — Pune',
      status: 'active',
      createdAt: created,
      updatedAt: created,
    },
    {
      id: 'emp-104',
      employeeCode: 'FT-104',
      fullName: 'Sneha Reddy',
      email: 'sneha.reddy@fieldtrack.app',
      phoneNumber: '+919844556677',
      department: 'Field Service',
      designation: 'Maintenance Specialist',
      assignedZone: 'South Zone — Hyderabad',
      status: 'active',
      createdAt: created,
      updatedAt: created,
    },
    {
      id: 'emp-105',
      employeeCode: 'FT-105',
      fullName: 'Vikram Singh',
      email: 'vikram.singh@fieldtrack.app',
      phoneNumber: '+919855667788',
      department: 'Logistics',
      designation: 'Route Coordinator',
      assignedZone: 'South Zone — Bengaluru',
      status: 'inactive',
      createdAt: created,
      updatedAt: isoAt(6, 17, 15),
    },
  ];
}

export function createSeedAttendanceLogs(): AttendanceLog[] {
  const today = toLocalDateKey(new Date());
  const d1 = toLocalDateKey(isoAt(1, 9, 0));
  const d2 = toLocalDateKey(isoAt(2, 9, 0));
  const d3 = toLocalDateKey(isoAt(3, 9, 0));

  return [
    {
      id: 'log-1001',
      employeeId: 'emp-101',
      workDate: today,
      checkInAt: isoAt(0, 9, 12),
      checkOutAt: null,
      checkInLocation: {
        latitude: 28.61394,
        longitude: 77.20902,
        accuracyMeters: 12,
        addressLabel: 'Connaught Place, New Delhi',
        capturedAt: isoAt(0, 9, 12),
      },
      checkOutLocation: null,
      durationMinutes: null,
      status: 'checked_in',
      notes: 'Started morning site inspection route.',
    },
    {
      id: 'log-1002',
      employeeId: 'emp-102',
      workDate: today,
      checkInAt: isoAt(0, 9, 48),
      checkOutAt: null,
      checkInLocation: {
        latitude: 19.07609,
        longitude: 72.87742,
        accuracyMeters: 18,
        addressLabel: 'Bandra Kurla Complex, Mumbai',
        capturedAt: isoAt(0, 9, 48),
      },
      checkOutLocation: null,
      durationMinutes: null,
      status: 'late',
      notes: 'Client meeting rescheduled due to traffic delay.',
    },
    {
      id: 'log-1003',
      employeeId: 'emp-103',
      workDate: today,
      checkInAt: isoAt(0, 8, 55),
      checkOutAt: isoAt(0, 12, 10),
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
      durationMinutes: 195,
      status: 'checked_out',
      notes: 'Completed tower calibration checklist.',
    },
    {
      id: 'log-1004',
      employeeId: 'emp-101',
      workDate: d1,
      checkInAt: isoAt(1, 9, 5),
      checkOutAt: isoAt(1, 18, 2),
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
      durationMinutes: 537,
      status: 'checked_out',
      notes: 'Resolved 4 service tickets.',
    },
    {
      id: 'log-1005',
      employeeId: 'emp-102',
      workDate: d1,
      checkInAt: isoAt(1, 9, 20),
      checkOutAt: isoAt(1, 17, 45),
      checkInLocation: {
        latitude: 19.11364,
        longitude: 72.86973,
        accuracyMeters: 10,
        addressLabel: 'Andheri East, Mumbai',
        capturedAt: isoAt(1, 9, 20),
      },
      checkOutLocation: {
        latitude: 19.07609,
        longitude: 72.87742,
        accuracyMeters: 15,
        addressLabel: 'Bandra Kurla Complex, Mumbai',
        capturedAt: isoAt(1, 17, 45),
      },
      durationMinutes: 505,
      status: 'checked_out',
      notes: 'Completed distributor follow-ups.',
    },
    {
      id: 'log-1006',
      employeeId: 'emp-104',
      workDate: d2,
      checkInAt: isoAt(2, 9, 10),
      checkOutAt: isoAt(2, 17, 30),
      checkInLocation: {
        latitude: 17.44008,
        longitude: 78.34892,
        accuracyMeters: 8,
        addressLabel: 'Gachibowli, Hyderabad',
        capturedAt: isoAt(2, 9, 10),
      },
      checkOutLocation: {
        latitude: 17.44829,
        longitude: 78.39149,
        accuracyMeters: 13,
        addressLabel: 'Madhapur, Hyderabad',
        capturedAt: isoAt(2, 17, 30),
      },
      durationMinutes: 500,
      status: 'checked_out',
      notes: 'Preventive maintenance audit finished.',
    },
    {
      id: 'log-1007',
      employeeId: 'emp-103',
      workDate: d3,
      checkInAt: isoAt(3, 9, 44),
      checkOutAt: isoAt(3, 18, 15),
      checkInLocation: {
        latitude: 18.50741,
        longitude: 73.80774,
        accuracyMeters: 19,
        addressLabel: 'Kothrud Depot, Pune',
        capturedAt: isoAt(3, 9, 44),
      },
      checkOutLocation: {
        latitude: 18.52043,
        longitude: 73.85674,
        accuracyMeters: 11,
        addressLabel: 'Shivajinagar Hub, Pune',
        capturedAt: isoAt(3, 18, 15),
      },
      durationMinutes: 511,
      status: 'late',
      notes: 'Hardware delivery held at gate.',
    },
  ];
}
