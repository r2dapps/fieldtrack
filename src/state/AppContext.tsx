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
import { assertPermission, hasPermission, type Permission } from '../domain/rbac';
import type {
  AdminRole,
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
  TenantAdmin,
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
  /** True when the signed-in user's role grants this permission (UI gating only). */
  can: (permission: Permission) => boolean;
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
  listAdmins: () => Promise<TenantAdmin[]>;
  inviteAdmin: (email: string, role?: AdminRole) => Promise<void>;
  removeAdmin: (email: string) => Promise<void>;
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

  /**
   * Loads only what the role is allowed to see. Employees get their own profile and their
   * own sessions; the company-wide directory, usage and audit log are for owner/admin.
   * (Asking for more is not just wasteful: the security rules reject the whole request.)
   */
  const loadTenantScoped = useCallback(async (activeUser: AuthUser | null) => {
    if (!activeUser || activeUser.role === 'superadmin' || !activeUser.tenantId) {
      setTenant(null);
      setEmployees([]);
      setLogs([]);
      setUsage(null);
      setAuditLogs([]);
      return;
    }

    const { tenantId, role } = activeUser;
    setTenant(await tenantRepository.getTenant(tenantId));

    if (role === 'employee') {
      const selfId = activeUser.employeeId ?? activeUser.id;
      const [self, ownLogs] = await Promise.all([
        employeeRepository.getEmployeeById(tenantId, selfId),
        attendanceRepository.listLogs(tenantId, { employeeId: selfId }),
      ]);
      setEmployees(self ? [self] : []);
      setLogs(ownLogs);
      setUsage(null);
      setAuditLogs([]);
      return;
    }

    const [empList, logList, usageDoc, audits] = await Promise.all([
      employeeRepository.listEmployees(tenantId),
      attendanceRepository.listLogs(tenantId),
      hasPermission(role, 'tenant:view_usage')
        ? tenantRepository.getUsage(tenantId).catch(() => null)
        : Promise.resolve(null),
      hasPermission(role, 'tenant:view_audit')
        ? tenantRepository.listAuditLogs(tenantId, 20)
        : Promise.resolve([]),
    ]);
    setEmployees(empList);
    setLogs(logList);
    setUsage(usageDoc);
    setAuditLogs(audits);
  }, []);

  const can = useCallback(
    (permission: Permission) => hasPermission(user?.role, permission),
    [user?.role]
  );

  /**
   * Every action below starts here. It mirrors the server's check so the UI fails fast with
   * a clear message, and it is the ONLY enforcement in local preview mode. In Firebase mode
   * the Cloud Functions and security rules remain the real authority.
   */
  const requireUser = useCallback(
    (permission: Permission): AuthUser => {
      if (!user) throw new Error('Sign in required.');
      assertPermission(user.role, permission);
      return user;
    },
    [user]
  );

  const refreshAll = useCallback(
    async (explicitUser?: AuthUser | null) => {
      try {
        const activeUser =
          explicitUser !== undefined
            ? explicitUser
            : await authRepository.getCurrentUser();
        setUser(activeUser);
        setError(null);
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
    setTenant(null);
    setEmployees([]);
    setLogs([]);
    setUsage(null);
    setAuditLogs([]);
  }, []);

  const createEmployee = useCallback(
    async (input: CreateEmployeeInput) => {
      const actor = requireUser('employees:create');
      const created = await employeeRepository.createEmployee(actor.tenantId, input);
      await loadTenantScoped(actor);
      return created;
    },
    [requireUser, loadTenantScoped]
  );

  const updateEmployee = useCallback(
    async (id: string, input: UpdateEmployeeInput) => {
      const actor = requireUser('employees:edit');
      const updated = await employeeRepository.updateEmployee(actor.tenantId, id, input);
      await loadTenantScoped(actor);
      return updated;
    },
    [requireUser, loadTenantScoped]
  );

  const deleteEmployee = useCallback(
    async (id: string) => {
      const actor = requireUser('employees:delete');
      await employeeRepository.deleteEmployee(actor.tenantId, id);
      await loadTenantScoped(actor);
    },
    [requireUser, loadTenantScoped]
  );

  // Employees can only ever punch for themselves: the employee id comes from the session,
  // never from the caller.
  const checkIn = useCallback(
    async (input: Omit<CheckInInput, 'tenantId'>) => {
      const actor = requireUser('attendance:clock_self');
      const created = await attendanceRepository.checkIn({
        ...input,
        employeeId: actor.employeeId ?? actor.id,
        tenantId: actor.tenantId,
      });
      await loadTenantScoped(actor);
      return created;
    },
    [requireUser, loadTenantScoped]
  );

  const checkOut = useCallback(
    async (input: Omit<CheckOutInput, 'tenantId'>) => {
      const actor = requireUser('attendance:clock_self');
      const updated = await attendanceRepository.checkOut({
        ...input,
        employeeId: actor.employeeId ?? actor.id,
        tenantId: actor.tenantId,
      });
      await loadTenantScoped(actor);
      return updated;
    },
    [requireUser, loadTenantScoped]
  );

  const correctAttendance = useCallback(
    async (input: Omit<AttendanceCorrectionInput, 'tenantId'>) => {
      const actor = requireUser('attendance:correct');
      const updated = await attendanceRepository.correctAttendance({
        ...input,
        tenantId: actor.tenantId,
      });
      await loadTenantScoped(actor);
      return updated;
    },
    [requireUser, loadTenantScoped]
  );

  const listDailySummaries = useCallback(
    async (yearMonth: string) => {
      if (!user || !hasPermission(user.role, 'attendance:view_all')) return [];
      return attendanceRepository.listDailySummaries(user.tenantId, yearMonth);
    },
    [user]
  );

  const listLogsForDate = useCallback(
    async (date: string, employeeId?: string) => {
      if (!user || !hasPermission(user.role, 'attendance:view_all')) return [];
      return attendanceRepository.listLogs(user.tenantId, {
        date,
        employeeId: employeeId && employeeId !== 'all' ? employeeId : undefined,
      });
    },
    [user]
  );

  const updateBranding = useCallback(
    async (branding: Partial<TenantBranding>) => {
      const actor = requireUser('tenant:manage_branding');
      const updated = await tenantRepository.updateBranding(actor.tenantId, branding);
      setTenant(updated);
      return updated;
    },
    [requireUser]
  );

  const updateSettings = useCallback(
    async (settings: Partial<TenantSettings>) => {
      const actor = requireUser('tenant:manage_policy');
      const updated = await tenantRepository.updateSettings(actor.tenantId, settings);
      setTenant(updated);
      return updated;
    },
    [requireUser]
  );

  const resetAttendanceData = useCallback(async () => {
    const actor = requireUser('tenant:reset_data');
    const res = await tenantRepository.resetAttendanceData(actor.tenantId);
    await loadTenantScoped(actor);
    return res;
  }, [requireUser, loadTenantScoped]);

  const listAdmins = useCallback(async () => {
    const actor = requireUser('tenant:manage_admins');
    return tenantRepository.listAdmins(actor.tenantId);
  }, [requireUser]);

  // A company owner can only ever add admins. Assigning an owner is a platform operation.
  const inviteAdmin = useCallback(
    async (email: string, role: AdminRole = 'admin') => {
      const actor = requireUser('tenant:manage_admins');
      if (role !== 'admin') throw new Error('Only the platform operator can assign a company owner.');
      await tenantRepository.inviteAdmin(actor.tenantId, email, role);
    },
    [requireUser]
  );

  const removeAdmin = useCallback(
    async (email: string) => {
      const actor = requireUser('tenant:manage_admins');
      await tenantRepository.removeAdmin(actor.tenantId, email);
    },
    [requireUser]
  );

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
      can,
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
      listAdmins,
      inviteAdmin,
      removeAdmin,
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
      can,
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
      listAdmins,
      inviteAdmin,
      removeAdmin,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider.');
  return ctx;
}
