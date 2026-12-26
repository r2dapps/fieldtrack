import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { computeDashboardMetrics } from '../domain/geo';
import type {
  AttendanceLog,
  AuthUser,
  CheckInInput,
  CheckOutInput,
  CreateEmployeeInput,
  DashboardMetrics,
  Employee,
  UpdateEmployeeInput,
} from '../domain/types';
import {
  defaultAttendanceRepository,
  defaultAuthRepository,
  defaultEmployeeRepository,
} from '../repositories/localStorageAdapter';

interface AppContextValue {
  user: AuthUser | null;
  employees: Employee[];
  logs: AttendanceLog[];
  metrics: DashboardMetrics;
  loading: boolean;
  error: string | null;
  clearError: () => void;
  refreshAll: () => Promise<void>;
  signInWithGoogle: (email: string) => Promise<AuthUser>;
  requestPhoneOtp: (phoneNumber: string) => Promise<{ verificationId: string; demoCode: string }>;
  verifyPhoneOtp: (verificationId: string, code: string) => Promise<AuthUser>;
  signOut: () => Promise<void>;
  createEmployee: (input: CreateEmployeeInput) => Promise<Employee>;
  updateEmployee: (id: string, input: UpdateEmployeeInput) => Promise<Employee>;
  deleteEmployee: (id: string) => Promise<void>;
  checkIn: (input: CheckInInput) => Promise<AttendanceLog>;
  checkOut: (input: CheckOutInput) => Promise<AttendanceLog>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const clearError = useCallback(() => setError(null), []);

  const refreshAll = useCallback(async () => {
    try {
      const [currentUser, empList, logList] = await Promise.all([
        defaultAuthRepository.getCurrentUser(),
        defaultEmployeeRepository.listEmployees(),
        defaultAttendanceRepository.listLogs(),
      ]);
      setUser(currentUser);
      setEmployees(empList);
      setLogs(logList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load application data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const signInWithGoogle = useCallback(async (email: string) => {
    setError(null);
    const signedIn = await defaultAuthRepository.signInWithGoogle(email);
    setUser(signedIn);
    await refreshAll();
    return signedIn;
  }, [refreshAll]);

  const requestPhoneOtp = useCallback(async (phoneNumber: string) => {
    setError(null);
    return defaultAuthRepository.requestPhoneOtp(phoneNumber);
  }, []);

  const verifyPhoneOtp = useCallback(async (verificationId: string, code: string) => {
    setError(null);
    const signedIn = await defaultAuthRepository.verifyPhoneOtp(verificationId, code);
    setUser(signedIn);
    await refreshAll();
    return signedIn;
  }, [refreshAll]);

  const signOut = useCallback(async () => {
    setError(null);
    await defaultAuthRepository.signOut();
    setUser(null);
  }, []);

  const createEmployee = useCallback(async (input: CreateEmployeeInput) => {
    setError(null);
    const created = await defaultEmployeeRepository.createEmployee(input);
    const empList = await defaultEmployeeRepository.listEmployees();
    setEmployees(empList);
    return created;
  }, []);

  const updateEmployee = useCallback(async (id: string, input: UpdateEmployeeInput) => {
    setError(null);
    const updated = await defaultEmployeeRepository.updateEmployee(id, input);
    const empList = await defaultEmployeeRepository.listEmployees();
    setEmployees(empList);
    return updated;
  }, []);

  const deleteEmployee = useCallback(async (id: string) => {
    setError(null);
    await defaultEmployeeRepository.deleteEmployee(id);
    const empList = await defaultEmployeeRepository.listEmployees();
    setEmployees(empList);
  }, []);

  const checkIn = useCallback(async (input: CheckInInput) => {
    setError(null);
    const created = await defaultAttendanceRepository.checkIn(input);
    const logList = await defaultAttendanceRepository.listLogs();
    setLogs(logList);
    return created;
  }, []);

  const checkOut = useCallback(async (input: CheckOutInput) => {
    setError(null);
    const updated = await defaultAttendanceRepository.checkOut(input);
    const logList = await defaultAttendanceRepository.listLogs();
    setLogs(logList);
    return updated;
  }, []);

  const metrics = useMemo(() => computeDashboardMetrics(employees, logs), [employees, logs]);

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      employees,
      logs,
      metrics,
      loading,
      error,
      clearError,
      refreshAll,
      signInWithGoogle,
      requestPhoneOtp,
      verifyPhoneOtp,
      signOut,
      createEmployee,
      updateEmployee,
      deleteEmployee,
      checkIn,
      checkOut,
    }),
    [
      user,
      employees,
      logs,
      metrics,
      loading,
      error,
      clearError,
      refreshAll,
      signInWithGoogle,
      requestPhoneOtp,
      verifyPhoneOtp,
      signOut,
      createEmployee,
      updateEmployee,
      deleteEmployee,
      checkIn,
      checkOut,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider.');
  }
  return ctx;
}
