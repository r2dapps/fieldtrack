import type { UserRole } from './types';

/**
 * Single source of truth for role-based access control on the client.
 *
 * This matrix only decides what the UI shows (and is the sole check in local preview
 * mode). In Firebase mode the real enforcement point is `firestore.rules`, which
 * re-checks every read and write against the caller's `users/{uid}` role record.
 * `tests/rules.emulator.spec.ts` and `tests/adapter.emulator.spec.ts` exercise the rules.
 *
 * Role scopes:
 *  - superadmin: platform operator. Manages companies and their owners/admins.
 *                Has NO implicit access to a company's day-to-day data screens.
 *  - owner:      one per company. Everything inside their own company.
 *  - admin:      company staff manager. Day-to-day operations, nothing destructive.
 *  - employee:   own attendance only.
 */
export type Permission =
  | 'platform:manage_tenants'
  | 'tenant:view_dashboard'
  | 'tenant:view_usage'
  | 'tenant:view_audit'
  | 'tenant:manage_branding'
  | 'tenant:manage_policy'
  | 'tenant:manage_admins'
  | 'tenant:reset_data'
  | 'employees:view'
  | 'employees:create'
  | 'employees:edit'
  | 'employees:delete'
  | 'employees:reset_password'
  | 'attendance:view_all'
  | 'attendance:correct'
  | 'attendance:export'
  | 'payroll:view'
  | 'attendance:clock_self'
  | 'attendance:view_self';

export const USER_ROLES: readonly UserRole[] = ['superadmin', 'owner', 'admin', 'employee'];

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  superadmin: ['platform:manage_tenants'],
  owner: [
    'tenant:view_dashboard',
    'tenant:view_usage',
    'tenant:view_audit',
    'tenant:manage_branding',
    'tenant:manage_policy',
    'tenant:manage_admins',
    'tenant:reset_data',
    'employees:view',
    'employees:create',
    'employees:edit',
    'employees:delete',
    'employees:reset_password',
    'attendance:view_all',
    'attendance:correct',
    'attendance:export',
    'payroll:view',
  ],
  admin: [
    'tenant:view_dashboard',
    'tenant:view_usage',
    'tenant:view_audit',
    'employees:view',
    'employees:create',
    'employees:edit',
    'employees:reset_password',
    'attendance:view_all',
    'attendance:correct',
    'attendance:export',
    'payroll:view',
  ],
  employee: ['attendance:clock_self', 'attendance:view_self'],
};

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === 'string' && (USER_ROLES as readonly string[]).includes(value);
}

export function hasPermission(role: UserRole | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role].includes(permission);
}

export class PermissionDeniedError extends Error {
  constructor(permission: Permission) {
    super(`You do not have permission to do this (${permission}).`);
    this.name = 'PermissionDeniedError';
  }
}

export function assertPermission(
  role: UserRole | null | undefined,
  permission: Permission
): void {
  if (!hasPermission(role, permission)) throw new PermissionDeniedError(permission);
}

/** Roles that work inside exactly one company. */
export function isTenantRole(role: UserRole): boolean {
  return role !== 'superadmin';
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

export function getLoginRouteForRole(role: UserRole | null | undefined): string {
  if (role === 'superadmin') return '/superadmin';
  return role === 'employee' || !role ? '/login' : '/admin/login';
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
