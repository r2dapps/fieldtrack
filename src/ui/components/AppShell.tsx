import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import {
  CalendarDays,
  Clock,
  IndianRupee,
  LayoutGrid,
  MapPin,
  Settings,
  Users,
} from 'lucide-react';
import { getRoleLabel } from '../../domain/rbac';
import { useApp } from '../../state/AppContext';
import { SignOutButton } from './SignOutButton';

const ADMIN_NAV = [
  { to: '/admin', label: 'Home', icon: LayoutGrid, end: true },
  { to: '/admin/calendar', label: 'Calendar', icon: CalendarDays, end: false },
  { to: '/admin/employees', label: 'Team', icon: Users, end: false },
  { to: '/admin/logs', label: 'Logs', icon: Clock, end: false },
  { to: '/admin/salary', label: 'Salary', icon: IndianRupee, end: false },
  { to: '/admin/settings', label: 'Settings', icon: Settings, end: false },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { user, tenant } = useApp();

  const brandName = tenant?.branding.appDisplayName ?? 'FieldTrack';
  const brandColor = tenant?.branding.primaryColor ?? '#2563eb';

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Mobile Top Bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur lg:hidden">
        <div className="flex items-center gap-2">
          {tenant?.branding.logoUrl ? (
            <img
              src={tenant.branding.logoUrl}
              alt={brandName}
              className="h-8 w-8 rounded-xl object-cover"
            />
          ) : (
            <span
              className="flex h-8 w-8 items-center justify-center rounded-xl text-white"
              style={{ backgroundColor: brandColor }}
            >
              <MapPin className="h-4 w-4" strokeWidth={2.2} />
            </span>
          )}
          <span className="text-base font-semibold tracking-tight text-slate-900">
            {brandName}
          </span>
        </div>
        <SignOutButton to="/admin/login" />
      </header>

      <div className="flex">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:fixed lg:inset-y-0 lg:flex lg:w-56 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white">
          <div className="flex h-16 items-center gap-2.5 px-5">
            {tenant?.branding.logoUrl ? (
              <img
                src={tenant.branding.logoUrl}
                alt={brandName}
                className="h-8 w-8 rounded-xl object-cover"
              />
            ) : (
              <span
                className="flex h-8 w-8 items-center justify-center rounded-xl text-white"
                style={{ backgroundColor: brandColor }}
              >
                <MapPin className="h-4 w-4" strokeWidth={2.2} />
              </span>
            )}
            <span className="truncate text-base font-semibold tracking-tight text-slate-900">
              {brandName}
            </span>
          </div>

          <nav className="flex-1 space-y-1 px-3 py-2">
            {ADMIN_NAV.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-blue-50 text-blue-700'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </NavLink>
              );
            })}
          </nav>

          <div className="border-t border-slate-200 p-3">
            <div className="mb-2 flex items-center gap-2.5 px-2">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                {(user?.displayName ?? 'A').slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-900">
                  {user?.displayName ?? 'Admin'}
                </p>
                <p className="truncate text-[11px] text-slate-500">
                  {user ? getRoleLabel(user.role) : ''}
                </p>
              </div>
            </div>
            <SignOutButton
              to="/admin/login"
              className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
            />
          </div>
        </aside>

        {/* Main Content */}
        <main className="w-full min-w-0 flex-1 pb-24 lg:pb-8 lg:pl-56">
          <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6 lg:py-6">{children}</div>
        </main>
      </div>

      {/* Mobile Bottom Icon Navigation */}
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur lg:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-6">
          {ADMIN_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex min-h-14 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium transition-colors ${
                    isActive ? 'text-blue-600' : 'text-slate-500 hover:text-slate-800'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={`flex h-7 w-11 items-center justify-center rounded-full transition-colors ${
                        isActive ? 'bg-blue-50' : ''
                      }`}
                    >
                      <Icon className="h-5 w-5" strokeWidth={isActive ? 2.2 : 1.8} />
                    </span>
                    <span>{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
