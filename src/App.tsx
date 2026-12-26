import { useCallback, useState, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { getHomeRouteForRole, hasPermission, type Permission } from './domain/rbac';
import type { UserRole } from './domain/types';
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

function RequireRoles({
  roles,
  permission,
  redirectTo = '/login',
  children,
}: {
  roles: UserRole[];
  permission?: Permission;
  redirectTo?: string;
  children: ReactNode;
}) {
  const { user, loading } = useApp();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading...
      </div>
    );
  }

  if (!user) return <Navigate to={redirectTo} replace />;

  if (!roles.includes(user.role) || (permission && !hasPermission(user.role, permission))) {
    return <Navigate to={getHomeRouteForRole(user.role)} replace />;
  }

  return <>{children}</>;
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
              element={
                <RequireRoles
                  roles={['superadmin']}
                  permission="platform:manage_tenants"
                  redirectTo="/admin/login"
                >
                  <SuperAdminPage />
                </RequireRoles>
              }
            />
            <Route
              path="/admin"
              element={
                <RequireRoles
                  roles={['superadmin', 'owner', 'admin']}
                  permission="tenant:view_dashboard"
                  redirectTo="/admin/login"
                >
                  <AppShell>
                    <AdminDashboardPage />
                  </AppShell>
                </RequireRoles>
              }
            />
            <Route
              path="/admin/calendar"
              element={
                <RequireRoles
                  roles={['superadmin', 'owner', 'admin']}
                  permission="attendance:view_all"
                  redirectTo="/admin/login"
                >
                  <AppShell>
                    <AttendanceCalendarPage />
                  </AppShell>
                </RequireRoles>
              }
            />
            <Route
              path="/admin/employees"
              element={
                <RequireRoles
                  roles={['superadmin', 'owner', 'admin']}
                  permission="employees:view"
                  redirectTo="/admin/login"
                >
                  <AppShell>
                    <EmployeesPage />
                  </AppShell>
                </RequireRoles>
              }
            />
            <Route
              path="/admin/employees/:id"
              element={
                <RequireRoles
                  roles={['superadmin', 'owner', 'admin']}
                  permission="attendance:view_all"
                  redirectTo="/admin/login"
                >
                  <AppShell>
                    <EmployeeHistoryPage />
                  </AppShell>
                </RequireRoles>
              }
            />
            <Route
              path="/admin/logs"
              element={
                <RequireRoles
                  roles={['superadmin', 'owner', 'admin']}
                  permission="attendance:view_all"
                  redirectTo="/admin/login"
                >
                  <AppShell>
                    <AttendanceLogsPage />
                  </AppShell>
                </RequireRoles>
              }
            />
            <Route
              path="/admin/settings"
              element={
                <RequireRoles
                  roles={['superadmin', 'owner', 'admin']}
                  permission="tenant:view_dashboard"
                  redirectTo="/admin/login"
                >
                  <AppShell>
                    <SettingsUsagePage />
                  </AppShell>
                </RequireRoles>
              }
            />

            <Route
              path="/field"
              element={
                <RequireRoles roles={['employee']} permission="attendance:clock_self">
                  <EmployeeFieldPage />
                </RequireRoles>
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
