/**
 * End-to-end: drives the app's real Firebase data layer (src/repositories/firebaseAdapter.ts)
 * against the Auth + Firestore emulators with the real firestore.rules loaded. This is what
 * proves the app and the rules agree — a full SuperAdmin → Owner → Admin → Employee story.
 *
 * Run with:  npm run test:rules
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { CapturedPhotoPayload, GeoPoint } from '../src/domain/types';

const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST ?? '';
const PROJECT = 'demo-fieldtrack';

// Photo compression needs a browser canvas; everything else is the real code path.
vi.mock('../src/domain/image', () => ({
  blobToJpegDataUrl: async () => 'data:image/jpeg;base64,AAAA',
}));

vi.stubEnv('VITE_BACKEND_MODE', 'firebase');
vi.stubEnv('VITE_FIREBASE_API_KEY', 'test-key');
vi.stubEnv('VITE_FIREBASE_PROJECT_ID', PROJECT);
vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', `${PROJECT}.firebaseapp.com`);
vi.stubEnv('VITE_USE_FIREBASE_EMULATORS', 'true');

const photo: CapturedPhotoPayload = {
  originalBlob: new Blob(['x'], { type: 'image/jpeg' }),
  previewUrl: 'data:image/jpeg;base64,AAAA',
  sizeBytes: 1,
  mimeType: 'image/jpeg',
  capturedAt: new Date().toISOString(),
};
const location: GeoPoint = {
  latitude: 28.6139,
  longitude: 77.209,
  accuracyMeters: 14,
  addressLabel: 'North Zone',
  capturedAt: new Date().toISOString(),
};

describe.skipIf(!EMULATOR)('Firebase adapter end-to-end (emulator)', () => {
  let adapter: typeof import('../src/repositories/firebaseAdapter');
  let client: typeof import('../src/repositories/firebaseClient');
  let fbAuth: typeof import('firebase/auth');

  let auth: InstanceType<typeof adapter.FirebaseAuthRepository>;
  let tenants: InstanceType<typeof adapter.FirebaseTenantRepository>;
  let platform: InstanceType<typeof adapter.FirebasePlatformRepository>;
  let employees: InstanceType<typeof adapter.FirebaseEmployeeRepository>;
  let attendance: InstanceType<typeof adapter.FirebaseAttendanceRepository>;

  /** Stands in for the Google popup: the Auth emulator accepts an unsigned Google ID token. */
  async function googleSignIn(email: string) {
    const { auth: a } = client.getFirebaseBundle()!;
    await fbAuth.signOut(a);
    await fbAuth.signInWithCredential(
      a,
      fbAuth.GoogleAuthProvider.credential(
        JSON.stringify({ sub: `g-${email}`, email, email_verified: true, name: email.split('@')[0] })
      )
    );
    return auth.getCurrentUser();
  }

  beforeAll(async () => {
    await fetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
    await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
    // The one manual bootstrap step: a SuperAdmin document created in the Firebase Console.
    await fetch(
      `http://${EMULATOR}/v1/projects/${PROJECT}/databases/(default)/documents/platform_admins/super@platform.test`,
      {
        method: 'PATCH',
        headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { note: { stringValue: 'console' } } }),
      }
    );

    adapter = await import('../src/repositories/firebaseAdapter');
    client = await import('../src/repositories/firebaseClient');
    fbAuth = await import('firebase/auth');
    auth = new adapter.FirebaseAuthRepository();
    tenants = new adapter.FirebaseTenantRepository();
    platform = new adapter.FirebasePlatformRepository();
    employees = new adapter.FirebaseEmployeeRepository();
    attendance = new adapter.FirebaseAttendanceRepository();
  });

  let tenantId = '';
  let companyCode = '';
  let employeeId = '';
  let sessionId = '';

  it('SuperAdmin signs in and creates a company with an owner and an admin invitation', async () => {
    const me = await googleSignIn('super@platform.test');
    expect(me).toMatchObject({ role: 'superadmin', tenantId: '' });

    const created = await platform.createTenant({
      companyName: 'Acme Field',
      companyCode: 'ACME-01',
      adminEmails: ['boss@acme.test', 'ops@acme.test'],
    });
    tenantId = created.tenantId;
    companyCode = created.companyCode;

    const listed = await platform.listTenants();
    expect(listed).toHaveLength(1);
    expect(listed[0].admins.map((a) => [a.email, a.role, a.status])).toEqual([
      ['boss@acme.test', 'owner', 'invited'],
      ['ops@acme.test', 'admin', 'invited'],
    ]);
    await expect(platform.createTenant({ companyName: 'Dup', companyCode: 'ACME-01', adminEmails: ['d@d.test'] })).rejects.toThrow(/already in use/);
    // The platform operator has no window into a company's data.
    await expect(employees.listEmployees(tenantId)).rejects.toThrow();
  });

  it('a stranger with a Google account gets no access', async () => {
    expect(await googleSignIn('random@gmail.test')).toBeNull();
  });

  it('the invited owner signs in, becomes owner, and configures the company', async () => {
    const me = await googleSignIn('boss@acme.test');
    expect(me).toMatchObject({ role: 'owner', tenantId });
    expect((await tenants.getTenant(tenantId))?.ownerUid).toBe(me!.id);

    const branded = await tenants.updateBranding(tenantId, { appDisplayName: 'AcmeTrack', primaryColor: '#16a34a' });
    expect(branded.branding.appDisplayName).toBe('AcmeTrack');
    const policy = await tenants.updateSettings(tenantId, { lateCutoffMinutes: 600, maxGpsAccuracyMeters: 100 });
    expect(policy.settings.maxGpsAccuracyMeters).toBe(100);

    await tenants.inviteAdmin(tenantId, 'helper@acme.test', 'admin');
    await expect(tenants.inviteAdmin(tenantId, 'second-boss@acme.test', 'owner')).rejects.toThrow();
    const admins = await tenants.listAdmins(tenantId);
    expect(admins.map((a) => `${a.email}:${a.role}:${a.status}`)).toEqual([
      'boss@acme.test:owner:active',
      'helper@acme.test:admin:invited',
      'ops@acme.test:admin:invited',
    ]);
    await expect(tenants.removeAdmin(tenantId, 'boss@acme.test')).rejects.toThrow(/your own access/);
  });

  it('the owner creates an employee and stays signed in as owner', async () => {
    const created = await employees.createEmployee(tenantId, {
      fullName: 'Aarav Mehta',
      employeeCode: 'ft-101',
      phoneNumber: '+91 98112 23344',
      password: 'password123',
      assignedZone: 'North Zone',
    });
    employeeId = created.id;
    expect(created).toMatchObject({ employeeCode: 'FT-101', status: 'active', activeSessionId: null });
    expect((await auth.getCurrentUser())?.role).toBe('owner');

    await expect(
      employees.createEmployee(tenantId, { fullName: 'Dup Code', employeeCode: 'FT-101', phoneNumber: '+919800000001', password: 'password123' })
    ).rejects.toThrow(/Employee ID already exists/);
    await expect(
      employees.createEmployee(tenantId, { fullName: 'Dup Phone', employeeCode: 'FT-102', phoneNumber: '+919811223344', password: 'password123' })
    ).rejects.toThrow(/Mobile number already exists/);
    expect(await employees.listEmployees(tenantId)).toHaveLength(1);
  });

  it('the employee signs in by Employee ID, checks in once, and checks out', async () => {
    await auth.signOut();
    await expect(auth.signInEmployee(companyCode, 'FT-101', 'wrong-password')).rejects.toThrow(/Invalid/);
    await expect(auth.signInEmployee('NOPE-99', 'FT-101', 'password123')).rejects.toThrow(/Invalid/);
    await expect(auth.signInAdmin('boss@acme.test', 'password123')).rejects.toThrow();

    const me = await auth.signInEmployee(companyCode, 'ft-101', 'password123');
    expect(me).toMatchObject({ role: 'employee', tenantId, employeeId, employeeCode: 'FT-101' });

    await expect(
      attendance.checkIn({ tenantId, employeeId, location: { ...location, accuracyMeters: 400 }, photo })
    ).rejects.toThrow(/GPS accuracy/);

    const session = await attendance.checkIn({ tenantId, employeeId, location, photo, notes: 'On site' });
    sessionId = session.id;
    expect(session).toMatchObject({ sessionStatus: 'working', employeeId, checkOutAt: null, notes: 'On site' });
    expect(Math.abs(new Date(session.checkInAt).getTime() - Date.now())).toBeLessThan(60_000);
    expect(session.checkInPhoto?.previewUrl).toMatch(/^data:image\/jpeg/);
    expect(await attendance.getFullPhoto(tenantId, session.checkInPhoto!)).toMatch(/^data:image\/jpeg/);

    await expect(attendance.checkIn({ tenantId, employeeId, location, photo })).rejects.toThrow(/Already checked in/);
    expect(await attendance.listLogs(tenantId, { employeeId })).toHaveLength(1);
    // Employees cannot see the company-wide list or the directory.
    await expect(attendance.listLogs(tenantId)).rejects.toThrow();
    await expect(employees.listEmployees(tenantId)).rejects.toThrow();
    await expect(tenants.listAuditLogs(tenantId)).rejects.toThrow();

    const closed = await attendance.checkOut({ tenantId, sessionId, employeeId, location, photo, notes: 'Done' });
    expect(closed).toMatchObject({ sessionStatus: 'completed', notes: 'On site | Out: Done' });
    expect(closed.checkOutAt).not.toBeNull();
    await expect(attendance.checkOut({ tenantId, sessionId, employeeId, location, photo })).rejects.toThrow();
    expect((await employees.getEmployeeById(tenantId, employeeId))?.activeSessionId).toBeNull();
  });

  it('the employee can also sign in with their mobile number', async () => {
    await auth.signOut();
    const me = await auth.signInEmployee(companyCode, '+919811223344', 'password123');
    expect(me.employeeId).toBe(employeeId);
    await attendance.checkIn({ tenantId, employeeId, location, photo });
  });

  it('an invited admin runs day-to-day work but is refused owner-only actions', async () => {
    const me = await googleSignIn('ops@acme.test');
    expect(me).toMatchObject({ role: 'admin', tenantId });

    expect(await employees.listEmployees(tenantId)).toHaveLength(1);
    const logs = await attendance.listLogs(tenantId);
    expect(logs).toHaveLength(2);
    const open = logs.find((l) => l.sessionStatus === 'working')!;

    const corrected = await attendance.correctAttendance({
      tenantId,
      sessionId: open.id,
      checkOutAt: new Date(Date.now() + 60_000).toISOString(),
      reason: 'Forgot to check out',
    });
    expect(corrected).toMatchObject({ sessionStatus: 'completed', correctionCount: 1 });
    expect((await employees.getEmployeeById(tenantId, employeeId))?.activeSessionId).toBeNull();

    const edited = await employees.updateEmployee(tenantId, employeeId, { designation: 'Senior Tech', phoneNumber: '+919899999999' });
    expect(edited).toMatchObject({ designation: 'Senior Tech', phoneNumber: '+919899999999' });
    expect((await tenants.getUsage(tenantId)).attendanceRecordCount).toBe(2);
    expect((await tenants.listAuditLogs(tenantId, 50)).map((a) => a.action)).toContain('ATTENDANCE_CORRECTED');
    const month = new Date().toISOString().slice(0, 7);
    expect((await attendance.listDailySummaries(tenantId, month)).length).toBeGreaterThan(0);

    await expect(employees.deleteEmployee(tenantId, employeeId)).rejects.toThrow(/permission/);
    await expect(tenants.updateSettings(tenantId, { lateCutoffMinutes: 700 })).rejects.toThrow(/permission/);
    await expect(tenants.updateBranding(tenantId, { companyName: 'Hijacked' })).rejects.toThrow(/permission/);
    await expect(tenants.resetAttendanceData(tenantId)).rejects.toThrow(/permission/);
    await expect(tenants.inviteAdmin(tenantId, 'friend@acme.test', 'admin')).rejects.toThrow();
    await expect(tenants.listAdmins(tenantId)).rejects.toThrow();
  });

  it('a password reset gives the employee a new login; the old password stops working', async () => {
    await employees.resetEmployeePassword(tenantId, employeeId, 'new-password-9');
    expect((await auth.getCurrentUser())?.role).toBe('admin');
    await auth.signOut();
    await expect(auth.signInEmployee(companyCode, 'FT-101', 'password123')).rejects.toThrow(/Invalid/);
    const me = await auth.signInEmployee(companyCode, '+919899999999', 'new-password-9');
    expect(me.employeeId).toBe(employeeId);
    // History survives the reset.
    expect(await attendance.listLogs(tenantId, { employeeId })).toHaveLength(2);
  });

  it('a deactivated employee cannot sign in', async () => {
    await googleSignIn('ops@acme.test');
    await employees.deactivateEmployee(tenantId, employeeId);
    await auth.signOut();
    await expect(auth.signInEmployee(companyCode, 'FT-101', 'new-password-9')).rejects.toThrow(/deactivated/);
    await googleSignIn('ops@acme.test');
    await employees.reactivateEmployee(tenantId, employeeId);
  });

  it('the owner removes an admin, who loses access at once; then resets data and deletes the employee', async () => {
    await googleSignIn('boss@acme.test');
    await tenants.removeAdmin(tenantId, 'ops@acme.test');
    await tenants.removeAdmin(tenantId, 'helper@acme.test');
    expect((await tenants.listAdmins(tenantId)).map((a) => a.email)).toEqual(['boss@acme.test']);

    expect(await googleSignIn('ops@acme.test')).toBeNull();

    await googleSignIn('boss@acme.test');
    // Deleting only old attendance leaves newer days alone.
    expect(await tenants.resetAttendanceData(tenantId, '2000-01-01')).toEqual({ deletedRecords: 0 });
    expect(await attendance.listLogs(tenantId)).toHaveLength(2);
    expect(await tenants.resetAttendanceData(tenantId, '2999-01-01')).toEqual({ deletedRecords: 2 });
    expect(await attendance.listLogs(tenantId)).toHaveLength(0);
    expect(await tenants.resetAttendanceData(tenantId)).toEqual({ deletedRecords: 0 });
    expect(await attendance.listLogs(tenantId)).toHaveLength(0);
    await employees.deleteEmployee(tenantId, employeeId);
    expect(await employees.listEmployees(tenantId)).toHaveLength(0);
    await auth.signOut();
    await expect(auth.signInEmployee(companyCode, 'FT-101', 'new-password-9')).rejects.toThrow(/Invalid/);
  });

  it('a second company created by the SuperAdmin is isolated from the first', async () => {
    await googleSignIn('super@platform.test');
    const zenith = await platform.createTenant({
      companyName: 'Zenith Works',
      companyCode: 'ZENI-01',
      adminEmails: ['zed@zenith.test'],
    });
    const me = await googleSignIn('zed@zenith.test');
    expect(me).toMatchObject({ role: 'owner', tenantId: zenith.tenantId });
    await expect(tenants.getTenant(tenantId)).rejects.toThrow();
    await expect(employees.listEmployees(tenantId)).rejects.toThrow();
    // An owner cannot create further companies.
    await expect(
      platform.createTenant({ companyName: 'Side Co', companyCode: 'SIDE-01', adminEmails: ['x@side.test'] })
    ).rejects.toThrow();
  });

  it('SuperAdmin sees both companies and can replace an owner', async () => {
    await googleSignIn('super@platform.test');
    const listed = await platform.listTenants();
    expect(listed.map((t) => t.companyName)).toEqual(['Acme Field', 'Zenith Works']);
    const acme = listed.find((t) => t.id === tenantId)!;
    expect(acme.admins.map((a) => a.email)).toEqual(['boss@acme.test']);

    await tenants.removeAdmin(tenantId, 'boss@acme.test');
    await tenants.inviteAdmin(tenantId, 'newboss@acme.test', 'owner');
    expect((await googleSignIn('newboss@acme.test'))).toMatchObject({ role: 'owner', tenantId });
    expect(await googleSignIn('boss@acme.test')).toBeNull();
  });
});
