import {
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  updateDoc,
  where,
  type QueryConstraint,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import type {
  AttendanceCorrectionInput,
  AttendanceFilter,
  AttendanceLog,
  AuditLogEntry,
  AuthUser,
  CheckInInput,
  CheckOutInput,
  CreateEmployeeInput,
  DailySummary,
  Employee,
  RegisterCompanyInput,
  Tenant,
  TenantBranding,
  TenantSettings,
  TenantUsage,
  UpdateEmployeeInput,
  UserRole,
} from '../domain/types';
import { getFirebaseBundle } from './firebaseClient';
import type {
  AttendanceRepository,
  AuthRepository,
  EmployeeRepository,
  TenantRepository,
} from './contracts';

function requireFirebase() {
  const bundle = getFirebaseBundle();
  if (!bundle) {
    throw new Error(
      'Firebase mode is enabled (VITE_BACKEND_MODE=firebase) but Firebase configuration is missing. Refusing to fall back to localStorage.'
    );
  }
  return bundle;
}

async function mapAuthUser(fbUser: FirebaseUser): Promise<AuthUser> {
  const tokenResult = await fbUser.getIdTokenResult();
  const tenantId = String(tokenResult.claims.tenantId ?? '');
  const role = (tokenResult.claims.role as UserRole) ?? 'employee';
  const employeeCode = (tokenResult.claims.employeeCode as string | undefined) ?? null;

  if (!tenantId) {
    throw new Error('Account is missing tenant assignment claim. Contact administrator.');
  }

  return {
    id: fbUser.uid,
    tenantId,
    role,
    displayName: fbUser.displayName ?? fbUser.email ?? 'User',
    email: fbUser.email,
    phoneNumber: fbUser.phoneNumber,
    provider: employeeCode ? 'employee_id' : 'email',
    employeeId: role === 'employee' ? fbUser.uid : null,
    employeeCode,
    emailVerified: fbUser.emailVerified,
    phoneVerified: Boolean(fbUser.phoneNumber),
  };
}

function toIso(value: unknown): string {
  if (!value) return new Date().toISOString();
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

function mapAttendanceDoc(raw: Record<string, unknown>, id: string): AttendanceLog {
  return {
    ...(raw as unknown as AttendanceLog),
    id,
    checkInAt: toIso(raw.checkInAt),
    checkOutAt: raw.checkOutAt ? toIso(raw.checkOutAt) : null,
    updatedAt: toIso(raw.updatedAt),
  };
}

async function uploadAttendancePhoto(
  tenantId: string,
  uid: string,
  sessionKey: string,
  eventPrefix: 'check_in' | 'check_out',
  originalBlob: Blob,
  watermarkBlob?: Blob | null
) {
  const { storage } = requireFirebase();
  if (originalBlob.size > 2 * 1024 * 1024) {
    throw new Error('Attendance photograph exceeds 2 MB limit.');
  }

  const originalPath = `tenants/${tenantId}/attendance/${uid}/${sessionKey}/${eventPrefix}_original.jpg`;
  const origRef = ref(storage, originalPath);
  await uploadBytes(origRef, originalBlob, { contentType: 'image/jpeg' });
  const previewUrl = await getDownloadURL(origRef);

  let watermarkPath: string | null = null;
  let watermarkPreviewUrl: string | null = null;
  if (watermarkBlob && watermarkBlob.size <= 2 * 1024 * 1024) {
    watermarkPath = `tenants/${tenantId}/attendance/${uid}/${sessionKey}/${eventPrefix}_watermark.jpg`;
    const wmRef = ref(storage, watermarkPath);
    await uploadBytes(wmRef, watermarkBlob, { contentType: 'image/jpeg' });
    watermarkPreviewUrl = await getDownloadURL(wmRef);
  }

  return {
    storagePath: originalPath,
    previewUrl,
    watermarkPath,
    watermarkPreviewUrl,
    sizeBytes: originalBlob.size,
    mimeType: 'image/jpeg',
    capturedAt: new Date().toISOString(),
  };
}

async function resolveFirebaseUser(fbUser: FirebaseUser): Promise<AuthUser> {
  const { db } = requireFirebase();
  const tokenResult = await fbUser.getIdTokenResult();
  const platformAdminSnap = await getDoc(doc(db, 'platform_admins', fbUser.uid)).catch(
    () => null
  );
  let canListTenants = false;
  if (!platformAdminSnap?.exists() && tokenResult.claims.role !== 'superadmin') {
    canListTenants = await getDocs(query(collection(db, 'tenants'), limit(1)))
      .then(() => true)
      .catch(() => false);
  }
  const isSuper =
    tokenResult.claims.role === 'superadmin' ||
    Boolean(platformAdminSnap?.exists()) ||
    canListTenants;

  if (isSuper) {
    return {
      id: fbUser.uid,
      tenantId: String(tokenResult.claims.tenantId ?? ''),
      role: 'superadmin',
      displayName: fbUser.displayName ?? fbUser.email ?? 'SuperAdmin',
      email: fbUser.email,
      phoneNumber: fbUser.phoneNumber,
      provider: 'google',
      employeeId: null,
      employeeCode: null,
      emailVerified: fbUser.emailVerified,
      phoneVerified: Boolean(fbUser.phoneNumber),
    };
  }
  return mapAuthUser(fbUser);
}

export class FirebaseAuthRepository implements AuthRepository {
  async getCurrentUser(): Promise<AuthUser | null> {
    const { auth } = requireFirebase();
    await auth.authStateReady();
    if (!auth.currentUser) return null;
    return resolveFirebaseUser(auth.currentUser);
  }

  async registerCompany(
    input: RegisterCompanyInput
  ): Promise<{ user: AuthUser; tenant: Tenant }> {
    const { auth, functions } = requireFirebase();
    const fn = httpsCallable<RegisterCompanyInput, { tenantId: string; uid: string }>(
      functions,
      'registerCompany'
    );
    await fn(input);
    const cred = await signInWithEmailAndPassword(auth, input.email.trim(), input.password);
    const user = await mapAuthUser(cred.user);
    const tenant = await new FirebaseTenantRepository().getTenant(user.tenantId);
    if (!tenant) throw new Error('Tenant creation succeeded but tenant document could not be loaded.');
    return { user, tenant };
  }

  async signInAdmin(email: string, password: string): Promise<AuthUser> {
    const { auth } = requireFirebase();
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    const user = await mapAuthUser(cred.user);
    if (user.role !== 'superadmin' && user.role !== 'owner' && user.role !== 'admin') {
      await firebaseSignOut(auth);
      throw new Error('This account does not have administrator privileges.');
    }
    return user;
  }

  async signInWithGoogle(): Promise<AuthUser> {
    const { auth } = requireFirebase();
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(auth, provider);
    return resolveFirebaseUser(cred.user);
  }

  async signInEmployee(
    companyCode: string,
    identifier: string,
    password: string
  ): Promise<AuthUser> {
    const { auth, functions } = requireFirebase();
    if (!companyCode.trim()) {
      throw new Error('Company code is required.');
    }
    const resolve = httpsCallable<
      { companyCode: string; identifier: string },
      { authEmail: string; tenantId: string }
    >(functions, 'resolveEmployeeLoginIdentifier');
    const { data } = await resolve({ companyCode, identifier });
    const cred = await signInWithEmailAndPassword(auth, data.authEmail, password);
    return mapAuthUser(cred.user);
  }

  async requestPhoneOtp(): Promise<{
    verificationId: string;
    demoCode?: string;
    cooldownSeconds: number;
  }> {
    throw new Error(
      'Native Firebase Phone Auth requires a RecaptchaVerifier container on Web or @capacitor-firebase/authentication on Android.'
    );
  }

  async verifyPhoneOtp(): Promise<Employee> {
    throw new Error(
      'Native Firebase Phone Auth verification requires the live Firebase Phone Auth provider.'
    );
  }

  async signOut(): Promise<void> {
    const { auth } = requireFirebase();
    await firebaseSignOut(auth);
  }
}

export class FirebaseTenantRepository implements TenantRepository {
  async getTenant(tenantId: string): Promise<Tenant | null> {
    const { db } = requireFirebase();
    const snap = await getDoc(doc(db, 'tenants', tenantId));
    return snap.exists() ? (snap.data() as Tenant) : null;
  }

  async updateBranding(tenantId: string, branding: Partial<TenantBranding>): Promise<Tenant> {
    const { db } = requireFirebase();
    const refDoc = doc(db, 'tenants', tenantId);
    const snap = await getDoc(refDoc);
    if (!snap.exists()) throw new Error('Tenant not found.');
    const nextBranding = { ...(snap.data().branding as TenantBranding), ...branding };
    await updateDoc(refDoc, { branding: nextBranding, updatedAt: new Date().toISOString() });
    return { ...(snap.data() as Tenant), branding: nextBranding };
  }

  async updateSettings(tenantId: string, settings: Partial<TenantSettings>): Promise<Tenant> {
    const { db } = requireFirebase();
    const refDoc = doc(db, 'tenants', tenantId);
    const snap = await getDoc(refDoc);
    if (!snap.exists()) throw new Error('Tenant not found.');
    const nextSettings = { ...(snap.data().settings as TenantSettings), ...settings };
    await updateDoc(refDoc, { settings: nextSettings, updatedAt: new Date().toISOString() });
    return { ...(snap.data() as Tenant), settings: nextSettings };
  }

  async getUsage(tenantId: string): Promise<TenantUsage> {
    const { db } = requireFirebase();
    const snap = await getDoc(doc(db, 'tenants', tenantId, 'usage', 'current'));
    if (!snap.exists()) throw new Error('Usage telemetry unavailable.');
    return snap.data() as TenantUsage;
  }

  async listAuditLogs(tenantId: string, maxRows = 25): Promise<AuditLogEntry[]> {
    const { db } = requireFirebase();
    const q = query(
      collection(db, 'tenants', tenantId, 'audit_logs'),
      orderBy('createdAt', 'desc'),
      limit(maxRows)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      ...(d.data() as AuditLogEntry),
      id: d.id,
      createdAt: toIso(d.data().createdAt),
    }));
  }

  async resetAttendanceData(tenantId: string): Promise<{ deletedRecords: number }> {
    const { functions } = requireFirebase();
    const fn = httpsCallable<{ tenantId: string }, { deletedDocs: number }>(
      functions,
      'resetTenantAttendanceData'
    );
    const { data } = await fn({ tenantId });
    return { deletedRecords: data.deletedDocs };
  }
}

export class FirebaseEmployeeRepository implements EmployeeRepository {
  async listEmployees(tenantId: string): Promise<Employee[]> {
    const { db } = requireFirebase();
    const q = query(
      collection(db, 'tenants', tenantId, 'employees'),
      orderBy('fullName', 'asc'),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Employee);
  }

  async getEmployeeById(tenantId: string, id: string): Promise<Employee | null> {
    const { db } = requireFirebase();
    const snap = await getDoc(doc(db, 'tenants', tenantId, 'employees', id));
    return snap.exists() ? (snap.data() as Employee) : null;
  }

  async createEmployee(tenantId: string, input: CreateEmployeeInput): Promise<Employee> {
    const { functions } = requireFirebase();
    const fn = httpsCallable(functions, 'createEmployeeAccount');
    const res = await fn({ tenantId, ...input });
    const data = res.data as { employeeId: string };
    const created = await this.getEmployeeById(tenantId, data.employeeId);
    if (!created) throw new Error('Employee created but could not be read back.');
    return created;
  }

  async updateEmployee(
    tenantId: string,
    id: string,
    input: UpdateEmployeeInput
  ): Promise<Employee> {
    const { functions } = requireFirebase();
    const fn = httpsCallable(functions, 'updateEmployee');
    await fn({ tenantId, employeeId: id, patch: input });
    const updated = await this.getEmployeeById(tenantId, id);
    if (!updated) throw new Error('Employee updated but could not be read back.');
    return updated;
  }

  async deactivateEmployee(tenantId: string, id: string): Promise<Employee> {
    return this.updateEmployee(tenantId, id, { status: 'inactive' });
  }

  async reactivateEmployee(tenantId: string, id: string): Promise<Employee> {
    return this.updateEmployee(tenantId, id, { status: 'active' });
  }

  async resetEmployeePassword(
    tenantId: string,
    id: string,
    newPassword: string
  ): Promise<void> {
    const { functions } = requireFirebase();
    const fn = httpsCallable(functions, 'resetEmployeePassword');
    await fn({ tenantId, employeeId: id, newPassword });
  }

  async deleteEmployee(tenantId: string, id: string): Promise<void> {
    const { functions } = requireFirebase();
    const fn = httpsCallable(functions, 'deleteEmployee');
    await fn({ tenantId, employeeId: id });
  }
}

export class FirebaseAttendanceRepository implements AttendanceRepository {
  async listLogs(tenantId: string, filter?: AttendanceFilter): Promise<AttendanceLog[]> {
    const { db } = requireFirebase();
    const constraints: QueryConstraint[] = [];
    if (filter?.employeeId) constraints.push(where('employeeId', '==', filter.employeeId));
    if (filter?.date) constraints.push(where('workDate', '==', filter.date));
    if (filter?.dateFrom) constraints.push(where('workDate', '>=', filter.dateFrom));
    if (filter?.dateTo) constraints.push(where('workDate', '<=', filter.dateTo));
    if (filter?.sessionStatus && filter.sessionStatus !== 'all') {
      constraints.push(where('sessionStatus', '==', filter.sessionStatus));
    }
    constraints.push(orderBy('checkInAt', 'desc'), limit(100));

    const q = query(collection(db, 'tenants', tenantId, 'attendance_sessions'), ...constraints);
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapAttendanceDoc(d.data(), d.id));
  }

  async listDailySummaries(tenantId: string, yearMonth: string): Promise<DailySummary[]> {
    const { db } = requireFirebase();
    const q = query(
      collection(db, 'tenants', tenantId, 'daily_summaries'),
      where('date', '>=', `${yearMonth}-01`),
      where('date', '<=', `${yearMonth}-31`),
      limit(31)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DailySummary);
  }

  async getOpenLogForEmployee(
    tenantId: string,
    employeeId: string
  ): Promise<AttendanceLog | null> {
    const logs = await this.listLogs(tenantId, { employeeId, sessionStatus: 'working' });
    return logs[0] ?? null;
  }

  async checkIn(input: CheckInInput): Promise<AttendanceLog> {
    const { auth, functions } = requireFirebase();
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Authentication required.');

    const photoMeta = await uploadAttendancePhoto(
      input.tenantId,
      uid,
      `pending-${Date.now()}`,
      'check_in',
      input.photo.originalBlob,
      input.photo.watermarkBlob
    );

    const fn = httpsCallable(functions, 'checkIn');
    const res = await fn({
      tenantId: input.tenantId,
      location: input.location,
      photo: photoMeta,
      clientCapturedAt: input.photo.capturedAt,
      notes: input.notes ?? '',
    });
    const { sessionId } = res.data as { sessionId: string };
    const { db } = requireFirebase();
    const snap = await getDoc(doc(db, 'tenants', input.tenantId, 'attendance_sessions', sessionId));
    return mapAttendanceDoc(snap.data()!, snap.id);
  }

  async checkOut(input: CheckOutInput): Promise<AttendanceLog> {
    const { auth, functions, db } = requireFirebase();
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Authentication required.');

    const photoMeta = await uploadAttendancePhoto(
      input.tenantId,
      uid,
      input.sessionId,
      'check_out',
      input.photo.originalBlob,
      input.photo.watermarkBlob
    );

    const fn = httpsCallable(functions, 'checkOut');
    await fn({
      tenantId: input.tenantId,
      sessionId: input.sessionId,
      location: input.location,
      photo: photoMeta,
      clientCapturedAt: input.photo.capturedAt,
      notes: input.notes ?? '',
    });
    const snap = await getDoc(
      doc(db, 'tenants', input.tenantId, 'attendance_sessions', input.sessionId)
    );
    return mapAttendanceDoc(snap.data()!, snap.id);
  }

  async correctAttendance(input: AttendanceCorrectionInput): Promise<AttendanceLog> {
    const { functions, db } = requireFirebase();
    const fn = httpsCallable(functions, 'correctAttendance');
    await fn(input);
    const snap = await getDoc(
      doc(db, 'tenants', input.tenantId, 'attendance_sessions', input.sessionId)
    );
    return mapAttendanceDoc(snap.data()!, snap.id);
  }
}
