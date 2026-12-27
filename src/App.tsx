import { lazy, Suspense, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { getHomeRouteForRole, ROLE_PERMISSIONS, type Permission } from './domain/rbac';
import { AppProvider, useApp } from './state/AppContext';
import { DeviceGuards } from './ui/components/DeviceGuards';
import { ErrorBoundary } from './ui/components/ErrorBoundary';
import { SplashScreen } from './ui/components/SplashScreen';
import { LoginPage } from './ui/pages/LoginPage';

// Each area is its own file, fetched when first opened: the sign-in screen ships without them.
const AppShell = lazy(() => import('./ui/components/AppShell').then((m) => ({ default: m.AppShell })));
const AdminDashboardPage = lazy(() => import('./ui/pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })));
const AttendanceCalendarPage = lazy(() => import('./ui/pages/AttendanceCalendarPage').then((m) => ({ default: m.AttendanceCalendarPage })));
const AttendanceLogsPage = lazy(() => import('./ui/pages/AttendanceLogsPage').then((m) => ({ default: m.AttendanceLogsPage })));
const EmployeeFieldPage = lazy(() => import('./ui/pages/EmployeeFieldPage').then((m) => ({ default: m.EmployeeFieldPage })));
const EmployeeHistoryPage = lazy(() => import('./ui/pages/EmployeeHistoryPage').then((m) => ({ default: m.EmployeeHistoryPage })));
const EmployeesPage = lazy(() => import('./ui/pages/EmployeesPage').then((m) => ({ default: m.EmployeesPage })));
const SalaryPage = lazy(() => import('./ui/pages/SalaryPage').then((m) => ({ default: m.SalaryPage })));
const SettingsUsagePage = lazy(() => import('./ui/pages/SettingsUsagePage').then((m) => ({ default: m.SettingsUsagePage })));
const SuperAdminPage = lazy(() => import('./ui/pages/SuperAdminPage').then((m) => ({ default: m.SuperAdminPage })));

/**
 * Route guard. A route names the ONE permission it needs; roles are never listed here, so
 * the role → permission matrix in domain/rbac.ts stays the single place access is decided.
 */
function RequirePermission({
  permission,
  children,
}: {
  permission: Permission;
  children: ReactNode;
}) {
  const { user, tenant, loading, error, can, signOut } = useApp();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading...
      </div>
    );
  }

  if (!user) {
    const employeeArea = ROLE_PERMISSIONS.employee.includes(permission);
    return <Navigate to={employeeArea ? '/login' : '/admin/login'} replace />;
  }

  // The platform operator has frozen this company: its data is locked for everyone in it.
  if (tenant?.status === 'suspended' && user.role !== 'superadmin') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 px-6 text-center">
        <h1 className="text-lg font-semibold text-slate-900">This company is paused</h1>
        <p className="max-w-xs text-sm text-slate-600">
          {tenant.branding.companyName} cannot use FieldTrack right now. Please contact the person who
          set up FieldTrack for your company.
        </p>
        <button
          type="button"
          onClick={() => void signOut()}
          className="mt-2 h-11 rounded-full bg-slate-900 px-6 text-sm font-semibold text-white hover:bg-slate-800"
        >
          Sign out
        </button>
      </div>
    );
  }

  // Signed in, but this area belongs to another role: send them to their own home.
  if (!can(permission)) return <Navigate to={getHomeRouteForRole(user.role)} replace />;

  return (
    <>
      {error && (
        <div role="alert" className="bg-rose-600 px-4 py-2 text-center text-xs font-medium text-white">
          {error}
        </div>
      )}
      {children}
    </>
  );
}

/**
 * The platform console has no link anywhere in the app: it is reached only by typing
 * /superadmin. Signed out, that address shows its own sign-in screen.
 */
function SuperAdminPortal() {
  const { user, loading } = useApp();
  if (!loading && !user) return <LoginPage key="superadmin" portalMode="superadmin" />;
  return (
    <RequirePermission permission="platform:manage_tenants">
      <SuperAdminPage />
    </RequirePermission>
  );
}

function PageLoading() {
  return (
    <div role="status" className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
      Loading...
    </div>
  );
}

function BootSplash() {
  const { loading } = useApp();
  return loading ? <SplashScreen /> : null;
}

function HomeRedirect() {
  const { user, loading } = useApp();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={getHomeRouteForRole(user.role)} replace />;
}

export function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <BootSplash />
        <DeviceGuards />
        <HashRouter>
          <Suspense fallback={<PageLoading />}>
          <Routes>
            <Route path="/" element={<HomeRedirect />} />
            <Route path="/login" element={<LoginPage key="employee" portalMode="employee" />} />
            <Route path="/admin/login" element={<LoginPage key="admin" portalMode="admin" />} />

            <Route
              path="/superadmin"
              element={<SuperAdminPortal />}
            />
            <Route
              path="/admin"
              element={
                <RequirePermission permission="tenant:view_dashboard">
                  <AppShell>
                    <AdminDashboardPage />
                  </AppShell>
                </RequirePermission>
              }
            />
            <Route
              path="/admin/calendar"
              element={
                <RequirePermission permission="attendance:view_all">
                  <AppShell>
                    <AttendanceCalendarPage />
                  </AppShell>
                </RequirePermission>
              }
            />
            <Route
              path="/admin/salary"
              element={
                <RequirePermission permission="payroll:view">
                  <AppShell>
                    <SalaryPage />
                  </AppShell>
                </RequirePermission>
              }
            />
            <Route
              path="/admin/employees"
              element={
                <RequirePermission permission="employees:view">
                  <AppShell>
                    <EmployeesPage />
                  </AppShell>
                </RequirePermission>
              }
            />
            <Route
              path="/admin/employees/:id"
              element={
                <RequirePermission permission="attendance:view_all">
                  <AppShell>
                    <EmployeeHistoryPage />
                  </AppShell>
                </RequirePermission>
              }
            />
            <Route
              path="/admin/logs"
              element={
                <RequirePermission permission="attendance:view_all">
                  <AppShell>
                    <AttendanceLogsPage />
                  </AppShell>
                </RequirePermission>
              }
            />
            <Route
              path="/admin/settings"
              element={
                <RequirePermission permission="tenant:view_dashboard">
                  <AppShell>
                    <SettingsUsagePage />
                  </AppShell>
                </RequirePermission>
              }
            />

            <Route
              path="/field"
              element={
                <RequirePermission permission="attendance:clock_self">
                  <EmployeeFieldPage />
                </RequirePermission>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
        </HashRouter>
      </AppProvider>
    </ErrorBoundary>
  );
}

export default App;
