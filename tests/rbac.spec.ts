import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  assertPermission,
  hasPermission,
  PermissionDeniedError,
  ROLE_PERMISSIONS as CLIENT_MATRIX,
} from '../src/domain/rbac';
import {
  LocalAuthRepository,
  LocalPlatformRepository,
  LocalTenantRepository,
} from '../src/repositories/localStorageAdapter';
import {
  ADMIN_DEMO_EMAIL,
  ADMIN_DEMO_PASSWORD,
  DEFAULT_TENANT_ID,
} from '../src/repositories/seedData';

const firestoreRules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
const adapterSource = readFileSync(resolve(process.cwd(), 'src/repositories/firebaseAdapter.ts'), 'utf8');
const clientSource = readFileSync(resolve(process.cwd(), 'src/repositories/firebaseClient.ts'), 'utf8');

describe('RBAC matrix', () => {
  it('keeps the platform operator out of company data and employees out of management', () => {
    expect(CLIENT_MATRIX.superadmin).toEqual(['platform:manage_tenants']);
    expect(CLIENT_MATRIX.employee).toEqual(['attendance:clock_self', 'attendance:view_self']);
    expect(hasPermission('employee', 'attendance:view_all')).toBe(false);
    expect(hasPermission(null, 'attendance:clock_self')).toBe(false);
  });

  it('reserves destructive and configuration powers for the owner', () => {
    for (const permission of [
      'tenant:manage_branding',
      'tenant:manage_policy',
      'tenant:manage_admins',
      'tenant:reset_data',
      'employees:delete',
    ] as const) {
      expect(hasPermission('owner', permission)).toBe(true);
      expect(hasPermission('admin', permission)).toBe(false);
    }
    expect(hasPermission('admin', 'employees:create')).toBe(true);
    expect(hasPermission('admin', 'attendance:correct')).toBe(true);
    expect(() => assertPermission('admin', 'tenant:reset_data')).toThrow(PermissionDeniedError);
  });

  it('never lets an admin hold a permission the owner lacks', () => {
    for (const permission of CLIENT_MATRIX.admin) {
      expect(CLIENT_MATRIX.owner).toContain(permission);
    }
  });
});

// The rules themselves are executed in tests/rules.emulator.spec.ts (npm run test:rules).
// These checks only guard the things that must never creep back into the repository.
describe('Spark-plan constraints', () => {
  it('keeps personal email addresses out of the public rules', () => {
    expect(firestoreRules).not.toMatch(/[A-Za-z0-9._%+-]+@(gmail|yahoo|outlook|hotmail)\.[a-z.]+/);
    expect(firestoreRules).toContain('platform_admins/$(request.auth.token.email)');
  });

  it('uses only Firebase Auth and Firestore (no Blaze-only Functions or Storage)', () => {
    for (const source of [adapterSource, clientSource]) {
      expect(source).not.toMatch(/from 'firebase\/(functions|storage)'/);
    }
  });

  it('never lets a browser write the role directory or company root freely', () => {
    expect(firestoreRules).toMatch(/match \/platform_admins\/\{email\}[\s\S]*?allow list, write: if false;/);
    expect(firestoreRules).toMatch(/match \/users\/\{uid\}[\s\S]*?allow update: if false;/);
    expect(firestoreRules).toMatch(/match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  });
});

describe('local preview admin management', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => void store.set(k, v),
          removeItem: (k: string) => void store.delete(k),
        },
      },
      configurable: true,
      writable: true,
    });
  });

  it('platform creates a company whose first email is owner and the rest admins', async () => {
    const auth = new LocalAuthRepository();
    const platform = new LocalPlatformRepository();
    await auth.signInWithGoogle();

    const { tenantId, companyCode } = await platform.createTenant({
      companyName: 'Acme Field',
      adminEmails: ['Boss@acme.test', 'ops@acme.test'],
    });
    const acme = (await platform.listTenants()).find((t) => t.id === tenantId)!;
    expect(acme.companyCode).toBe(companyCode);
    expect(acme.admins.map((a) => [a.email, a.role])).toEqual([
      ['boss@acme.test', 'owner'],
      ['ops@acme.test', 'admin'],
    ]);

    const owner = await auth.signInAdmin('boss@acme.test', ADMIN_DEMO_PASSWORD);
    expect(owner).toMatchObject({ role: 'owner', tenantId });
    const admin = await auth.signInAdmin('ops@acme.test', ADMIN_DEMO_PASSWORD);
    expect(admin).toMatchObject({ role: 'admin', tenantId });
  });

  it('protects owners and self from removal, and rejects duplicate identities', async () => {
    const auth = new LocalAuthRepository();
    const tenants = new LocalTenantRepository();

    const owner = await auth.signInAdmin(ADMIN_DEMO_EMAIL, ADMIN_DEMO_PASSWORD);
    expect(owner.role).toBe('owner');
    await tenants.inviteAdmin(DEFAULT_TENANT_ID, 'helper@demo.test', 'admin');

    await expect(tenants.inviteAdmin(DEFAULT_TENANT_ID, 'helper@demo.test', 'admin')).rejects.toThrow(
      /already belongs/
    );
    await expect(tenants.inviteAdmin(DEFAULT_TENANT_ID, 'second@demo.test', 'owner')).rejects.toThrow(
      /already has an owner/
    );
    await expect(tenants.removeAdmin(DEFAULT_TENANT_ID, ADMIN_DEMO_EMAIL)).rejects.toThrow(/your own access/);

    await auth.signInAdmin('helper@demo.test', ADMIN_DEMO_PASSWORD);
    await expect(tenants.removeAdmin(DEFAULT_TENANT_ID, ADMIN_DEMO_EMAIL)).rejects.toThrow(
      /platform operator/
    );

    await auth.signInAdmin(ADMIN_DEMO_EMAIL, ADMIN_DEMO_PASSWORD);
    await tenants.removeAdmin(DEFAULT_TENANT_ID, 'helper@demo.test');
    await expect(auth.signInAdmin('helper@demo.test', ADMIN_DEMO_PASSWORD)).rejects.toThrow(/Invalid/);
  });

  it('refuses employee credentials on the admin portal', async () => {
    const auth = new LocalAuthRepository();
    await expect(auth.signInAdmin('aarav.mehta@fieldtrack.app', 'password123')).rejects.toThrow(
      /Employee Portal/
    );
  });
});
