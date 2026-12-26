import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { computeDashboardMetrics, DEFAULT_TIMEZONE, toTimezoneDateKey } from '../domain/geo';
import type {
  AttendanceCorrectionInput,
  AttendanceLog,
  AuditLogEntry,
  AuthUser,
  CheckInInput,
  CheckOutInput,
  CreateEmployeeInput,
  DailySummary,
  DashboardMetrics,
  Employee,
  RegisterCompanyInput,
  Tenant,
  TenantBranding,
  TenantSettings,
  TenantUsage,
  UpdateEmployeeInput,
} from '../domain/types';
import {
  attendanceRepository,
  authRepository,
  employeeRepository,
  tenantRepository,
} from '../repositories';
import { DEFAULT_TENANT_ID } from '../repositories/seedData';

interface AppContextValue {
  user: AuthUser | null;
  tenant: Tenant | null;
  employees: Employee[];
  logs: AttendanceLog[];
  usage: TenantUsage | null;
  auditLogs: AuditLogEntry[];
  metrics: DashboardMetrics;
  loading: boolean;
  error: string | null;
  refreshAll: (explicitUser?: AuthUser | null) => Promise<void>;
  registerCompany: (input: RegisterCompanyInput) => Promise<AuthUser>;
  signInAdmin: (email: string, password: string) => Promise<AuthUser>;
  signInWithGoogle: () => Promise<AuthUser>;
  signInEmployee: (
    companyCode: string,
    identifier: string,
    password: string
  ) => Promise<AuthUser>;
  requestPhoneOtp: (
    phoneNumber: string
  ) => Promise<{ verificationId: string; demoCode?: string; cooldownSeconds: number }>;
  verifyPhoneOtp: (verificationId: string, code: string) => Promise<Employee>;
  signOut: () => Promise<void>;
  createEmployee: (input: CreateEmployeeInput) => Promise<Employee>;
  updateEmployee: (id: string, input: UpdateEmployeeInput) => Promise<Employee>;
  deleteEmployee: (id: string) => Promise<void>;
  checkIn: (input: Omit<CheckInInput, 'tenantId'>) => Promise<AttendanceLog>;
  checkOut: (input: Omit<CheckOutInput, 'tenantId'>) => Promise<AttendanceLog>;
  correctAttendance: (
    input: Omit<AttendanceCorrectionInput, 'tenantId'>
  ) => Promise<AttendanceLog>;
  listDailySummaries: (yearMonth: string) => Promise<DailySummary[]>;
  listLogsForDate: (date: string, employeeId?: string) => Promise<AttendanceLog[]>;
  updateBranding: (branding: Partial<TenantBranding>) => Promise<Tenant>;
  updateSettings: (settings: Partial<TenantSettings>) => Promise<Tenant>;
  resetAttendanceData: () => Promise<{ deletedRecords: number }>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [usage, setUsage] = useState<TenantUsage | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadTenantScoped = useCallback(async (activeUser: AuthUser | null) => {
    const targetTenantId = activeUser?.tenantId ?? DEFAULT_TENANT_ID;
    const tenantDoc = await tenantRepository.getTenant(targetTenantId);
    setTenant(tenantDoc);

    if (!activeUser) {
      setEmployees([]);
      setLogs([]);
      setUsage(null);
      setAuditLogs([]);
      return;
    }

    const [empList, logList, usageDoc, audits] = await Promise.all([
      employeeRepository.listEmployees(activeUser.tenantId),
      attendanceRepository.listLogs(activeUser.tenantId),
      tenantRepository.getUsage(activeUser.tenantId),
      tenantRepository.listAuditLogs(activeUser.tenantId, 20),
    ]);
    setEmployees(empList);
    setLogs(logList);
    setUsage(usageDoc);
    setAuditLogs(audits);
  }, []);

  const refreshAll = useCallback(
    async (explicitUser?: AuthUser | null) => {
      try {
        const activeUser =
          explicitUser !== undefined
            ? explicitUser
            : await authRepository.getCurrentUser();
        setUser(activeUser);
        await loadTenantScoped(activeUser);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load data.');
      } finally {
        setLoading(false);
      }
    },
    [loadTenantScoped]
  );

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Apply white-label CSS variables and document title dynamically
  useEffect(() => {
    if (!tenant) return;
    document.documentElement.style.setProperty('--brand-primary', tenant.branding.primaryColor);
    document.documentElement.style.setProperty(
      '--brand-secondary',
      tenant.branding.secondaryColor
    );
    document.title = `${tenant.branding.appDisplayName} — Attendance`;
  }, [tenant]);

  const registerCompany = useCallback(
    async (input: RegisterCompanyInput) => {
      const { user: createdUser } = await authRepository.registerCompany(input);
      await refreshAll(createdUser);
      return createdUser;
    },
    [refreshAll]
  );

  const signInAdmin = useCallback(
    async (email: string, password: string) => {
      const signedIn = await authRepository.signInAdmin(email, password);
      await refreshAll(signedIn);
      return signedIn;
    },
    [refreshAll]
  );

  const signInWithGoogle = useCallback(async () => {
    const signedIn = await authRepository.signInWithGoogle();
    await refreshAll(signedIn);
    return signedIn;
  }, [refreshAll]);

  const signInEmployee = useCallback(
    async (companyCode: string, identifier: string, password: string) => {
      const signedIn = await authRepository.signInEmployee(companyCode, identifier, password);
      await refreshAll(signedIn);
      return signedIn;
    },
    [refreshAll]
  );

  const requestPhoneOtp = useCallback(
    (phoneNumber: string) => authRepository.requestPhoneOtp(phoneNumber),
    []
  );

  const verifyPhoneOtp = useCallback(
    async (verificationId: string, code: string) => {
      const emp = await authRepository.verifyPhoneOtp(verificationId, code);
      if (user) await refreshAll(user);
      return emp;
    },
    [refreshAll, user]
  );

  const signOut = useCallback(async () => {
    await authRepository.signOut();
    setUser(null);
    setEmployees([]);
    setLogs([]);
    setUsage(null);
    setAuditLogs([]);
  }, []);

  const createEmployee = useCallback(
    async (input: CreateEmployeeInput) => {
      if (!user) throw new Error('Sign in required.');
      const created = await employeeRepository.createEmployee(user.tenantId, input);
      await loadTenantScoped(user);
      return created;
    },
    [user, loadTenantScoped]
  );

  const updateEmployee = useCallback(
    async (id: string, input: UpdateEmployeeInput) => {
      if (!user) throw new Error('Sign in required.');
      const updated = await employeeRepository.updateEmployee(user.tenantId, id, input);
      await loadTenantScoped(user);
      return updated;
    },
    [user, loadTenantScoped]
  );

  const deleteEmployee = useCallback(
    async (id: string) => {
      if (!user) throw new Error('Sign in required.');
      await employeeRepository.deleteEmployee(user.tenantId, id);
      await loadTenantScoped(user);
    },
    [user, loadTenantScoped]
  );

  const checkIn = useCallback(
    async (input: Omit<CheckInInput, 'tenantId'>) => {
      if (!user) throw new Error('Sign in required.');
      const created = await attendanceRepository.checkIn({
        ...input,
        tenantId: user.tenantId,
      });
      await loadTenantScoped(user);
      return created;
    },
    [user, loadTenantScoped]
  );

  const checkOut = useCallback(
    async (input: Omit<CheckOutInput, 'tenantId'>) => {
      if (!user) throw new Error('Sign in required.');
      const updated = await attendanceRepository.checkOut({
        ...input,
        tenantId: user.tenantId,
      });
      await loadTenantScoped(user);
      return updated;
    },
    [user, loadTenantScoped]
  );

  const correctAttendance = useCallback(
    async (input: Omit<AttendanceCorrectionInput, 'tenantId'>) => {
      if (!user) throw new Error('Sign in required.');
      const updated = await attendanceRepository.correctAttendance({
        ...input,
        tenantId: user.tenantId,
      });
      await loadTenantScoped(user);
      return updated;
    },
    [user, loadTenantScoped]
  );

  const listDailySummaries = useCallback(
    async (yearMonth: string) => {
      if (!user) return [];
      return attendanceRepository.listDailySummaries(user.tenantId, yearMonth);
    },
    [user]
  );

  const listLogsForDate = useCallback(
    async (date: string, employeeId?: string) => {
      if (!user) return [];
      return attendanceRepository.listLogs(user.tenantId, {
        date,
        employeeId: employeeId && employeeId !== 'all' ? employeeId : undefined,
      });
    },
    [user]
  );

  const updateBranding = useCallback(
    async (branding: Partial<TenantBranding>) => {
      if (!user) throw new Error('Sign in required.');
      const updated = await tenantRepository.updateBranding(user.tenantId, branding);
      setTenant(updated);
      return updated;
    },
    [user]
  );

  const updateSettings = useCallback(
    async (settings: Partial<TenantSettings>) => {
      if (!user) throw new Error('Sign in required.');
      const updated = await tenantRepository.updateSettings(user.tenantId, settings);
      setTenant(updated);
      return updated;
    },
    [user]
  );

  const resetAttendanceData = useCallback(async () => {
    if (!user) throw new Error('Sign in required.');
    const res = await tenantRepository.resetAttendanceData(user.tenantId);
    await loadTenantScoped(user);
    return res;
  }, [user, loadTenantScoped]);

  const metrics = useMemo(() => {
    const tz = tenant?.settings.timezone ?? DEFAULT_TIMEZONE;
    return computeDashboardMetrics(employees, logs, toTimezoneDateKey(new Date(), tz));
  }, [employees, logs, tenant?.settings.timezone]);

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      tenant,
      employees,
      logs,
      usage,
      auditLogs,
      metrics,
      loading,
      error,
      refreshAll,
      registerCompany,
      signInAdmin,
      signInWithGoogle,
      signInEmployee,
      requestPhoneOtp,
      verifyPhoneOtp,
      signOut,
      createEmployee,
      updateEmployee,
      deleteEmployee,
      checkIn,
      checkOut,
      correctAttendance,
      listDailySummaries,
      listLogsForDate,
      updateBranding,
      updateSettings,
      resetAttendanceData,
    }),
    [
      user,
      tenant,
      employees,
      logs,
      usage,
      auditLogs,
      metrics,
      loading,
      error,
      refreshAll,
      registerCompany,
      signInAdmin,
      signInWithGoogle,
      signInEmployee,
      requestPhoneOtp,
      verifyPhoneOtp,
      signOut,
      createEmployee,
      updateEmployee,
      deleteEmployee,
      checkIn,
      checkOut,
      correctAttendance,
      listDailySummaries,
      listLogsForDate,
      updateBranding,
      updateSettings,
      resetAttendanceData,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider.');
  return ctx;
}
