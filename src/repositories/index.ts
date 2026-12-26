import type {
  AttendanceRepository,
  AuthRepository,
  EmployeeRepository,
  TenantRepository,
} from './contracts';
import {
  FirebaseAttendanceRepository,
  FirebaseAuthRepository,
  FirebaseEmployeeRepository,
  FirebaseTenantRepository,
} from './firebaseAdapter';
import {
  LocalAttendanceRepository,
  LocalAuthRepository,
  LocalEmployeeRepository,
  LocalTenantRepository,
} from './localStorageAdapter';

const USE_FIREBASE = import.meta.env.VITE_BACKEND_MODE === 'firebase';

/**
 * Strict repository factory.
 * When VITE_BACKEND_MODE=firebase, NEVER falls back silently to localStorage.
 */
export const authRepository: AuthRepository = USE_FIREBASE
  ? new FirebaseAuthRepository()
  : new LocalAuthRepository();

export const tenantRepository: TenantRepository = USE_FIREBASE
  ? new FirebaseTenantRepository()
  : new LocalTenantRepository();

export const employeeRepository: EmployeeRepository = USE_FIREBASE
  ? new FirebaseEmployeeRepository()
  : new LocalEmployeeRepository();

export const attendanceRepository: AttendanceRepository = USE_FIREBASE
  ? new FirebaseAttendanceRepository()
  : new LocalAttendanceRepository();

export const isLocalPreviewMode = !USE_FIREBASE;
