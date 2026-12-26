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

export interface AuthRepository {
  getCurrentUser(): Promise<AuthUser | null>;
  signInWithGoogle(email: string): Promise<AuthUser>;
  requestPhoneOtp(phoneNumber: string): Promise<{ verificationId: string; demoCode: string }>;
  verifyPhoneOtp(verificationId: string, code: string): Promise<AuthUser>;
  signOut(): Promise<void>;
}

export interface EmployeeRepository {
  listEmployees(): Promise<Employee[]>;
  getEmployeeById(id: string): Promise<Employee | null>;
  createEmployee(input: CreateEmployeeInput): Promise<Employee>;
  updateEmployee(id: string, input: UpdateEmployeeInput): Promise<Employee>;
  deleteEmployee(id: string): Promise<void>;
}

export interface AttendanceRepository {
  listLogs(filter?: AttendanceFilter): Promise<AttendanceLog[]>;
  getOpenLogForEmployee(employeeId: string): Promise<AttendanceLog | null>;
  checkIn(input: CheckInInput): Promise<AttendanceLog>;
  checkOut(input: CheckOutInput): Promise<AttendanceLog>;
}
