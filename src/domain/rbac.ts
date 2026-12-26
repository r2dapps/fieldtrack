import type { UserRole } from './types';

export type Permission =
  | 'platform:manage_tenants'
  | 'tenant:view_dashboard'
  | 'tenant:manage_branding'
  | 'tenant:manage_policy'
  | 'tenant:reset_data'
  | 'employees:view'
  | 'employees:create'
  | 'employees:edit'
  | 'employees:delete'
  | 'employees:reset_password'
  | 'attendance:view_all'
  | 'attendance:correct'
  | 'attendance:export'
  | 'attendance:clock_self'
  | 'attendance:view_self';

const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  superadmin: [
    'platform:manage_tenants',
    'tenant:view_dashboard',
    'tenant:manage_branding',
    'tenant:manage_policy',
    'tenant:reset_data',
    'employees:view',
    'employees:create',
    'employees:edit',
    'employees:delete',
    'employees:reset_password',
    'attendance:view_all',
    'attendance:correct',
    'attendance:export',
  ],
  owner: [
    'tenant:view_dashboard',
    'tenant:manage_branding',
    'tenant:manage_policy',
    'tenant:reset_data',
    'employees:view',
    'employees:create',
    'employees:edit',
    'employees:delete',
    'employees:reset_password',
    'attendance:view_all',
    'attendance:correct',
    'attendance:export',
  ],
  admin: [
    'tenant:view_dashboard',
    'employees:view',
    'employees:create',
    'employees:edit',
    'employees:reset_password',
    'attendance:view_all',
    'attendance:correct',
    'attendance:export',
  ],
  employee: [
    'attendance:clock_self',
    'attendance:view_self',
  ],
};

export function hasPermission(role: UserRole | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function getHomeRouteForRole(role: UserRole): string {
  switch (role) {
    case 'superadmin':
      return '/superadmin';
    case 'owner':
    case 'admin':
      return '/admin';
    case 'employee':
      return '/field';
  }
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'superadmin':
      return 'SuperAdmin';
    case 'owner':
      return 'Owner';
    case 'admin':
      return 'Admin';
    case 'employee':
      return 'Employee';
  }
}
