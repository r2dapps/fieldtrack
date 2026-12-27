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
  signInAdmin: (email: string, password: string) => Promise<AuthUser>;
  signInWithGoogle: (portal?: 'company' | 'platform') => Promise<AuthUser>;
  sendPasswordReset: (email: string) => Promise<void>;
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
  resetEmployeePassword: (id: string, newPassword: string) => Promise<void>;
  /** Usage figures and the audit log are only fetched when someone opens them. */
  loadUsageAndAudit: () => Promise<void>;
  checkIn: (input: Omit<CheckInInput, 'tenantId'>) => Promise<AttendanceLog>;
  checkOut: (input: Omit<CheckOutInput, 'tenantId'>) => Promise<AttendanceLog>;
  correctAttendance: (
    input: Omit<AttendanceCorrectionInput, 'tenantId'>
  ) => Promise<AttendanceLog>;
  listDailySummaries: (yearMonth: string) => Promise<DailySummary[]>;
  listLogsForDate: (date: string, employeeId?: string) => Promise<AttendanceLog[]>;
  /** Every attendance record of one month (YYYY-MM), for the salary screen. */
  listLogsForMonth: (yearMonth: string) => Promise<AttendanceLog[]>;
  /** When the admin screens last received a live attendance update; null until the first one. */
  liveAt: Date | null;
  updateBranding: (branding: Partial<TenantBranding>) => Promise<Tenant>;
  updateSettings: (settings: Partial<TenantSettings>) => Promise<Tenant>;
  resetAttendanceData: (beforeDate?: string) => Promise<{ deletedRecords: number }>;
  listAdmins: () => Promise<TenantAdmin[]>;
  inviteAdmin: (email: string, role?: AdminRole) => Promise<void>;
  removeAdmin: (email: string) => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

/** A hint only (never trusted for access): was someone signed in here when the app last ran? */
const SESSION_HINT = 'fieldtrack.hadSession';
function hadSession(): boolean {
  try {
    return window.localStorage.getItem(SESSION_HINT) === '1';
  } catch {
    return true;
  }
}
function noteSession(signedIn: boolean) {
  try {
    if (signedIn) window.localStorage.setItem(SESSION_HINT, '1');
    else window.localStorage.removeItem(SESSION_HINT);
  } catch {
    /* storage unavailable: the splash is simply shown while the session is checked */
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [usage, setUsage] = useState<TenantUsage | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [liveAt, setLiveAt] = useState<Date | null>(null);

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
        // An employee's own screen needs recent history only.
        attendanceRepository.listLogs(tenantId, { employeeId: selfId, maxRows: 31 }),
      ]);
      setEmployees(self ? [self] : []);
      setLogs(ownLogs);
      setUsage(null);
      setAuditLogs([]);
      return;
    }

    const [empList, logList] = await Promise.all([
      employeeRepository.listEmployees(tenantId),
      attendanceRepository.listLogs(tenantId),
    ]);
    setEmployees(empList);
    setLogs(logList);
  }, []);

  const byName = (a: Employee, b: Employee) => a.fullName.localeCompare(b.fullName);
  /** Puts one saved record into the lists already on screen, instead of downloading them again. */
  const mergeEmployee = useCallback((saved: Employee) => {
    setEmployees((list) => [...list.filter((e) => e.id !== saved.id), saved].sort(byName));
  }, []);
  const mergeLog = useCallback((saved: AttendanceLog) => {
    setLogs((list) =>
      [saved, ...list.filter((l) => l.id !== saved.id)].sort((a, b) => b.checkInAt.localeCompare(a.checkInAt))
    );
    setEmployees((list) =>
      list.map((e) =>
        e.id === saved.employeeId ? { ...e, activeSessionId: saved.checkOutAt ? null : saved.id } : e
      )
    );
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
        // Nobody was signed in on this device last time: show the sign-in screen at once and
        // let the data layer finish loading behind it, instead of holding a splash screen.
        if (explicitUser === undefined && !hadSession()) setLoading(false);
        const activeUser =
          explicitUser !== undefined
            ? explicitUser
            : await authRepository.getCurrentUser();
        noteSession(Boolean(activeUser));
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

  const signInAdmin = useCallback(
    async (email: string, password: string) => {
      const signedIn = await authRepository.signInAdmin(email, password);
      await refreshAll(signedIn);
      return signedIn;
    },
    [refreshAll]
  );

  const sendPasswordReset = useCallback((email: string) => authRepository.sendPasswordReset(email), []);

  const signInWithGoogle = useCallback(async (portal?: 'company' | 'platform') => {
    const signedIn = await authRepository.signInWithGoogle(portal);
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
    noteSession(false);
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
      mergeEmployee(created);
      return created;
    },
    [requireUser, mergeEmployee]
  );

  const updateEmployee = useCallback(
    async (id: string, input: UpdateEmployeeInput) => {
      const actor = requireUser('employees:edit');
      const updated = await employeeRepository.updateEmployee(actor.tenantId, id, input);
      mergeEmployee(updated);
      return updated;
    },
    [requireUser, mergeEmployee]
  );

  const deleteEmployee = useCallback(
    async (id: string) => {
      const actor = requireUser('employees:delete');
      await employeeRepository.deleteEmployee(actor.tenantId, id);
      setEmployees((list) => list.filter((e) => e.id !== id));
    },
    [requireUser]
  );

  const resetEmployeePassword = useCallback(
    async (id: string, newPassword: string) => {
      const actor = requireUser('employees:reset_password');
      await employeeRepository.resetEmployeePassword(actor.tenantId, id, newPassword);
    },
    [requireUser]
  );

  const loadUsageAndAudit = useCallback(async () => {
    if (!user?.tenantId) return;
    const [usageDoc, audits] = await Promise.all([
      hasPermission(user.role, 'tenant:view_usage')
        ? tenantRepository.getUsage(user.tenantId).catch(() => null)
        : Promise.resolve(null),
      hasPermission(user.role, 'tenant:view_audit')
        ? tenantRepository.listAuditLogs(user.tenantId, 20).catch(() => [])
        : Promise.resolve([]),
    ]);
    setUsage(usageDoc);
    setAuditLogs(audits);
  }, [user]);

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
      mergeLog(created);
      return created;
    },
    [requireUser, mergeLog]
  );

  const checkOut = useCallback(
    async (input: Omit<CheckOutInput, 'tenantId'>) => {
      const actor = requireUser('attendance:clock_self');
      const updated = await attendanceRepository.checkOut({
        ...input,
        employeeId: actor.employeeId ?? actor.id,
        tenantId: actor.tenantId,
      });
      mergeLog(updated);
      return updated;
    },
    [requireUser, mergeLog]
  );

  const correctAttendance = useCallback(
    async (input: Omit<AttendanceCorrectionInput, 'tenantId'>) => {
      const actor = requireUser('attendance:correct');
      const updated = await attendanceRepository.correctAttendance({
        ...input,
        tenantId: actor.tenantId,
      });
      mergeLog(updated);
      return updated;
    },
    [requireUser, mergeLog]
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

  const listLogsForMonth = useCallback(
    async (yearMonth: string) => {
      if (!user || !hasPermission(user.role, 'payroll:view')) return [];
      return attendanceRepository.listLogs(user.tenantId, { dateFrom: `${yearMonth}-01`, dateTo: `${yearMonth}-31` });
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

  const resetAttendanceData = useCallback(async (beforeDate?: string) => {
    const actor = requireUser('tenant:reset_data');
    const res = await tenantRepository.resetAttendanceData(actor.tenantId, beforeDate);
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

  // Live attendance for owners and admins: one listener on today's records, so a check-in on
  // a phone shows up on the admin's screen by itself. It runs only while the page is visible.
  const liveTenantId = user && hasPermission(user.role, 'attendance:view_all') ? user.tenantId : '';
  const liveTimeZone = tenant?.settings.timezone ?? DEFAULT_TIMEZONE;
  useEffect(() => {
    if (!liveTenantId) {
      setLiveAt(null);
      return;
    }
    let stop: (() => void) | null = null;
    let starting = false;
    let disposed = false;

    const start = () => {
      if (stop || starting || document.hidden) return;
      starting = true;
      const day = toTimezoneDateKey(new Date(), liveTimeZone);
      attendanceRepository
        .watchDay(liveTenantId, day, (dayLogs) => {
          setLogs((list) =>
            [...dayLogs, ...list.filter((l) => l.workDate !== day)].sort((a, b) => b.checkInAt.localeCompare(a.checkInAt))
          );
          setEmployees((list) =>
            list.map((e) => {
              const open = dayLogs.find((l) => l.employeeId === e.id && !l.checkOutAt);
              if (open) return e.activeSessionId === open.id ? e : { ...e, activeSessionId: open.id };
              const closed = e.activeSessionId && dayLogs.some((l) => l.id === e.activeSessionId && l.checkOutAt);
              return closed ? { ...e, activeSessionId: null } : e;
            })
          );
          setLiveAt(new Date());
        })
        .then((unsubscribe) => {
          starting = false;
          if (disposed || document.hidden) unsubscribe();
          else stop = unsubscribe;
        })
        .catch(() => {
          starting = false;
        });
    };
    const halt = () => {
      stop?.();
      stop = null;
    };
    const onVisibility = () => (document.hidden ? halt() : start());

    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      halt();
    };
  }, [liveTenantId, liveTimeZone]);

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
      signInAdmin,
      signInWithGoogle,
      sendPasswordReset,
      signInEmployee,
      requestPhoneOtp,
      verifyPhoneOtp,
      signOut,
      createEmployee,
      updateEmployee,
      deleteEmployee,
      resetEmployeePassword,
      loadUsageAndAudit,
      checkIn,
      checkOut,
      correctAttendance,
      listDailySummaries,
      listLogsForDate,
      listLogsForMonth,
      liveAt,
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
      signInAdmin,
      signInWithGoogle,
      sendPasswordReset,
      signInEmployee,
      requestPhoneOtp,
      verifyPhoneOtp,
      signOut,
      createEmployee,
      updateEmployee,
      deleteEmployee,
      resetEmployeePassword,
      loadUsageAndAudit,
      checkIn,
      checkOut,
      correctAttendance,
      listDailySummaries,
      listLogsForDate,
      listLogsForMonth,
      liveAt,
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
