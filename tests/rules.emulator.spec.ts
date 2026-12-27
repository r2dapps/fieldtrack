/**
 * Executes firestore.rules against the real Firestore emulator.
 *
 * On the Spark plan the rules are the ONLY server-side protection, so every role boundary and
 * attendance invariant is exercised here with batches shaped exactly like the ones the app
 * sends (src/repositories/firebaseAdapter.ts).
 *
 * Run with:  npm run test:rules     (needs Java; skipped by plain `npm test`)
 */
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const PROJECT = 'demo-fieldtrack';
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST ?? '';
const [HOST, PORT] = [EMULATOR.split(':')[0], Number(EMULATOR.split(':')[1])];
const REST = `http://${EMULATOR}/v1/projects/${PROJECT}/databases/(default)/documents`;

const apps: FirebaseApp[] = [];
let appSeq = 0;

/** A Firestore client signed in as the given person (or signed out when omitted). */
function as(who?: { uid: string; email?: string; verified?: boolean; provider?: string }): Firestore {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'test' }, `app-${(appSeq += 1)}`);
  apps.push(app);
  const db = getFirestore(app);
  connectFirestoreEmulator(
    db,
    HOST,
    PORT,
    who
      ? {
          mockUserToken: {
            user_id: who.uid,
            sub: who.uid,
            email: who.email,
            email_verified: who.verified ?? true,
            firebase: { sign_in_provider: who.provider ?? 'google.com' },
          },
        }
      : undefined
  );
  return db;
}

function encode(value: unknown): Record<string, unknown> {
  if (value === null) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
  const fields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as object)) fields[k] = encode(v);
  return { mapValue: { fields } };
}

/** Writes a document bypassing the rules (the emulator's admin token). */
async function seed(path: string, data: Record<string, unknown>) {
  const res = await fetch(`${REST}/${path}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: (encode(data).mapValue as { fields: unknown }).fields }),
  });
  if (!res.ok) throw new Error(`seed ${path}: ${res.status} ${await res.text()}`);
}

const allowed = (p: Promise<unknown>) => expect(p).resolves.not.toThrow();
const denied = (p: Promise<unknown>) => expect(p).rejects.toMatchObject({ code: 'permission-denied' });

// ---- people
const SUPER = { uid: 'u-super', email: 'super@platform.test' };
const OWNER = { uid: 'u-owner', email: 'owner@acme.test' };
const ADMIN = { uid: 'u-admin', email: 'admin@acme.test' };
const EMP = { uid: 'u-emp1', email: 'e-aaa@emp.fieldtrack.internal', verified: false };
const EMP2 = { uid: 'u-emp2', email: 'e-bbb@emp.fieldtrack.internal', verified: false };
const OWNER2 = { uid: 'u-owner2', email: 'owner@other.test' };
const NOBODY = { uid: 'u-nobody', email: 'nobody@gmail.test' };

const T1 = 'tenantA';
const T2 = 'tenantB';

const SETTINGS = {
  timezone: 'Asia/Kolkata',
  lateCutoffMinutes: 570,
  maxGpsAccuracyMeters: 150,
  requirePhoneOtpVerification: false,
  requirePhotoWatermark: true,
  autoFlagIncompleteAfterHours: 16,
  retentionDays: 365,
};
const branding = (name: string) => ({
  appDisplayName: name,
  companyName: name,
  logoUrl: null,
  primaryColor: '#2563eb',
  secondaryColor: '#0f172a',
});
const tenantDoc = (id: string, code: string, ownerUid: string) => ({
  id,
  companyCode: code,
  ownerUid,
  branding: branding(id),
  settings: SETTINGS,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});
const employeeDoc = (id: string, tenantId: string, uid: string, extra: Record<string, unknown> = {}) => ({
  id,
  tenantId,
  uid,
  authEmail: `${uid}@emp.fieldtrack.internal`,
  employeeCode: id.toUpperCase(),
  fullName: `Employee ${id}`,
  email: '',
  phoneNumber: '+919800000000',
  phoneVerified: true,
  department: '',
  designation: '',
  assignedZone: '',
  status: 'active',
  activeSessionId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...extra,
});

const THUMB = 'data:image/jpeg;base64,AAAA';
const LOCATION = { latitude: 28.6, longitude: 77.2, accuracyMeters: 12, addressLabel: 'Site', capturedAt: 'x', isMockSuspected: false };

/** The exact check-in batch the app sends. `tweak` lets a test tamper with one part. */
function checkInBatch(
  db: Firestore,
  opts: {
    tenantId?: string;
    employeeId?: string;
    uid?: string;
    sessionId: string;
    session?: Record<string, unknown>;
    skipPhoto?: boolean;
    skipMarker?: boolean;
  }
) {
  const tenantId = opts.tenantId ?? T1;
  const employeeId = opts.employeeId ?? 'e1';
  const sid = opts.sessionId;
  const photoPath = `tenants/${tenantId}/attendance_photos/${sid}_in`;
  const batch = writeBatch(db);
  if (!opts.skipPhoto) {
    batch.set(doc(db, photoPath), {
      tenantId,
      employeeId,
      sessionId: sid,
      kind: 'in',
      dataUrl: THUMB,
      sizeBytes: 26,
      createdAt: serverTimestamp(),
    });
  }
  batch.set(doc(db, `tenants/${tenantId}/attendance_sessions/${sid}`), {
    id: sid,
    tenantId,
    employeeId,
    employeeUid: opts.uid ?? EMP.uid,
    employeeCode: 'E1',
    workDate: '2026-12-26',
    checkInAt: serverTimestamp(),
    checkOutAt: null,
    checkInClientAt: 'x',
    checkOutClientAt: null,
    checkInLocation: LOCATION,
    checkOutLocation: null,
    checkInPhoto: { storagePath: photoPath, previewUrl: THUMB, watermarkPath: null, watermarkPreviewUrl: null, sizeBytes: 26, mimeType: 'image/jpeg', capturedAt: 'x' },
    checkOutPhoto: null,
    durationMinutes: null,
    sessionStatus: 'working',
    punctuality: 'on_time',
    notes: '',
    correctionCount: 0,
    updatedAt: serverTimestamp(),
    ...opts.session,
  });
  if (!opts.skipMarker) {
    batch.update(doc(db, `tenants/${tenantId}/employees/${employeeId}`), { activeSessionId: sid, updatedAt: 'now' });
  }
  return batch.commit();
}

function checkOutBatch(db: Firestore, sid: string, session: Record<string, unknown> = {}) {
  const photoPath = `tenants/${T1}/attendance_photos/${sid}_out`;
  const batch = writeBatch(db);
  batch.set(doc(db, photoPath), {
    tenantId: T1,
    employeeId: 'e1',
    sessionId: sid,
    kind: 'out',
    dataUrl: THUMB,
    sizeBytes: 26,
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, `tenants/${T1}/attendance_sessions/${sid}`), {
    checkOutAt: serverTimestamp(),
    checkOutClientAt: 'x',
    checkOutLocation: LOCATION,
    checkOutPhoto: { storagePath: photoPath, previewUrl: THUMB, watermarkPath: null, watermarkPreviewUrl: null, sizeBytes: 26, mimeType: 'image/jpeg', capturedAt: 'x' },
    durationMinutes: 5,
    sessionStatus: 'completed',
    notes: '',
    updatedAt: serverTimestamp(),
    ...session,
  });
  batch.update(doc(db, `tenants/${T1}/employees/e1`), { activeSessionId: null, updatedAt: 'now' });
  return batch.commit();
}

const audit = (db: Firestore, tenantId: string, actor: { uid: string }, actorRole: string) => ({
  ref: doc(collection(db, `tenants/${tenantId}/audit_logs`)),
  data: { tenantId, actorUid: actor.uid, actorRole, action: 'X', targetType: 't', targetId: 'i', summary: 's', createdAt: serverTimestamp() },
});

describe.skipIf(!EMULATOR)('firestore.rules (emulator)', () => {
  beforeEach(async () => {
    await fetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
    await seed(`platform_admins/${SUPER.email}`, { note: 'seeded in console' });
    await seed(`tenants/${T1}`, tenantDoc(T1, 'ACME-01', OWNER.uid));
    await seed(`tenants/${T2}`, tenantDoc(T2, 'OTHR-01', OWNER2.uid));
    await seed('company_codes/ACME-01', { tenantId: T1, companyCode: 'ACME-01' });
    await seed(`users/${OWNER.uid}`, { uid: OWNER.uid, tenantId: T1, role: 'owner', email: OWNER.email });
    await seed(`users/${ADMIN.uid}`, { uid: ADMIN.uid, tenantId: T1, role: 'admin', email: ADMIN.email });
    await seed(`users/${OWNER2.uid}`, { uid: OWNER2.uid, tenantId: T2, role: 'owner', email: OWNER2.email });
    await seed(`users/${EMP.uid}`, { uid: EMP.uid, tenantId: T1, role: 'employee', employeeId: 'e1' });
    await seed(`users/${EMP2.uid}`, { uid: EMP2.uid, tenantId: T1, role: 'employee', employeeId: 'e2' });
    await seed(`tenants/${T1}/employees/e1`, employeeDoc('e1', T1, EMP.uid));
    await seed(`tenants/${T1}/employees/e2`, employeeDoc('e2', T1, EMP2.uid));
  });

  afterAll(async () => {
    await Promise.all(apps.map((a) => deleteApp(a)));
  });

  // ------------------------------------------------------------------ platform
  describe('SuperAdmin', () => {
    const createCompany = (db: Firestore, actor: { uid: string }, id = 'tenantNew', code = 'NEWC-01') => {
      const batch = writeBatch(db);
      batch.set(doc(db, `tenants/${id}`), tenantDoc(id, code, ''));
      batch.set(doc(db, `company_codes/${code}`), { tenantId: id, companyCode: code, createdAt: 'now' });
      batch.set(doc(db, 'admin_invites/boss@new.test'), {
        email: 'boss@new.test',
        tenantId: id,
        role: 'owner',
        invitedByUid: actor.uid,
        createdAt: serverTimestamp(),
      });
      const a = audit(db, id, actor, 'superadmin');
      batch.set(a.ref, a.data);
      return batch.commit();
    };

    it('creates a company with its code, owner invitation and audit entry', async () => {
      await allowed(createCompany(as(SUPER), SUPER));
      await allowed(getDocs(collection(as(SUPER), 'tenants')));
    });

    it('is the only one who can do so, and cannot reuse a company code', async () => {
      await denied(createCompany(as(OWNER), OWNER));
      await denied(createCompany(as(NOBODY), NOBODY));
      await denied(createCompany(as(SUPER), SUPER, 'tenantNew', 'ACME-01'));
      await denied(createCompany(as({ ...SUPER, verified: false }), SUPER));
    });

    it('has no access to a company\'s employees, attendance or photos', async () => {
      const db = as(SUPER);
      await denied(getDocs(collection(db, `tenants/${T1}/employees`)));
      await denied(getDocs(collection(db, `tenants/${T1}/attendance_sessions`)));
      await denied(getDoc(doc(db, `tenants/${T1}/attendance_photos/x_in`)));
    });

    it('sees only the usage totals a company reports about itself', async () => {
      const usage = (tenantId: string, extra: Record<string, unknown> = {}) => ({
        tenantId,
        employeeCount: 3,
        attendanceRecordCount: 10,
        photoCount: 20,
        photoBytes: 400000,
        updatedAt: serverTimestamp(),
        ...extra,
      });
      await allowed(setDoc(doc(as(OWNER), `tenant_usage/${T1}`), usage(T1)));
      await allowed(setDoc(doc(as(ADMIN), `tenant_usage/${T1}`), usage(T1, { employeeCount: 4 })));
      await allowed(getDocs(collection(as(SUPER), 'tenant_usage')));
      // Not for another company, not by employees or the operator, and only the known numbers.
      await denied(setDoc(doc(as(OWNER), `tenant_usage/${T2}`), usage(T2)));
      await denied(setDoc(doc(as(EMP), `tenant_usage/${T1}`), usage(T1)));
      await denied(setDoc(doc(as(SUPER), `tenant_usage/${T1}`), usage(T1)));
      await denied(setDoc(doc(as(OWNER), `tenant_usage/${T1}`), usage(T1, { note: 'x' })));
      await denied(setDoc(doc(as(OWNER), `tenant_usage/${T1}`), usage(T1, { photoBytes: -1 })));
      await denied(getDocs(collection(as(OWNER), 'tenant_usage')));
      await denied(getDoc(doc(as(EMP), `tenant_usage/${T1}`)));
    });

    it('can rename, suspend and reactivate a company; suspension locks everyone in it out', async () => {
      const db = as(SUPER);
      const ref = doc(db, `tenants/${T1}`);
      const branding = { appDisplayName: 'Acme', companyName: 'Acme Renamed', logoUrl: null, primaryColor: '#112233', secondaryColor: '#0f172a' };
      await allowed(updateDoc(ref, { branding, updatedAt: 'now' }));
      // Not the attendance policy, the code or the owner seat; and nobody else may suspend.
      await denied(updateDoc(ref, { 'settings.retentionDays': 1, updatedAt: 'now' }));
      await denied(updateDoc(ref, { companyCode: 'OTHER-01', updatedAt: 'now' }));
      await denied(updateDoc(ref, { status: 'deleting', updatedAt: 'now' }));
      await denied(updateDoc(doc(as(OWNER), `tenants/${T1}`), { status: 'suspended', updatedAt: 'now' }));

      await allowed(getDocs(collection(as(OWNER), `tenants/${T1}/employees`)));
      await allowed(updateDoc(ref, { status: 'suspended', updatedAt: 'now' }));
      await denied(getDocs(collection(as(OWNER), `tenants/${T1}/employees`)));
      await denied(getDocs(collection(as(ADMIN), `tenants/${T1}/attendance_sessions`)));
      await denied(getDoc(doc(as(EMP), `tenants/${T1}/employees/emp1`)));
      // Members can still read the company document, to be told it is paused.
      await allowed(getDoc(doc(as(OWNER), `tenants/${T1}`)));
      await allowed(updateDoc(ref, { status: 'active', updatedAt: 'now' }));
      await allowed(getDocs(collection(as(OWNER), `tenants/${T1}/employees`)));
    });

    it('can delete a company only after its owner is removed, freeing its code', async () => {
      const db = as(SUPER);
      await allowed(createCompany(db, SUPER));
      // A company with an owner cannot be deleted, and a code cannot be freed on its own.
      await denied(deleteDoc(doc(db, `tenants/${T1}`)));
      await denied(deleteDoc(doc(db, 'company_codes/NEWC-01')));
      await denied(deleteDoc(doc(as(OWNER), 'tenants/tenantNew')));
      const batch = writeBatch(db);
      batch.delete(doc(db, 'admin_invites/boss@new.test'));
      batch.delete(doc(db, 'company_codes/NEWC-01'));
      batch.delete(doc(db, 'tenant_usage/tenantNew'));
      batch.delete(doc(db, 'tenants/tenantNew'));
      await allowed(batch.commit());
    });

    it('cannot be self-appointed: platform_admins is not writable from any client', async () => {
      await denied(setDoc(doc(as(OWNER), `platform_admins/${OWNER.email}`), { a: 1 }));
      await denied(setDoc(doc(as(SUPER), 'platform_admins/friend@x.test'), { a: 1 }));
      await denied(getDocs(collection(as(SUPER), 'platform_admins')));
    });

    it('can remove a company owner and vacate the owner seat', async () => {
      const db = as(SUPER);
      const batch = writeBatch(db);
      batch.delete(doc(db, `users/${OWNER.uid}`));
      batch.update(doc(db, `tenants/${T1}`), { ownerUid: '', updatedAt: 'now' });
      await allowed(batch.commit());
      await denied(getDocs(collection(as(OWNER), `tenants/${T1}/employees`)));
    });
  });

  // ------------------------------------------------------------------ invitations
  describe('invitations', () => {
    const INVITEE = { uid: 'u-new', email: 'new@acme.test' };

    const accept = (
      db: Firestore,
      who: { uid: string; email: string },
      profile: Record<string, unknown>,
      opts: { keepInvite?: boolean; takeOwnerSeat?: string } = {}
    ) => {
      const batch = writeBatch(db);
      batch.set(doc(db, `users/${who.uid}`), { uid: who.uid, email: who.email, displayName: 'New', createdAt: serverTimestamp(), ...profile });
      if (!opts.keepInvite) batch.delete(doc(db, `admin_invites/${who.email}`));
      if (opts.takeOwnerSeat) batch.update(doc(db, `tenants/${opts.takeOwnerSeat}`), { ownerUid: who.uid, updatedAt: 'now' });
      return batch.commit();
    };

    it('owner invites an admin; the invitee gets exactly the invited role and company', async () => {
      await allowed(
        setDoc(doc(as(OWNER), `admin_invites/${INVITEE.email}`), {
          email: INVITEE.email, tenantId: T1, role: 'admin', invitedByUid: OWNER.uid, createdAt: serverTimestamp(),
        })
      );
      await denied(accept(as(INVITEE), INVITEE, { tenantId: T1, role: 'owner' }));
      await denied(accept(as(INVITEE), INVITEE, { tenantId: T2, role: 'admin' }));
      await denied(accept(as(INVITEE), INVITEE, { tenantId: T1, role: 'admin' }, { keepInvite: true }));
      await denied(accept(as({ ...INVITEE, verified: false }), INVITEE, { tenantId: T1, role: 'admin' }));
      await denied(accept(as(NOBODY), { uid: NOBODY.uid, email: INVITEE.email }, { tenantId: T1, role: 'admin' }));

      await allowed(accept(as(INVITEE), INVITEE, { tenantId: T1, role: 'admin' }));
      await allowed(getDocs(collection(as(INVITEE), `tenants/${T1}/employees`)));
      // The invitation is single-use.
      await denied(accept(as(INVITEE), INVITEE, { tenantId: T1, role: 'admin' }));
    });

    it('only the right people can invite, and an owner can never mint another owner', async () => {
      const invite = (db: Firestore, actor: { uid: string }, tenantId: string, role: string, email = 'x@y.test') =>
        setDoc(doc(db, `admin_invites/${email}`), { email, tenantId, role, invitedByUid: actor.uid, createdAt: serverTimestamp() });
      await denied(invite(as(OWNER), OWNER, T1, 'owner'));
      await denied(invite(as(OWNER), OWNER, T2, 'admin'));
      await denied(invite(as(ADMIN), ADMIN, T1, 'admin'));
      await denied(invite(as(EMP), EMP, T1, 'admin'));
      await denied(invite(as(NOBODY), NOBODY, T1, 'admin'));
      // T1 already has an owner, so even the platform cannot invite a second one.
      await denied(invite(as(SUPER), SUPER, T1, 'owner'));
      await allowed(invite(as(SUPER), SUPER, T1, 'admin'));
    });

    it('an invited owner takes the empty owner seat, once', async () => {
      await seed('tenants/tenantC', tenantDoc('tenantC', 'CCCC-01', ''));
      await seed(`admin_invites/${INVITEE.email}`, { email: INVITEE.email, tenantId: 'tenantC', role: 'owner', invitedByUid: SUPER.uid });
      // Must actually take the seat, and nobody without the invite can grab it.
      await denied(accept(as(INVITEE), INVITEE, { tenantId: 'tenantC', role: 'owner' }));
      await denied(updateDoc(doc(as(NOBODY), 'tenants/tenantC'), { ownerUid: NOBODY.uid, updatedAt: 'now' }));
      await allowed(accept(as(INVITEE), INVITEE, { tenantId: 'tenantC', role: 'owner' }, { takeOwnerSeat: 'tenantC' }));
      await allowed(updateDoc(doc(as(INVITEE), 'tenants/tenantC'), { branding: branding('Renamed'), updatedAt: 'now' }));
    });

    it('nobody can grant themselves a role without an invitation', async () => {
      const db = as(NOBODY);
      for (const role of ['owner', 'admin', 'employee']) {
        await denied(setDoc(doc(db, `users/${NOBODY.uid}`), { uid: NOBODY.uid, tenantId: T1, role, email: NOBODY.email }));
      }
      await denied(updateDoc(doc(as(ADMIN), `users/${ADMIN.uid}`), { role: 'owner' }));
      await denied(updateDoc(doc(as(EMP), `users/${EMP.uid}`), { role: 'admin' }));
    });
  });

  // ------------------------------------------------------------------ platform sign-in method
  describe('platform access needs a Google sign-in', () => {
    it('a password sign-in gets no platform powers, even with a listed, verified email', async () => {
      const viaPassword = as({ ...SUPER, provider: 'password' });
      await denied(getDocs(collection(viaPassword, 'tenants')));
      await denied(getDoc(doc(viaPassword, `tenants/${T1}`)));
      await denied(setDoc(doc(viaPassword, 'tenants/tenantPw'), tenantDoc('tenantPw', 'PWPW-01', '')));
      await allowed(getDocs(collection(as(SUPER), 'tenants')));
    });
  });

  // ------------------------------------------------------------------ sign-up
  describe('self-service company registration is closed', () => {
    const register = (db: Firestore, who: { uid: string; email: string }, id: string, code: string) => {
      const batch = writeBatch(db);
      batch.set(doc(db, `tenants/${id}`), tenantDoc(id, code, who.uid));
      batch.set(doc(db, `company_codes/${code}`), { tenantId: id, companyCode: code, createdAt: 'now' });
      batch.set(doc(db, `users/${who.uid}`), { uid: who.uid, tenantId: id, role: 'owner', email: who.email, displayName: 'Me', createdAt: serverTimestamp() });
      return batch.commit();
    };

    it('nobody but the platform operator can create a company', async () => {
      const me = { uid: 'u-reg', email: 'reg@new.test', verified: true };
      const db = as(me);
      await denied(register(db, me, 'tenantReg', 'REGS-01'));
      await denied(register(as(OWNER), OWNER, 'tenantSecond', 'SECD-01'));
      await denied(register(as(ADMIN), ADMIN, 'tenantThird', 'THRD-01'));
      await denied(setDoc(doc(db, 'tenants/tenantLoose'), tenantDoc('tenantLoose', 'LOOS-01', me.uid)));
      await denied(setDoc(doc(db, 'tenants/tenantLoose'), tenantDoc('tenantLoose', 'LOOS-01', '')));
      await denied(setDoc(doc(db, 'company_codes/LOOS-01'), { tenantId: T1, companyCode: 'LOOS-01', createdAt: 'now' }));
      await denied(setDoc(doc(db, `users/${me.uid}`), { uid: me.uid, tenantId: T1, role: 'owner', email: me.email }));
    });
  });

  // ------------------------------------------------------------------ company settings
  describe('company settings', () => {
    it('owner edits branding and policy; nobody edits anything else', async () => {
      const owner = as(OWNER);
      await allowed(updateDoc(doc(owner, `tenants/${T1}`), { branding: branding('New Name'), updatedAt: 'now' }));
      await allowed(updateDoc(doc(owner, `tenants/${T1}`), { settings: { ...SETTINGS, lateCutoffMinutes: 600 }, updatedAt: 'now' }));
      await denied(updateDoc(doc(owner, `tenants/${T1}`), { companyCode: 'HACK-01' }));
      await denied(updateDoc(doc(owner, `tenants/${T1}`), { ownerUid: ADMIN.uid }));
      await denied(updateDoc(doc(owner, `tenants/${T1}`), { settings: { ...SETTINGS, maxGpsAccuracyMeters: 9_999_999 } }));
      await denied(updateDoc(doc(as(ADMIN), `tenants/${T1}`), { branding: branding('Admin Name'), updatedAt: 'now' }));
      await denied(updateDoc(doc(as(OWNER2), `tenants/${T1}`), { branding: branding('Other'), updatedAt: 'now' }));
      await denied(deleteDoc(doc(owner, `tenants/${T1}`)));
    });
  });

  // ------------------------------------------------------------------ employees
  describe('employee directory', () => {
    const createEmployee = (db: Firestore, actor: { uid: string }, role: string, tenantId = T1, profileRole = 'employee') => {
      const batch = writeBatch(db);
      batch.set(doc(db, `tenants/${tenantId}/employees/e9`), employeeDoc('e9', tenantId, 'u-emp9'));
      batch.set(doc(db, 'users/u-emp9'), { uid: 'u-emp9', tenantId, role: profileRole, employeeId: 'e9', displayName: 'Nine', createdAt: serverTimestamp() });
      batch.set(doc(db, `login_identifiers/${tenantId}:code:E9`), { tenantId, employeeId: 'e9', authEmail: 'e-9@emp.fieldtrack.internal', type: 'employee_code' });
      batch.set(doc(db, `login_identifiers/${tenantId}:phone:+919811111111`), { tenantId, employeeId: 'e9', authEmail: 'e-9@emp.fieldtrack.internal', type: 'phone' });
      const a = audit(db, tenantId, actor, role);
      batch.set(a.ref, a.data);
      return batch.commit();
    };

    it('owner and admin can create an employee with login look-ups', async () => {
      await allowed(createEmployee(as(ADMIN), ADMIN, 'admin'));
      // The login screen can resolve one identifier without being signed in, but not list them.
      const anon = as();
      expect((await getDoc(doc(anon, `login_identifiers/${T1}:code:E9`))).exists()).toBe(true);
      await denied(getDocs(collection(anon, 'login_identifiers')));
      expect((await getDoc(doc(anon, 'company_codes/ACME-01'))).data()?.tenantId).toBe(T1);
    });

    it('cannot be used to mint admins, reach another company, or be done by employees', async () => {
      await denied(createEmployee(as(ADMIN), ADMIN, 'admin', T1, 'admin'));
      await denied(createEmployee(as(ADMIN), ADMIN, 'admin', T1, 'owner'));
      await denied(createEmployee(as(ADMIN), ADMIN, 'admin', T2));
      await denied(createEmployee(as(EMP), EMP, 'employee'));
      await denied(createEmployee(as(OWNER2), OWNER2, 'owner', T1));
      // A profile that does not point at a real employee record is refused.
      await denied(setDoc(doc(as(ADMIN), 'users/u-ghost'), { uid: 'u-ghost', tenantId: T1, role: 'employee', employeeId: 'missing' }));
    });

    it('admin edits and deactivates; only the owner deletes', async () => {
      const admin = as(ADMIN);
      await allowed(updateDoc(doc(admin, `tenants/${T1}/employees/e2`), { status: 'inactive', updatedAt: 'now' }));
      await denied(updateDoc(doc(admin, `tenants/${T1}/employees/e2`), { tenantId: T2 }));
      // Salary per hour: managers set it, it must be a sensible number, employees never can.
      await allowed(updateDoc(doc(admin, `tenants/${T1}/employees/e2`), { hourlyRate: 120.5, updatedAt: 'now' }));
      await denied(updateDoc(doc(admin, `tenants/${T1}/employees/e2`), { hourlyRate: -1, updatedAt: 'now' }));
      await denied(updateDoc(doc(admin, `tenants/${T1}/employees/e2`), { hourlyRate: 'lots', updatedAt: 'now' }));
      await denied(updateDoc(doc(as(EMP2), `tenants/${T1}/employees/e2`), { hourlyRate: 9999, updatedAt: 'now' }));
      await denied(updateDoc(doc(admin, `tenants/${T1}/employees/e2`), { activeSessionId: 'forged' }));
      await denied(deleteDoc(doc(admin, `tenants/${T1}/employees/e2`)));
      await allowed(deleteDoc(doc(as(OWNER), `tenants/${T1}/employees/e2`)));
    });

    it('employees see only themselves and cannot edit their profile', async () => {
      const emp = as(EMP);
      await allowed(getDoc(doc(emp, `tenants/${T1}/employees/e1`)));
      await denied(getDoc(doc(emp, `tenants/${T1}/employees/e2`)));
      await denied(getDocs(collection(emp, `tenants/${T1}/employees`)));
      await denied(updateDoc(doc(emp, `tenants/${T1}/employees/e1`), { status: 'active', fullName: 'Hacked' }));
      await denied(updateDoc(doc(emp, `tenants/${T1}/employees/e1`), { activeSessionId: 'ghost', updatedAt: 'now' }));
      await denied(getDocs(collection(emp, `tenants/${T1}/audit_logs`)));
    });

    it('password reset swaps the login and the old login loses access immediately', async () => {
      const admin = as(ADMIN);
      const batch = writeBatch(admin);
      batch.update(doc(admin, `tenants/${T1}/employees/e1`), { uid: 'u-emp1-new', authEmail: 'e-new@emp.fieldtrack.internal', updatedAt: 'now' });
      batch.set(doc(admin, 'users/u-emp1-new'), { uid: 'u-emp1-new', tenantId: T1, role: 'employee', employeeId: 'e1', displayName: 'E', createdAt: serverTimestamp() });
      batch.delete(doc(admin, `users/${EMP.uid}`));
      batch.set(doc(admin, `login_identifiers/${T1}:code:E1`), { tenantId: T1, employeeId: 'e1', authEmail: 'e-new@emp.fieldtrack.internal', type: 'employee_code' });
      await allowed(batch.commit());
      await denied(getDoc(doc(as(EMP), `tenants/${T1}/employees/e1`)));
      await allowed(getDoc(doc(as({ uid: 'u-emp1-new' }), `tenants/${T1}/employees/e1`)));
    });
  });

  // ------------------------------------------------------------------ revocation
  describe('removing an admin', () => {
    it('owner removes an admin and access ends at once; admins cannot remove anyone above them', async () => {
      await allowed(getDocs(collection(as(ADMIN), `tenants/${T1}/employees`)));
      await denied(deleteDoc(doc(as(ADMIN), `users/${OWNER.uid}`)));
      await denied(deleteDoc(doc(as(ADMIN), `users/${ADMIN.uid}`)));
      await denied(deleteDoc(doc(as(OWNER2), `users/${ADMIN.uid}`)));
      await denied(deleteDoc(doc(as(OWNER), `users/${OWNER.uid}`)));

      await allowed(deleteDoc(doc(as(OWNER), `users/${ADMIN.uid}`)));
      await denied(getDocs(collection(as(ADMIN), `tenants/${T1}/employees`)));
      await denied(getDoc(doc(as(ADMIN), `tenants/${T1}`)));
    });

    it('owner can list the admins of their own company only', async () => {
      await allowed(getDocs(query(collection(as(OWNER), 'users'), where('tenantId', '==', T1))));
      await denied(getDocs(query(collection(as(OWNER), 'users'), where('tenantId', '==', T2))));
      await denied(getDocs(collection(as(OWNER), 'users')));
      await denied(getDocs(query(collection(as(ADMIN), 'users'), where('tenantId', '==', T1))));
      await allowed(getDocs(query(collection(as(SUPER), 'users'), where('role', 'in', ['owner', 'admin']))));
    });
  });

  // ------------------------------------------------------------------ attendance
  describe('check-in', () => {
    it('accepts a complete punch and stamps it with the server clock', async () => {
      await allowed(checkInBatch(as(EMP), { sessionId: 's1' }));
      const snap = await getDoc(doc(as(OWNER), `tenants/${T1}/attendance_sessions/s1`));
      expect(snap.data()?.checkInAt).toBeInstanceOf(Timestamp);
      expect(Math.abs((snap.data()?.checkInAt as Timestamp).toMillis() - Date.now())).toBeLessThan(60_000);
    });

    it('refuses a second punch while checked in', async () => {
      await allowed(checkInBatch(as(EMP), { sessionId: 's1' }));
      await denied(checkInBatch(as(EMP), { sessionId: 's2' }));
    });

    it('refuses a forged time, a missing selfie, weak GPS or a missing marker', async () => {
      const emp = as(EMP);
      await denied(checkInBatch(emp, { sessionId: 's1', session: { checkInAt: Timestamp.fromDate(new Date('2026-12-26T03:00:00Z')) } }));
      await denied(checkInBatch(emp, { sessionId: 's1', skipPhoto: true }));
      await denied(checkInBatch(emp, { sessionId: 's1', skipMarker: true }));
      await denied(checkInBatch(emp, { sessionId: 's1', session: { checkInLocation: { ...LOCATION, accuracyMeters: 900 } } }));
      await denied(checkInBatch(emp, { sessionId: 's1', session: { checkInLocation: { ...LOCATION, latitude: 123 } } }));
      await denied(checkInBatch(emp, { sessionId: 's1', session: { checkInLocation: { ...LOCATION, isMockSuspected: true } } }));
      await denied(checkInBatch(emp, { sessionId: 's1', session: { checkInLocation: { ...LOCATION, source: 'made_up' } } }));
      await denied(checkInBatch(emp, { sessionId: 's1', session: { sessionStatus: 'completed' } }));
      await denied(checkInBatch(emp, { sessionId: 's1', session: { correctionCount: 3 } }));
      await denied(checkInBatch(emp, { sessionId: 's1', session: { checkInPhoto: null } }));
    });

    it('when the company requires the Android app, browser check-ins and check-outs are refused', async () => {
      const emp = as(EMP);
      await allowed(checkInBatch(emp, { sessionId: 's1' })); // from a browser, before the policy
      await allowed(
        updateDoc(doc(as(OWNER), `tenants/${T1}`), { settings: { ...SETTINGS, requireAppCheckIn: true }, updatedAt: 'now' })
      );
      await denied(checkOutBatch(emp, 's1'));
      await denied(checkOutBatch(emp, 's1', { checkOutLocation: { ...LOCATION, source: 'android_app', isMockSuspected: true } }));
      await allowed(checkOutBatch(emp, 's1', { checkOutLocation: { ...LOCATION, source: 'android_app' } }));

      await denied(checkInBatch(emp, { sessionId: 's2' }));
      await denied(checkInBatch(emp, { sessionId: 's2', session: { checkInLocation: { ...LOCATION, source: 'browser' } } }));
      await allowed(checkInBatch(emp, { sessionId: 's2', session: { checkInLocation: { ...LOCATION, source: 'android_app' } } }));
    });

    it('refuses punching for someone else, for another company, or by a manager', async () => {
      await denied(checkInBatch(as(EMP), { sessionId: 's1', employeeId: 'e2' }));
      await denied(checkInBatch(as(EMP), { sessionId: 's1', tenantId: T2 }));
      await denied(checkInBatch(as(ADMIN), { sessionId: 's1', uid: ADMIN.uid }));
      await denied(checkInBatch(as(OWNER), { sessionId: 's1', uid: OWNER.uid }));
      await denied(checkInBatch(as(), { sessionId: 's1' }));
    });

    it('refuses a deactivated employee', async () => {
      await allowed(updateDoc(doc(as(ADMIN), `tenants/${T1}/employees/e1`), { status: 'inactive', updatedAt: 'now' }));
      await denied(checkInBatch(as(EMP), { sessionId: 's1' }));
    });

    it('a selfie cannot be stored on its own or overwritten', async () => {
      const emp = as(EMP);
      await denied(
        setDoc(doc(emp, `tenants/${T1}/attendance_photos/loose_in`), {
          tenantId: T1, employeeId: 'e1', sessionId: 'loose', kind: 'in', dataUrl: THUMB, sizeBytes: 26, createdAt: serverTimestamp(),
        })
      );
      await allowed(checkInBatch(emp, { sessionId: 's1' }));
      await denied(updateDoc(doc(emp, `tenants/${T1}/attendance_photos/s1_in`), { dataUrl: 'data:image/jpeg;base64,BBBB' }));
      await denied(deleteDoc(doc(as(ADMIN), `tenants/${T1}/attendance_photos/s1_in`)));
      await denied(getDoc(doc(as(EMP2), `tenants/${T1}/attendance_photos/s1_in`)));
      await allowed(getDoc(doc(as(ADMIN), `tenants/${T1}/attendance_photos/s1_in`)));
    });
  });

  describe('check-out', () => {
    beforeEach(async () => {
      await checkInBatch(as(EMP), { sessionId: 's1' });
    });

    it('closes the open session once, then allows a new check-in', async () => {
      await allowed(checkOutBatch(as(EMP), 's1'));
      await denied(checkOutBatch(as(EMP), 's1'));
      await allowed(checkInBatch(as(EMP), { sessionId: 's2' }));
    });

    it('cannot rewrite the check-in, forge the time, or clear the marker without checking out', async () => {
      const emp = as(EMP);
      await denied(checkOutBatch(emp, 's1', { checkInAt: Timestamp.fromDate(new Date('2026-12-26T03:00:00Z')) }));
      await denied(checkOutBatch(emp, 's1', { punctuality: 'on_time', workDate: '2026-12-25' }));
      await denied(checkOutBatch(emp, 's1', { checkOutAt: Timestamp.fromDate(new Date('2026-12-26T18:00:00Z')) }));
      await denied(checkOutBatch(emp, 's1', { sessionStatus: 'working' }));
      await denied(updateDoc(doc(emp, `tenants/${T1}/employees/e1`), { activeSessionId: null, updatedAt: 'now' }));
      await denied(updateDoc(doc(emp, `tenants/${T1}/attendance_sessions/s1`), { checkInLocation: LOCATION }));
      await denied(deleteDoc(doc(emp, `tenants/${T1}/attendance_sessions/s1`)));
    });

    it('employees read only their own sessions', async () => {
      const sessions = (db: Firestore) => collection(db, `tenants/${T1}/attendance_sessions`);
      await allowed(getDocs(query(sessions(as(EMP)), where('employeeId', '==', 'e1'))));
      await denied(getDocs(sessions(as(EMP))));
      await denied(getDocs(query(sessions(as(EMP2)), where('employeeId', '==', 'e1'))));
      await denied(getDoc(doc(as(EMP2), `tenants/${T1}/attendance_sessions/s1`)));
      await allowed(getDocs(sessions(as(ADMIN))));
      await denied(getDocs(sessions(as(OWNER2))));
    });
  });

  describe('corrections, audit log and reset', () => {
    beforeEach(async () => {
      await checkInBatch(as(EMP), { sessionId: 's1' });
    });

    const correction = (extra: Record<string, unknown> = {}) => ({
      checkInAt: Timestamp.fromDate(new Date('2026-12-26T03:30:00Z')),
      checkOutAt: Timestamp.fromDate(new Date('2026-12-26T12:30:00Z')),
      durationMinutes: 540,
      sessionStatus: 'completed',
      punctuality: 'on_time',
      correctionCount: 1,
      notes: 'Admin edit: forgot to check out',
      updatedAt: serverTimestamp(),
      ...extra,
    });

    it('owner/admin can correct times, every correction is counted, evidence is immutable', async () => {
      const ref = (db: Firestore) => doc(db, `tenants/${T1}/attendance_sessions/s1`);
      await denied(updateDoc(ref(as(ADMIN)), correction({ correctionCount: 0 })));
      await denied(updateDoc(ref(as(ADMIN)), correction({ checkInLocation: { ...LOCATION, latitude: 1 } })));
      await denied(updateDoc(ref(as(ADMIN)), correction({ employeeId: 'e2' })));
      await denied(updateDoc(ref(as(ADMIN)), correction({ checkInPhoto: null })));
      await denied(updateDoc(ref(as(EMP)), correction()));
      await denied(updateDoc(ref(as(OWNER2)), correction()));

      const admin = as(ADMIN);
      const batch = writeBatch(admin);
      batch.update(ref(admin), correction());
      batch.update(doc(admin, `tenants/${T1}/employees/e1`), { activeSessionId: null, updatedAt: 'now' });
      const a = audit(admin, T1, ADMIN, 'admin');
      batch.set(a.ref, a.data);
      await allowed(batch.commit());
      await allowed(checkInBatch(as(EMP), { sessionId: 's2' }));
    });

    it('audit entries cannot be forged, edited or deleted', async () => {
      const admin = as(ADMIN);
      const good = audit(admin, T1, ADMIN, 'admin');
      await allowed(setDoc(good.ref, good.data));
      await denied(setDoc(audit(admin, T1, OWNER, 'admin').ref, audit(admin, T1, OWNER, 'admin').data));
      await denied(setDoc(audit(admin, T1, ADMIN, 'owner').ref, audit(admin, T1, ADMIN, 'owner').data));
      await denied(setDoc(audit(admin, T2, ADMIN, 'admin').ref, audit(admin, T2, ADMIN, 'admin').data));
      await denied(setDoc(audit(admin, T1, ADMIN, 'admin').ref, { ...good.data, createdAt: Timestamp.fromDate(new Date('2020-01-01')) }));
      await denied(updateDoc(good.ref, { summary: 'rewritten' }));
      await denied(deleteDoc(doc(as(OWNER), good.ref.path)));
      const emp = as(EMP);
      await denied(setDoc(audit(emp, T1, EMP, 'employee').ref, audit(emp, T1, EMP, 'employee').data));
    });

    it('only the owner can reset attendance data', async () => {
      await denied(deleteDoc(doc(as(ADMIN), `tenants/${T1}/attendance_sessions/s1`)));
      await denied(deleteDoc(doc(as(OWNER2), `tenants/${T1}/attendance_sessions/s1`)));
      const owner = as(OWNER);
      const batch = writeBatch(owner);
      batch.delete(doc(owner, `tenants/${T1}/attendance_sessions/s1`));
      batch.delete(doc(owner, `tenants/${T1}/attendance_photos/s1_in`));
      batch.update(doc(owner, `tenants/${T1}/employees/e1`), { activeSessionId: null });
      await allowed(batch.commit());
    });
  });

  // ------------------------------------------------------------------ isolation
  describe('tenant isolation and signed-out access', () => {
    it('one company can never read another, and strangers read nothing', async () => {
      for (const db of [as(OWNER2), as(NOBODY), as()]) {
        await denied(getDoc(doc(db, `tenants/${T1}`)));
        await denied(getDocs(collection(db, `tenants/${T1}/employees`)));
        await denied(getDocs(collection(db, `tenants/${T1}/attendance_sessions`)));
        await denied(getDocs(collection(db, `tenants/${T1}/audit_logs`)));
        await denied(getDocs(collection(db, 'tenants')));
        await denied(getDocs(collection(db, 'admin_invites')));
      }
      await denied(getDoc(doc(as(), 'some_other_collection/x')));
    });
  });
});
