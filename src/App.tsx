import { useCallback, useState, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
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

function isAdminRole(role: UserRole): boolean {
  return role === 'superadmin' || role === 'owner' || role === 'admin';
}

function RequireRoles({
  roles,
  children,
}: {
  roles: UserRole[];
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

  if (!user) return <Navigate to="/login" replace />;

  if (!roles.includes(user.role)) {
    return <Navigate to={isAdminRole(user.role) ? '/admin' : '/field'} replace />;
  }

  return <>{children}</>;
}

function HomeRedirect() {
  const { user, loading } = useApp();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'superadmin') return <Navigate to="/superadmin" replace />;
  return <Navigate to={isAdminRole(user.role) ? '/admin' : '/field'} replace />;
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
            <Route path="/login" element={<LoginPage />} />

            <Route
              path="/superadmin"
              element={
                <RequireRoles roles={['superadmin']}>
                  <SuperAdminPage />
                </RequireRoles>
              }
            />
            <Route
              path="/admin"
              element={
                <RequireRoles roles={['owner', 'admin']}>
                  <AppShell>
                    <AdminDashboardPage />
                  </AppShell>
                </RequireRoles>
              }
            />
            <Route
              path="/admin/calendar"
              element={
                <RequireRoles roles={['owner', 'admin']}>
                  <AppShell>
                    <AttendanceCalendarPage />
                  </AppShell>
                </RequireRoles>
              }
            />
            <Route
              path="/admin/employees"
              element={
                <RequireRoles roles={['owner', 'admin']}>
                  <AppShell>
                    <EmployeesPage />
                  </AppShell>
                </RequireRoles>
              }
            />
            <Route
              path="/admin/employees/:id"
              element={
                <RequireRoles roles={['owner', 'admin']}>
                  <AppShell>
                    <EmployeeHistoryPage />
                  </AppShell>
                </RequireRoles>
              }
            />
            <Route
              path="/admin/logs"
              element={
                <RequireRoles roles={['owner', 'admin']}>
                  <AppShell>
                    <AttendanceLogsPage />
                  </AppShell>
                </RequireRoles>
              }
            />
            <Route
              path="/admin/settings"
              element={
                <RequireRoles roles={['owner', 'admin']}>
                  <AppShell>
                    <SettingsUsagePage />
                  </AppShell>
                </RequireRoles>
              }
            />

            <Route
              path="/field"
              element={
                <RequireRoles roles={['employee']}>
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
