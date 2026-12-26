import { useCallback, useState, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { getHomeRouteForRole, ROLE_PERMISSIONS, type Permission } from './domain/rbac';
import { AppProvider, useApp } from './state/AppContext';
import { AppShell } from './ui/components/AppShell';
import { ErrorBoundary } from './ui/components/ErrorBoundary';
import { SplashScreen } from './ui/components/SplashScreen';
import { AdminDashboardPage } from './ui/pages/AdminDashboardPage';
import { AttendanceCalendarPage } from './ui/pages/AttendanceCalendarPage';
import { AttendanceLogsPage } from './ui/pages/AttendanceLogsPage';
import { EmployeeFieldPage } from './ui/pages/EmployeeFieldPage';
import { EmployeeHistoryPage } from './ui/pages/EmployeeHistoryPage';
import { EmployeesPage } from './ui/pages/EmployeesPage';
import { LoginPage } from './ui/pages/LoginPage';
import { SettingsUsagePage } from './ui/pages/SettingsUsagePage';
import { SuperAdminPage } from './ui/pages/SuperAdminPage';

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
  const { user, loading, error, can } = useApp();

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

function HomeRedirect() {
  const { user, loading } = useApp();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={getHomeRouteForRole(user.role)} replace />;
}

export function App() {
  const [showSplash, setShowSplash] = useState(true);
  const handleSplashFinish = useCallback(() => setShowSplash(false), []);

  return (
    <ErrorBoundary>
      {showSplash && <SplashScreen onFinish={handleSplashFinish} />}
      <AppProvider>
        <HashRouter>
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
        </HashRouter>
      </AppProvider>
    </ErrorBoundary>
  );
}

export default App;
