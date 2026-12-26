import { useCallback, useState, type ReactNode } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import type { UserRole } from './domain/types';
import { AppProvider, useApp } from './state/AppContext';
import { AppShell } from './ui/components/AppShell';
import { ErrorBoundary } from './ui/components/ErrorBoundary';
import { SplashScreen } from './ui/components/SplashScreen';
import { AdminDashboardPage } from './ui/pages/AdminDashboardPage';
import { AttendanceLogsPage } from './ui/pages/AttendanceLogsPage';
import { EmployeeFieldPage } from './ui/pages/EmployeeFieldPage';
import { EmployeeHistoryPage } from './ui/pages/EmployeeHistoryPage';
import { EmployeesPage } from './ui/pages/EmployeesPage';
import { LoginPage } from './ui/pages/LoginPage';

function RequireRole({ role, children }: { role: UserRole; children: ReactNode }) {
  const { user, loading } = useApp();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading workspace...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.role !== role) {
    return <Navigate to={user.role === 'admin' ? '/admin' : '/field'} replace />;
  }

  return <>{children}</>;
}

function HomeRedirect() {
  const { user, loading } = useApp();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={user.role === 'admin' ? '/admin' : '/field'} replace />;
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
              path="/admin"
              element={
                <RequireRole role="admin">
                  <AppShell>
                    <AdminDashboardPage />
                  </AppShell>
                </RequireRole>
              }
            />
            <Route
              path="/admin/employees"
              element={
                <RequireRole role="admin">
                  <AppShell>
                    <EmployeesPage />
                  </AppShell>
                </RequireRole>
              }
            />
            <Route
              path="/admin/employees/:id"
              element={
                <RequireRole role="admin">
                  <AppShell>
                    <EmployeeHistoryPage />
                  </AppShell>
                </RequireRole>
              }
            />
            <Route
              path="/admin/logs"
              element={
                <RequireRole role="admin">
                  <AppShell>
                    <AttendanceLogsPage />
                  </AppShell>
                </RequireRole>
              }
            />

            <Route
              path="/field"
              element={
                <RequireRole role="employee">
                  <EmployeeFieldPage />
                </RequireRole>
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
