/**
 * Firebase adapter for the Spark (free) plan: Firebase Authentication + Cloud Firestore only.
 *
 * There is no trusted server code. Everything here runs in the user's browser, so nothing in
 * this file is a security boundary — `firestore.rules` is. This file's job is to perform each
 * operation as ONE atomic batch/transaction shaped exactly the way the rules require, so that
 * a half-finished or tampered operation is rejected as a whole.
 */
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  sendPasswordResetEmail,
  signOut as firebaseSignOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteField,
  doc,
  getAggregateFromServer,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  sum,
  Timestamp,
  where,
  writeBatch,
  type DocumentData,
  type QueryConstraint,
} from 'firebase/firestore';
import {
  calculateDurationMinutes,
  computeDailySummaries,
  DEFAULT_TIMEZONE,
  evaluatePunctuality,
  toTimezoneDateKey,
} from '../domain/geo';
import { blobToJpegDataUrl } from '../domain/image';
import { isUserRole } from '../domain/rbac';
import type {
  AdminRole,
  CompanyUsage,
  AttendanceCorrectionInput,
  AttendanceFilter,
  AttendanceLog,
  AttendancePhotoMeta,
  AuditLogEntry,
  AuthUser,
  CapturedPhotoPayload,
  CheckInInput,
  CheckOutInput,
  CreateEmployeeInput,
  CreateTenantInput,
  DailySummary,
  Employee,
  GeoPoint,
  ManagedTenant,
  ManagedTenantPatch,
  Tenant,
  TenantAdmin,
  TenantBranding,
  TenantSettings,
  TenantUsage,
  UpdateEmployeeInput,
  UserRole,
} from '../domain/types';
import {
  normalizeEmail,
  normalizeEmployeeCode,
  normalizePhone,
  validateEmployeeInput,
  normalizeHourlyRate,
  validateHexColor,
  validatePassword,
} from '../domain/validation';
import { estimateCompanyBytes } from '../domain/usage';
import type {
  AttendanceRepository,
  AuthRepository,
  EmployeeRepository,
  PlatformRepository,
  TenantRepository,
} from './contracts';
import { getFirebaseBundle, getProvisioningAuth } from './firebaseClient';

// Selfie sizes. Firestore documents are capped at 1 MiB and the Spark plan stores 1 GiB in
// total, so the full photo is kept small and the list thumbnail tiny.
const THUMB_DIMENSION = 112;
const THUMB_MAX_CHARS = 24_000;
const PHOTO_DIMENSION = 720;
const PHOTO_MAX_CHARS = 280_000;

const DEFAULT_SETTINGS: TenantSettings = {
  timezone: DEFAULT_TIMEZONE,
  lateCutoffMinutes: 570,
  maxGpsAccuracyMeters: 150,
  requirePhoneOtpVerification: false,
  requirePhotoWatermark: true,
  requireAppCheckIn: false,
  autoFlagIncompleteAfterHours: 16,
  retentionDays: 365,
};

function requireFirebase() {
  const bundle = getFirebaseBundle();
  if (!bundle) {
    throw new Error(
      'Firebase mode is enabled (VITE_BACKEND_MODE=firebase) but Firebase configuration is missing. Refusing to fall back to localStorage.'
    );
  }
  return bundle;
}

/** The signed-in account has no role in any company (and is not a platform operator). */
export class NoAccessError extends Error {
  constructor(email: string | null, message?: string) {
    super(
      message ??
        (email
          ? `${email} has no access yet. Ask your company owner to invite this email, then sign in again.`
          : 'This account has no access. Contact your administrator.')
    );
    this.name = 'NoAccessError';
  }
}

function friendlyError(err: unknown, fallback = 'Something went wrong.'): Error {
  const code = (err as { code?: string }).code ?? '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      return new Error('Invalid credentials. Check your details and try again.');
    case 'auth/user-disabled':
      return new Error('Your account is deactivated. Contact your admin.');
    case 'auth/email-already-in-use':
      return new Error('An account with this email already exists.');
    case 'auth/weak-password':
      return new Error('Password is too weak. Use at least 8 characters.');
    case 'auth/too-many-requests':
      return new Error('Too many attempts. Please wait a few minutes and try again.');
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return new Error('Sign-in was cancelled.');
    case 'auth/network-request-failed':
    case 'unavailable':
      return new Error('Network error. Check your connection and try again.');
    case 'permission-denied':
      return new Error('You do not have permission to do this.');
    default:
      return err instanceof Error ? err : new Error(fallback);
  }
}

function toIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function randomToken(bytes = 12): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

function makeCompanyCode(companyName: string): string {
  const prefix = companyName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4).padEnd(4, 'X');
  return `${prefix}-${randomToken(2).toUpperCase()}`;
}

// --------------------------------------------------------------------------- session state

interface Profile {
  uid: string;
  role: UserRole;
  tenantId: string;
  employeeId: string | null;
}

/** Who is acting, for audit entries. Set whenever the signed-in user is resolved. */
let currentProfile: Profile | null = null;
/** Company settings are needed to interpret attendance timestamps. */
const tenantCache = new Map<string, Tenant>();

/**
 * Short-lived read caches. Every Firestore document read counts against the daily free
 * quota, and a month of attendance is hundreds of documents, so screens that look at the
 * same month (calendar grid, then a day inside it) share one download. Any write through
 * this adapter clears the affected cache, so a user always sees their own changes.
 */
const CACHE_MS = 120_000;
const monthLogsCache = new Map<string, { at: number; logs: AttendanceLog[] }>();
const employeeListCache = new Map<string, { at: number; list: Employee[] }>();

function fresh<T extends { at: number }>(entry: T | undefined): T | undefined {
  return entry && Date.now() - entry.at < CACHE_MS ? entry : undefined;
}
function forgetAttendance(tenantId: string) {
  for (const key of monthLogsCache.keys()) if (key.startsWith(`${tenantId}:`)) monthLogsCache.delete(key);
}
function forgetEmployees(tenantId: string) {
  employeeListCache.delete(tenantId);
}

function auditData(tenantId: string, action: string, targetType: string, targetId: string, summary: string) {
  const { auth } = requireFirebase();
  return {
    tenantId,
    actorUid: auth.currentUser?.uid ?? '',
    actorRole: currentProfile?.role ?? 'owner',
    action,
    targetType,
    targetId,
    summary: summary.slice(0, 480),
    createdAt: serverTimestamp(),
  };
}

function newAuditRef(tenantId: string) {
  const { db } = requireFirebase();
  return doc(collection(db, 'tenants', tenantId, 'audit_logs'));
}

// --------------------------------------------------------------------------- mapping

function mapTenant(id: string, raw: DocumentData): Tenant {
  const tenant: Tenant = {
    id,
    companyCode: String(raw.companyCode ?? ''),
    ownerUid: String(raw.ownerUid ?? ''),
    branding: {
      appDisplayName: String(raw.branding?.appDisplayName ?? raw.branding?.companyName ?? 'FieldTrack'),
      companyName: String(raw.branding?.companyName ?? ''),
      logoUrl: raw.branding?.logoUrl ?? null,
      primaryColor: String(raw.branding?.primaryColor ?? '#2563eb'),
      secondaryColor: String(raw.branding?.secondaryColor ?? '#0f172a'),
    },
    settings: { ...DEFAULT_SETTINGS, ...(raw.settings ?? {}) },
    status: raw.status === 'deleting' ? 'deleting' : raw.status === 'suspended' ? 'suspended' : 'active',
    createdAt: toIso(raw.createdAt),
    updatedAt: toIso(raw.updatedAt),
  };
  tenantCache.set(id, tenant);
  return tenant;
}

function mapEmployee(id: string, raw: DocumentData): Employee {
  return {
    id,
    tenantId: String(raw.tenantId),
    uid: raw.uid ?? null,
    employeeCode: String(raw.employeeCode ?? ''),
    fullName: String(raw.fullName ?? ''),
    email: String(raw.email ?? ''),
    phoneNumber: String(raw.phoneNumber ?? ''),
    phoneVerified: Boolean(raw.phoneVerified),
    department: String(raw.department ?? ''),
    designation: String(raw.designation ?? ''),
    assignedZone: String(raw.assignedZone ?? ''),
    hourlyRate: Number(raw.hourlyRate ?? 0) || 0,
    status: raw.status ?? 'active',
    activeSessionId: raw.activeSessionId ?? null,
    createdAt: toIso(raw.createdAt),
    updatedAt: toIso(raw.updatedAt),
  };
}

/**
 * The check-in / check-out instants are stamped by Firestore's own clock (the rules reject
 * anything else). Everything derived from them — work date, late/on-time, duration — is
 * recomputed here from those trusted instants rather than taken from what the phone wrote,
 * unless an owner/admin has corrected the record.
 */
function mapAttendanceDoc(raw: DocumentData, id: string): AttendanceLog {
  const checkInAt = toIso(raw.checkInAt);
  const checkOutAt = raw.checkOutAt ? toIso(raw.checkOutAt) : null;
  const settings = tenantCache.get(String(raw.tenantId))?.settings;
  const corrected = Number(raw.correctionCount ?? 0) > 0;

  return {
    ...(raw as AttendanceLog),
    id,
    checkInAt,
    checkOutAt,
    updatedAt: toIso(raw.updatedAt),
    workDate: settings ? toTimezoneDateKey(checkInAt, settings.timezone) : String(raw.workDate),
    punctuality:
      settings && !corrected
        ? evaluatePunctuality(checkInAt, settings.lateCutoffMinutes, settings.timezone)
        : raw.punctuality,
    durationMinutes: checkOutAt ? calculateDurationMinutes(checkInAt, checkOutAt) : null,
  };
}

/** Mirrors the security rules, so the employee gets a clear reason instead of "permission denied". */
function assertLocationAllowed(location: GeoPoint, settings: TenantSettings | undefined) {
  if (location.isMockSuspected) {
    throw new Error('Fake GPS detected. Turn off mock-location apps and try again.');
  }
  if (settings?.requireAppCheckIn && location.source !== 'android_app') {
    throw new Error('Your company only accepts attendance from the FieldTrack Android app. Open the app to check in or out.');
  }
}

function cleanLocation(location: GeoPoint) {
  return {
    latitude: location.latitude,
    longitude: location.longitude,
    accuracyMeters: location.accuracyMeters,
    addressLabel: (location.addressLabel ?? '').slice(0, 160),
    capturedAt: location.capturedAt,
    isMockSuspected: location.isMockSuspected === true,
    source: location.source === 'android_app' ? 'android_app' : 'browser',
    integrityFlags: (location.integrityFlags ?? []).slice(0, 8).map((f) => String(f).slice(0, 40)),
  };
}

async function encodeSelfie(photo: CapturedPhotoPayload) {
  // Keep the watermarked copy when there is one: it is the evidence (time + GPS burned in).
  const source = photo.watermarkBlob ?? photo.originalBlob;
  const [full, thumb] = await Promise.all([
    blobToJpegDataUrl(source, PHOTO_DIMENSION, PHOTO_MAX_CHARS),
    blobToJpegDataUrl(source, THUMB_DIMENSION, THUMB_MAX_CHARS),
  ]);
  return { full, thumb };
}

// --------------------------------------------------------------------------- auth

async function acceptInvitation(fbUser: FirebaseUser, email: string): Promise<boolean> {
  const { db } = requireFirebase();
  const inviteRef = doc(db, 'admin_invites', email);
  const invite = await getDoc(inviteRef).catch(() => null);
  if (!invite?.exists()) return false;

  const { tenantId, role } = invite.data() as { tenantId: string; role: AdminRole };
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', fbUser.uid), {
    uid: fbUser.uid,
    tenantId,
    role,
    email,
    displayName: fbUser.displayName ?? email,
    createdAt: serverTimestamp(),
  });
  batch.delete(inviteRef);
  if (role === 'owner') {
    batch.update(doc(db, 'tenants', tenantId), { ownerUid: fbUser.uid, updatedAt: serverTimestamp() });
  }
  try {
    await batch.commit();
    return true;
  } catch {
    throw new Error('Your invitation could not be accepted. Ask for a new invitation.');
  }
}

/**
 * Turns a Firebase account into the app's AuthUser by reading its role record.
 * This decides which screens to show; the security rules decide what is actually allowed.
 */
type Portal = 'company' | 'platform';
const PORTAL_KEY = 'fieldtrack.portal';

function rememberedPortal(): Portal | null {
  try {
    const v = window.localStorage.getItem(PORTAL_KEY);
    return v === 'company' || v === 'platform' ? v : null;
  } catch {
    return null;
  }
}
function rememberPortal(portal: Portal | null) {
  try {
    if (portal) window.localStorage.setItem(PORTAL_KEY, portal);
    else window.localStorage.removeItem(PORTAL_KEY);
  } catch {
    /* storage unavailable: the role is simply worked out again next time */
  }
}

async function resolveFirebaseUser(fbUser: FirebaseUser, portal: Portal | null = rememberedPortal()): Promise<AuthUser> {
  const { db } = requireFirebase();
  const email = fbUser.email ? fbUser.email.toLowerCase() : null;
  const verified = Boolean(email) && fbUser.emailVerified;
  const viaGoogle = fbUser.providerData.some((p) => p.providerId === 'google.com');
  const base = {
    id: fbUser.uid,
    displayName: fbUser.displayName ?? fbUser.email ?? 'User',
    email: fbUser.email,
    phoneNumber: fbUser.phoneNumber,
    emailVerified: fbUser.emailVerified,
    phoneVerified: Boolean(fbUser.phoneNumber),
  };

  // The platform console is its own door. Someone who came in through the company portal is
  // treated as a company member (and the platform list is not even read); the console itself
  // only opens for a Google sign-in, which is also what the security rules require.
  if (portal !== 'company' && verified) {
    const signedInWith = (await fbUser.getIdTokenResult()).signInProvider;
    const platform =
      signedInWith === 'google.com'
        ? await getDoc(doc(db, 'platform_admins', email!)).catch(() => null)
        : null;
    if (platform?.exists()) {
      currentProfile = { uid: fbUser.uid, role: 'superadmin', tenantId: '', employeeId: null };
      return { ...base, tenantId: '', role: 'superadmin', provider: 'google', employeeId: null, employeeCode: null };
    }
  }
  if (portal === 'platform') throw new NoAccessError(null, 'This account is not authorised for this portal.');

  const profileRef = doc(db, 'users', fbUser.uid);
  let profile = await getDoc(profileRef);
  if (!profile.exists() && verified && (await acceptInvitation(fbUser, email!))) {
    profile = await getDoc(profileRef);
  }
  const data = profile.data();
  if (!data || !isUserRole(data.role) || data.role === 'superadmin' || !data.tenantId) {
    throw new NoAccessError(fbUser.email);
  }

  const role = data.role;
  const tenantId = String(data.tenantId);
  let employeeId: string | null = null;
  let employeeCode: string | null = null;

  if (role === 'employee') {
    employeeId = String(data.employeeId ?? '');
    const emp = await getDoc(doc(db, 'tenants', tenantId, 'employees', employeeId));
    if (!emp.exists()) throw new NoAccessError(null);
    if (emp.data().status === 'inactive') {
      throw new Error('Your account is deactivated. Contact your admin.');
    }
    if (emp.data().status === 'pending_verification') {
      throw new Error('Your account is waiting for activation by your admin.');
    }
    employeeCode = String(emp.data().employeeCode ?? '');
    base.displayName = String(emp.data().fullName ?? base.displayName);
  }

  currentProfile = { uid: fbUser.uid, role, tenantId, employeeId };
  return {
    ...base,
    tenantId,
    role,
    provider: viaGoogle ? 'google' : role === 'employee' ? 'employee_id' : 'email',
    employeeId,
    employeeCode,
  };
}

export class FirebaseAuthRepository implements AuthRepository {
  async getCurrentUser(): Promise<AuthUser | null> {
    const { auth } = requireFirebase();
    await auth.authStateReady();
    if (!auth.currentUser) return null;
    try {
      return await resolveFirebaseUser(auth.currentUser);
    } catch (err) {
      if (err instanceof NoAccessError) {
        await firebaseSignOut(auth);
        return null;
      }
      throw err;
    }
  }

  /** Resolves the role and signs straight back out if the account does not fit the portal. */
  private async finishSignIn(fbUser: FirebaseUser, portal: 'admin' | 'employee' | 'platform'): Promise<AuthUser> {
    const { auth } = requireFirebase();
    try {
      const door: Portal = portal === 'platform' ? 'platform' : 'company';
      const user = await resolveFirebaseUser(fbUser, door);
      rememberPortal(door);
      if (portal === 'admin' && user.role === 'employee') {
        throw new Error('This is an employee account. Use the Employee Portal to sign in.');
      }
      if (portal === 'employee' && user.role !== 'employee') {
        throw new Error('This is an administrator account. Use the Admin Portal to sign in.');
      }
      return user;
    } catch (err) {
      currentProfile = null;
      await firebaseSignOut(auth).catch(() => undefined);
      throw err;
    }
  }

  async signInAdmin(email: string, password: string): Promise<AuthUser> {
    const { auth } = requireFirebase();
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password).catch((err) => {
      throw friendlyError(err, 'Sign-in failed.');
    });
    return this.finishSignIn(cred.user, 'admin');
  }

  async sendPasswordReset(email: string): Promise<void> {
    const { auth } = requireFirebase();
    // Deliberately silent about whether the address exists.
    await sendPasswordResetEmail(auth, email.trim()).catch((err) => {
      const code = (err as { code?: string }).code ?? '';
      if (code === 'auth/user-not-found' || code === 'auth/invalid-email') return;
      throw friendlyError(err, 'Could not send the reset email.');
    });
  }

  async signInWithGoogle(portal: Portal = 'company'): Promise<AuthUser> {
    const { auth } = requireFirebase();
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(auth, provider).catch((err) => {
      throw friendlyError(err, 'Google sign-in failed.');
    });
    return this.finishSignIn(cred.user, portal === 'platform' ? 'platform' : 'admin');
  }

  async signInEmployee(companyCode: string, identifier: string, password: string): Promise<AuthUser> {
    const { auth, db } = requireFirebase();
    const invalid = new Error('Invalid company code, Employee ID / mobile number or password.');
    const code = companyCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (!code || !identifier.trim() || !password) {
      throw new Error('Enter Company Code, Employee ID or mobile, and password.');
    }

    const company = await getDoc(doc(db, 'company_codes', code));
    if (!company.exists()) throw invalid;
    const tenantId = String(company.data().tenantId);

    const [byCode, byPhone] = await Promise.all([
      getDoc(doc(db, 'login_identifiers', `${tenantId}:code:${normalizeEmployeeCode(identifier)}`)),
      getDoc(doc(db, 'login_identifiers', `${tenantId}:phone:${normalizePhone(identifier)}`)),
    ]);
    const hit = byCode.exists() ? byCode : byPhone.exists() ? byPhone : null;
    if (!hit) throw invalid;

    const cred = await signInWithEmailAndPassword(auth, String(hit.data().authEmail), password).catch(
      (err) => {
        const code = (err as { code?: string }).code ?? '';
        throw code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found'
          ? invalid
          : friendlyError(err, 'Sign-in failed.');
      }
    );
    return this.finishSignIn(cred.user, 'employee');
  }

  async requestPhoneOtp(): Promise<{ verificationId: string; demoCode?: string; cooldownSeconds: number }> {
    throw new Error('Phone OTP is not available on this deployment.');
  }

  async verifyPhoneOtp(): Promise<Employee> {
    throw new Error('Phone OTP is not available on this deployment.');
  }

  async signOut(): Promise<void> {
    const { auth } = requireFirebase();
    currentProfile = null;
    rememberPortal(null);
    tenantCache.clear();
    monthLogsCache.clear();
    employeeListCache.clear();
    await firebaseSignOut(auth);
  }
}

// --------------------------------------------------------------------------- tenant

async function loadTenantAdmins(tenantId: string): Promise<TenantAdmin[]> {
  const { db } = requireFirebase();
  const [members, invites] = await Promise.all([
    getDocs(query(collection(db, 'users'), where('tenantId', '==', tenantId), limit(500))),
    getDocs(query(collection(db, 'admin_invites'), where('tenantId', '==', tenantId), limit(100))),
  ]);
  return sortAdmins([
    ...members.docs.filter((d) => d.data().role !== 'employee').map((d) => memberRow(d.id, d.data())),
    ...invites.docs.map((d) => inviteRow(d.id, d.data())),
  ]);
}

function memberRow(uid: string, data: DocumentData): TenantAdmin {
  return {
    email: String(data.email ?? ''),
    role: data.role === 'owner' ? 'owner' : 'admin',
    status: 'active',
    uid,
    displayName: data.displayName ?? null,
  };
}

function inviteRow(email: string, data: DocumentData): TenantAdmin {
  return { email, role: data.role === 'owner' ? 'owner' : 'admin', status: 'invited', uid: null, displayName: null };
}

function sortAdmins(rows: TenantAdmin[]): TenantAdmin[] {
  return rows.sort((a, b) =>
    a.role === b.role ? a.email.localeCompare(b.email) : a.role === 'owner' ? -1 : 1
  );
}

export class FirebaseTenantRepository implements TenantRepository {
  async getTenant(tenantId: string): Promise<Tenant | null> {
    const { db } = requireFirebase();
    const snap = await getDoc(doc(db, 'tenants', tenantId));
    return snap.exists() ? mapTenant(snap.id, snap.data()) : null;
  }

  private async patchTenant(tenantId: string, patch: { branding?: TenantBranding; settings?: TenantSettings }, summary: string) {
    const { db } = requireFirebase();
    const batch = writeBatch(db);
    batch.update(doc(db, 'tenants', tenantId), { ...patch, updatedAt: new Date().toISOString() });
    batch.set(newAuditRef(tenantId), auditData(tenantId, 'SETTINGS_UPDATED', 'tenant', tenantId, summary));
    await batch.commit().catch((err) => {
      throw friendlyError(err, 'Could not save.');
    });
    const fresh = await this.getTenant(tenantId);
    if (!fresh) throw new Error('Company not found.');
    return fresh;
  }

  async updateBranding(tenantId: string, branding: Partial<TenantBranding>): Promise<Tenant> {
    if (branding.primaryColor && validateHexColor(branding.primaryColor)) {
      throw new Error('Invalid primary hex color.');
    }
    if (branding.secondaryColor && validateHexColor(branding.secondaryColor)) {
      throw new Error('Invalid secondary hex color.');
    }
    const current = await this.getTenant(tenantId);
    if (!current) throw new Error('Company not found.');
    const next = { ...current.branding, ...branding };
    return this.patchTenant(tenantId, { branding: next }, `Updated branding (${next.appDisplayName})`);
  }

  async updateSettings(tenantId: string, settings: Partial<TenantSettings>): Promise<Tenant> {
    const current = await this.getTenant(tenantId);
    if (!current) throw new Error('Company not found.');
    const next = { ...current.settings, ...settings };
    return this.patchTenant(tenantId, { settings: next }, 'Updated attendance policy');
  }

  /** Counted live with aggregation queries (cheap) instead of server-maintained counters. */
  async getUsage(tenantId: string): Promise<TenantUsage> {
    const { db } = requireFirebase();
    const photos = collection(db, 'tenants', tenantId, 'attendance_photos');
    const [employees, sessions, photoAgg] = await Promise.all([
      getCountFromServer(collection(db, 'tenants', tenantId, 'employees')),
      getCountFromServer(collection(db, 'tenants', tenantId, 'attendance_sessions')),
      getAggregateFromServer(photos, { bytes: sum('sizeBytes') }),
    ]);
    const photoCount = (await getCountFromServer(photos)).data().count;
    return {
      tenantId,
      employeeCount: employees.data().count,
      attendanceRecordCount: sessions.data().count,
      photoCount,
      estimatedStorageBytes: photoAgg.data().bytes,
      uploadCount: photoCount,
      uploadFailureCount: 0,
      estimatedFirestoreReads: 0,
      estimatedFirestoreWrites: 0,
      estimatedFunctionCalls: 0,
      estimatedStorageDownloads: 0,
      lastUpdatedAt: new Date().toISOString(),
    };
  }

  async reportUsage(tenantId: string): Promise<number> {
    const { db } = requireFirebase();
    const usage = await this.getUsage(tenantId);
    const bytes = estimateCompanyBytes({
      photoBytes: usage.estimatedStorageBytes,
      attendanceRecordCount: usage.attendanceRecordCount,
      employeeCount: usage.employeeCount,
    });
    await setDoc(doc(db, 'tenant_usage', tenantId), {
      tenantId,
      employeeCount: usage.employeeCount,
      attendanceRecordCount: usage.attendanceRecordCount,
      photoCount: usage.photoCount,
      photoBytes: usage.estimatedStorageBytes,
      updatedAt: serverTimestamp(),
    });
    return bytes;
  }

  async listAuditLogs(tenantId: string, maxRows = 25): Promise<AuditLogEntry[]> {
    const { db } = requireFirebase();
    const snap = await getDocs(
      query(collection(db, 'tenants', tenantId, 'audit_logs'), orderBy('createdAt', 'desc'), limit(maxRows))
    );
    return snap.docs.map((d) => ({
      ...(d.data() as AuditLogEntry),
      id: d.id,
      createdAt: toIso(d.data().createdAt),
    }));
  }

  /**
   * Owner-only (enforced by the rules): removes attendance records and their selfies. With
   * `beforeDate` only days before that date go, which frees space without losing recent work.
   */
  async resetAttendanceData(tenantId: string, beforeDate?: string): Promise<{ deletedRecords: number }> {
    if (beforeDate && !/^\d{4}-\d{2}-\d{2}$/.test(beforeDate)) throw new Error('Choose a valid date.');
    forgetAttendance(tenantId);
    forgetEmployees(tenantId);
    const { db } = requireFirebase();
    let deletedRecords = 0;
    const deletedIds = new Set<string>();

    // Photo documents are large, so they are never downloaded here: their ids follow from
    // the session id, which is enough to delete them.
    const photos = collection(db, 'tenants', tenantId, 'attendance_photos');
    for (;;) {
      const sessions = collection(db, 'tenants', tenantId, 'attendance_sessions');
      const snap = await getDocs(
        beforeDate ? query(sessions, where('workDate', '<', beforeDate), limit(150)) : query(sessions, limit(150))
      );
      if (snap.empty) break;
      const batch = writeBatch(db);
      snap.docs.forEach((d) => {
        deletedIds.add(d.id);
        batch.delete(d.ref);
        batch.delete(doc(photos, `${d.id}_in`));
        batch.delete(doc(photos, `${d.id}_out`));
      });
      await batch.commit().catch((err) => {
        throw friendlyError(err, 'Reset failed.');
      });
      deletedRecords += snap.size;
      if (snap.size < 150) break;
    }

    // Otherwise everyone who was checked in would be stuck "already checked in".
    const stuck = await getDocs(
      query(collection(db, 'tenants', tenantId, 'employees'), where('activeSessionId', '>', ''))
    );
    // Only people whose open session was just deleted: the others are really still working.
    const freed = stuck.docs.filter((d) => deletedIds.has(String(d.data().activeSessionId)));
    for (let i = 0; i < freed.length; i += 200) {
      const batch = writeBatch(db);
      freed.slice(i, i + 200).forEach((d) => batch.update(d.ref, { activeSessionId: null }));
      await batch.commit();
    }

    const batch = writeBatch(db);
    batch.set(
      newAuditRef(tenantId),
      auditData(tenantId, 'TENANT_ATTENDANCE_RESET', 'tenant', tenantId, `Cleared ${deletedRecords} attendance records and their photos${beforeDate ? ` from before ${beforeDate}` : ''}`)
    );
    await batch.commit();
    return { deletedRecords };
  }

  async listAdmins(tenantId: string): Promise<TenantAdmin[]> {
    return loadTenantAdmins(tenantId).catch((err) => {
      throw friendlyError(err, 'Could not load admins.');
    });
  }

  /** Access is granted the first time the invited Google account signs in. */
  async inviteAdmin(tenantId: string, email: string, role: AdminRole): Promise<void> {
    const { auth, db } = requireFirebase();
    const clean = normalizeEmail(email);
    if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(clean)) throw new Error('A valid email address is required.');

    const inviteRef = doc(db, 'admin_invites', clean);
    const existing = await getDoc(inviteRef).catch(() => null);
    if (existing?.exists()) throw new Error(`${clean} already has a pending invitation.`);

    const batch = writeBatch(db);
    batch.set(inviteRef, {
      email: clean,
      tenantId,
      role,
      invitedByUid: auth.currentUser?.uid ?? '',
      createdAt: serverTimestamp(),
    });
    batch.set(newAuditRef(tenantId), auditData(tenantId, 'ADMIN_INVITED', 'member', clean, `Invited ${clean} as ${role}`));
    await batch.commit().catch(() => {
      throw new Error(
        role === 'owner'
          ? 'Could not invite an owner. The company may already have one, or the email is already invited elsewhere.'
          : `Could not invite ${clean}. They may already be invited to another company.`
      );
    });
  }

  /** Deleting the role record revokes access at once: every rule re-reads it on every request. */
  async removeAdmin(tenantId: string, email: string): Promise<void> {
    const { auth, db } = requireFirebase();
    const clean = normalizeEmail(email);
    const inviteRef = doc(db, 'admin_invites', clean);
    const [invite, members] = await Promise.all([
      getDoc(inviteRef).catch(() => null),
      getDocs(query(collection(db, 'users'), where('tenantId', '==', tenantId), where('email', '==', clean), limit(5))),
    ]);
    const admins = members.docs.filter((d) => d.data().role !== 'employee');
    const inviteMatches = Boolean(invite?.exists()) && invite!.data()!.tenantId === tenantId;
    if (!inviteMatches && admins.length === 0) throw new Error('No such admin in this company.');
    if (admins.some((d) => d.id === auth.currentUser?.uid)) {
      throw new Error('You cannot remove your own access.');
    }
    const removesOwner =
      admins.some((d) => d.data().role === 'owner') || (inviteMatches && invite!.data()!.role === 'owner');
    if (removesOwner && currentProfile?.role !== 'superadmin') {
      throw new Error('Only the platform operator can remove a company owner.');
    }

    const batch = writeBatch(db);
    if (inviteMatches) batch.delete(inviteRef);
    admins.forEach((d) => batch.delete(d.ref));
    if (admins.some((d) => d.data().role === 'owner')) {
      batch.update(doc(db, 'tenants', tenantId), { ownerUid: '', updatedAt: new Date().toISOString() });
    }
    batch.set(newAuditRef(tenantId), auditData(tenantId, 'ADMIN_REMOVED', 'member', clean, `Removed admin access for ${clean}`));
    await batch.commit().catch((err) => {
      throw friendlyError(err, 'Could not remove this admin.');
    });
  }
}

// --------------------------------------------------------------------------- platform

export class FirebasePlatformRepository implements PlatformRepository {
  async listUsage(): Promise<CompanyUsage[]> {
    const { db } = requireFirebase();
    const snap = await getDocs(query(collection(db, 'tenant_usage'), limit(300))).catch((err) => {
      throw friendlyError(err, 'Could not load usage.');
    });
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        tenantId: d.id,
        employeeCount: Number(data.employeeCount ?? 0),
        attendanceRecordCount: Number(data.attendanceRecordCount ?? 0),
        photoCount: Number(data.photoCount ?? 0),
        photoBytes: Number(data.photoBytes ?? 0),
        updatedAt: data.updatedAt ? toIso(data.updatedAt) : null,
      };
    });
  }

  async listTenants(): Promise<ManagedTenant[]> {
    const { db } = requireFirebase();
    const [tenants, admins, invites] = await Promise.all([
      getDocs(query(collection(db, 'tenants'), limit(300))),
      getDocs(query(collection(db, 'users'), where('role', 'in', ['owner', 'admin']), limit(1000))),
      getDocs(query(collection(db, 'admin_invites'), limit(1000))),
    ]).catch((err) => {
      throw friendlyError(err, 'Could not load companies.');
    });

    const byTenant = new Map<string, TenantAdmin[]>();
    const push = (tenantId: string, row: TenantAdmin) =>
      byTenant.set(tenantId, [...(byTenant.get(tenantId) ?? []), row]);
    admins.docs.forEach((d) => push(String(d.data().tenantId), memberRow(d.id, d.data())));
    invites.docs.forEach((d) => push(String(d.data().tenantId), inviteRow(d.id, d.data())));

    const rows: ManagedTenant[] = [];
    for (const snap of tenants.docs) {
      const data = snap.data();
      if (Array.isArray(data.adminEmails)) {
        const added = await this.repairLegacyTenant(snap.id, data).catch(() => []);
        added.forEach((row) => push(snap.id, row));
      }
      rows.push({
        id: snap.id,
        companyCode: String(data.companyCode ?? ''),
        companyName: String(data.branding?.companyName ?? snap.id),
        primaryColor: String(data.branding?.primaryColor ?? '#2563eb'),
        status: String(data.status ?? 'active'),
        createdAt: data.createdAt ? toIso(data.createdAt) : null,
        admins: sortAdmins(byTenant.get(snap.id) ?? []),
      });
    }
    return rows.sort((a, b) => a.companyName.localeCompare(b.companyName));
  }

  /**
   * Companies created by the first version of this page carried an `adminEmails` list that
   * never granted anyone access, and had no reserved company code. Convert them once.
   */
  private async repairLegacyTenant(tenantId: string, data: DocumentData): Promise<TenantAdmin[]> {
    const { auth, db } = requireFirebase();
    const batch = writeBatch(db);
    const added: TenantAdmin[] = [];
    let ownerTaken = Boolean(data.ownerUid);

    for (const raw of data.adminEmails as unknown[]) {
      const email = typeof raw === 'string' ? normalizeEmail(raw) : '';
      if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(email)) continue;
      const inviteRef = doc(db, 'admin_invites', email);
      if ((await getDoc(inviteRef)).exists()) continue;
      const role: AdminRole = ownerTaken ? 'admin' : 'owner';
      ownerTaken = true;
      batch.set(inviteRef, {
        email,
        tenantId,
        role,
        invitedByUid: auth.currentUser?.uid ?? '',
        createdAt: serverTimestamp(),
      });
      added.push({ email, role, status: 'invited', uid: null, displayName: null });
    }

    const code = String(data.companyCode ?? '').toUpperCase();
    if (/^[A-Z0-9-]{3,20}$/.test(code)) {
      const codeRef = doc(db, 'company_codes', code);
      if (!(await getDoc(codeRef)).exists()) {
        batch.set(codeRef, { tenantId, companyCode: code, createdAt: new Date().toISOString() });
      }
    }
    batch.update(doc(db, 'tenants', tenantId), {
      adminEmails: deleteField(),
      ownerUid: data.ownerUid ?? '',
      id: tenantId,
      updatedAt: new Date().toISOString(),
    });
    await batch.commit();
    return added;
  }

  /** The first email is invited as owner, the rest as admins. */
  async createTenant(input: CreateTenantInput): Promise<{ tenantId: string; companyCode: string }> {
    const { auth, db } = requireFirebase();
    const companyName = input.companyName.trim();
    if (companyName.length < 2) throw new Error('Company name is required.');
    const emails = Array.from(new Set(input.adminEmails.map(normalizeEmail).filter(Boolean)));
    if (emails.length === 0) throw new Error('At least one owner email is required.');
    const badEmail = emails.find((e) => !/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(e));
    if (badEmail) throw new Error(`${badEmail} is not a valid email address.`);

    const companyCode =
      input.companyCode?.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') || makeCompanyCode(companyName);
    if (!/^[A-Z0-9-]{3,20}$/.test(companyCode)) {
      throw new Error('Company code must be 3-20 letters, digits or dashes.');
    }
    if ((await getDoc(doc(db, 'company_codes', companyCode))).exists()) {
      throw new Error('Company code is already in use.');
    }
    for (const email of emails) {
      if ((await getDoc(doc(db, 'admin_invites', email))).exists()) {
        throw new Error(`${email} already has a pending invitation.`);
      }
    }

    const tenantRef = doc(collection(db, 'tenants'));
    const now = new Date().toISOString();
    const batch = writeBatch(db);
    batch.set(tenantRef, {
      id: tenantRef.id,
      companyCode,
      ownerUid: '',
      branding: {
        appDisplayName: companyName,
        companyName,
        logoUrl: null,
        primaryColor: input.primaryColor && !validateHexColor(input.primaryColor) ? input.primaryColor : '#2563eb',
        secondaryColor: '#0f172a',
      },
      settings: { ...DEFAULT_SETTINGS },
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });
    batch.set(doc(db, 'company_codes', companyCode), { tenantId: tenantRef.id, companyCode, createdAt: now });
    emails.forEach((email, index) => {
      batch.set(doc(db, 'admin_invites', email), {
        email,
        tenantId: tenantRef.id,
        role: index === 0 ? 'owner' : 'admin',
        invitedByUid: auth.currentUser?.uid ?? '',
        createdAt: serverTimestamp(),
      });
    });
    batch.set(
      newAuditRef(tenantRef.id),
      auditData(tenantRef.id, 'COMPANY_CREATED', 'tenant', tenantRef.id, `Platform created "${companyName}" (${companyCode}); owner invite: ${emails[0]}`)
    );
    await batch.commit().catch((err) => {
      throw friendlyError(err, 'Failed to create company.');
    });
    return { tenantId: tenantRef.id, companyCode };
  }

  async updateTenant(tenantId: string, patch: ManagedTenantPatch): Promise<void> {
    const { db } = requireFirebase();
    const ref = doc(db, 'tenants', tenantId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Company not found.');
    const data = snap.data();
    const oldName = String(data.branding?.companyName ?? '');
    const branding = {
      appDisplayName: String(data.branding?.appDisplayName ?? oldName ?? 'FieldTrack'),
      companyName: oldName,
      logoUrl: data.branding?.logoUrl ?? null,
      primaryColor: String(data.branding?.primaryColor ?? '#2563eb'),
      secondaryColor: String(data.branding?.secondaryColor ?? '#0f172a'),
    };
    const notes: string[] = [];
    if (patch.companyName !== undefined) {
      const name = patch.companyName.trim();
      if (name.length < 2 || name.length > 80) throw new Error('Company name must be 2 to 80 characters.');
      // The app name follows the company name unless the owner chose a different one.
      if (branding.appDisplayName === oldName) branding.appDisplayName = name;
      branding.companyName = name;
      if (name !== oldName) notes.push(`renamed to "${name}"`);
    }
    if (patch.primaryColor !== undefined) {
      if (validateHexColor(patch.primaryColor)) throw new Error('Pick a valid colour.');
      branding.primaryColor = patch.primaryColor;
    }
    const status = patch.status ?? (data.status === 'suspended' ? 'suspended' : 'active');
    if (patch.status && patch.status !== data.status) notes.push(patch.status === 'suspended' ? 'suspended' : 'reactivated');

    const batch = writeBatch(db);
    batch.update(ref, { branding, status, updatedAt: new Date().toISOString() });
    batch.set(
      newAuditRef(tenantId),
      auditData(tenantId, 'COMPANY_UPDATED', 'tenant', tenantId, `Platform ${notes.join(', ') || 'updated the company profile'}`)
    );
    await batch.commit().catch((err) => {
      throw friendlyError(err, 'Could not update the company.');
    });
    tenantCache.delete(tenantId);
  }

  async deleteTenant(tenantId: string): Promise<void> {
    const { db } = requireFirebase();
    const ref = doc(db, 'tenants', tenantId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Company not found.');
    const data = snap.data();
    const [people, invites] = await Promise.all([
      getDocs(query(collection(db, 'users'), where('tenantId', '==', tenantId), where('role', 'in', ['owner', 'admin']), limit(1))),
      getDocs(query(collection(db, 'admin_invites'), where('tenantId', '==', tenantId), limit(400))),
    ]).catch((err) => {
      throw friendlyError(err, 'Could not check the company.');
    });
    if (data.ownerUid || !people.empty) {
      throw new Error('Remove the owner and admins of this company first.');
    }
    const batch = writeBatch(db);
    invites.docs.forEach((d) => batch.delete(d.ref));
    if (data.companyCode) batch.delete(doc(db, 'company_codes', String(data.companyCode)));
    batch.delete(doc(db, 'tenant_usage', tenantId));
    batch.delete(ref);
    await batch.commit().catch((err) => {
      throw friendlyError(err, 'Could not delete the company.');
    });
    tenantCache.delete(tenantId);
  }
}

// --------------------------------------------------------------------------- employees

function loginKeys(tenantId: string, employeeCode: string, phoneNumber: string) {
  const { db } = requireFirebase();
  return {
    codeRef: doc(db, 'login_identifiers', `${tenantId}:code:${normalizeEmployeeCode(employeeCode)}`),
    phoneRef: doc(db, 'login_identifiers', `${tenantId}:phone:${normalizePhone(phoneNumber)}`),
  };
}

function newAuthEmail(): string {
  // A private, meaningless sign-in address. Employees never see or type it.
  return `e-${randomToken()}@emp.fieldtrack.internal`;
}

export class FirebaseEmployeeRepository implements EmployeeRepository {
  async listEmployees(tenantId: string): Promise<Employee[]> {
    const { db } = requireFirebase();
    const cached = fresh(employeeListCache.get(tenantId));
    if (cached) return cached.list;
    const snap = await getDocs(
      query(collection(db, 'tenants', tenantId, 'employees'), orderBy('fullName', 'asc'), limit(500))
    );
    const list = snap.docs.map((d) => mapEmployee(d.id, d.data()));
    employeeListCache.set(tenantId, { at: Date.now(), list });
    return list;
  }

  async getEmployeeById(tenantId: string, id: string): Promise<Employee | null> {
    const { db } = requireFirebase();
    const snap = await getDoc(doc(db, 'tenants', tenantId, 'employees', id));
    return snap.exists() ? mapEmployee(snap.id, snap.data()) : null;
  }

  /**
   * Creates the employee's login on a separate Auth instance (so the admin stays signed in),
   * then writes the directory entry, role record and login look-ups as one batch. If the
   * batch is rejected the freshly created login is deleted again.
   */
  async createEmployee(tenantId: string, input: CreateEmployeeInput): Promise<Employee> {
    forgetEmployees(tenantId);
    const { db } = requireFirebase();
    const validation = validateEmployeeInput(input);
    if (!validation.valid) {
      throw new Error(Object.values(validation.errors)[0] ?? 'Invalid employee input.');
    }
    const password = input.password ?? '';
    const passError = validatePassword(password);
    if (passError) throw new Error(passError);

    const employeeCode = normalizeEmployeeCode(
      input.employeeCode?.trim() || `EMP-${Math.floor(1000 + Math.random() * 9000)}`
    );
    const phoneNumber = normalizePhone(input.phoneNumber);
    const { codeRef, phoneRef } = loginKeys(tenantId, employeeCode, phoneNumber);
    const [codeTaken, phoneTaken] = await Promise.all([getDoc(codeRef), getDoc(phoneRef)]);
    if (codeTaken.exists()) throw new Error('Employee ID already exists in this company.');
    if (phoneTaken.exists()) throw new Error('Mobile number already exists in this company.');

    const tenant = tenantCache.get(tenantId) ?? (await new FirebaseTenantRepository().getTenant(tenantId));
    const requireOtp = tenant?.settings.requirePhoneOtpVerification ?? false;

    const provisioner = await getProvisioningAuth();
    const authEmail = newAuthEmail();
    const cred = await createUserWithEmailAndPassword(provisioner, authEmail, password).catch((err) => {
      throw friendlyError(err, 'Could not create the employee login.');
    });

    const empRef = doc(collection(db, 'tenants', tenantId, 'employees'));
    const now = new Date().toISOString();
    try {
      const batch = writeBatch(db);
      batch.set(empRef, {
        id: empRef.id,
        tenantId,
        uid: cred.user.uid,
        authEmail,
        employeeCode,
        fullName: input.fullName.trim(),
        email: input.email ? normalizeEmail(input.email) : '',
        phoneNumber,
        phoneVerified: !requireOtp,
        department: (input.department ?? '').trim(),
        designation: (input.designation ?? '').trim(),
        assignedZone: (input.assignedZone ?? '').trim(),
        hourlyRate: normalizeHourlyRate(input.hourlyRate),
        status: requireOtp ? 'pending_verification' : 'active',
        activeSessionId: null,
        createdAt: now,
        updatedAt: now,
      });
      batch.set(doc(db, 'users', cred.user.uid), {
        uid: cred.user.uid,
        tenantId,
        role: 'employee',
        employeeId: empRef.id,
        displayName: input.fullName.trim(),
        createdAt: serverTimestamp(),
      });
      batch.set(codeRef, { tenantId, employeeId: empRef.id, authEmail, type: 'employee_code' });
      batch.set(phoneRef, { tenantId, employeeId: empRef.id, authEmail, type: 'phone' });
      batch.set(
        newAuditRef(tenantId),
        auditData(tenantId, 'EMPLOYEE_CREATED', 'employee', empRef.id, `Created employee ${employeeCode} (${input.fullName.trim()})`)
      );
      await batch.commit();
    } catch (err) {
      await cred.user.delete().catch(() => undefined);
      throw friendlyError(err, 'Could not create the employee.');
    } finally {
      await firebaseSignOut(provisioner).catch(() => undefined);
    }

    const created = await this.getEmployeeById(tenantId, empRef.id);
    if (!created) throw new Error('Employee created but could not be read back.');
    return created;
  }

  async updateEmployee(tenantId: string, id: string, input: UpdateEmployeeInput): Promise<Employee> {
    forgetEmployees(tenantId);
    const { db } = requireFirebase();
    const empRef = doc(db, 'tenants', tenantId, 'employees', id);
    const snap = await getDoc(empRef);
    if (!snap.exists()) throw new Error('Employee not found.');
    const current = snap.data();

    const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    if (input.fullName !== undefined) {
      if (input.fullName.trim().length < 2) throw new Error('Name is required.');
      patch.fullName = input.fullName.trim();
    }
    if (input.email !== undefined) patch.email = normalizeEmail(input.email);
    if (input.department !== undefined) patch.department = input.department.trim();
    if (input.designation !== undefined) patch.designation = input.designation.trim();
    if (input.assignedZone !== undefined) patch.assignedZone = input.assignedZone.trim();
    if (input.hourlyRate !== undefined) patch.hourlyRate = normalizeHourlyRate(input.hourlyRate);
    if (input.status !== undefined) patch.status = input.status;
    if (input.phoneVerified !== undefined) patch.phoneVerified = input.phoneVerified;

    const batch = writeBatch(db);
    if (input.phoneNumber !== undefined) {
      const nextPhone = normalizePhone(input.phoneNumber);
      if (nextPhone.length < 8) throw new Error('Mobile number is not valid.');
      if (nextPhone !== normalizePhone(String(current.phoneNumber ?? ''))) {
        // Keep "sign in with mobile number" pointing at this employee.
        const next = loginKeys(tenantId, current.employeeCode, nextPhone).phoneRef;
        if ((await getDoc(next)).exists()) throw new Error('Mobile number already exists in this company.');
        batch.delete(loginKeys(tenantId, current.employeeCode, String(current.phoneNumber ?? '')).phoneRef);
        batch.set(next, { tenantId, employeeId: id, authEmail: current.authEmail, type: 'phone' });
      }
      patch.phoneNumber = nextPhone;
    }

    batch.update(empRef, patch);
    const statusNote = patch.status && patch.status !== current.status ? ` (status → ${String(patch.status)})` : '';
    batch.set(
      newAuditRef(tenantId),
      auditData(tenantId, 'EMPLOYEE_UPDATED', 'employee', id, `Updated employee ${current.employeeCode}${statusNote}`)
    );
    await batch.commit().catch((err) => {
      throw friendlyError(err, 'Could not save the employee.');
    });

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

  /**
   * Without server code nobody can change another person's password. So a reset issues the
   * employee a brand-new login and retires the old one in a single batch: the old login
   * loses its role record at that instant, and the Employee ID / mobile keep working.
   */
  async resetEmployeePassword(tenantId: string, id: string, newPassword: string): Promise<void> {
    forgetEmployees(tenantId);
    const { db } = requireFirebase();
    const passError = validatePassword(newPassword);
    if (passError) throw new Error(passError);

    const empRef = doc(db, 'tenants', tenantId, 'employees', id);
    const snap = await getDoc(empRef);
    if (!snap.exists()) throw new Error('Employee not found.');
    const emp = snap.data();

    const provisioner = await getProvisioningAuth();
    const authEmail = newAuthEmail();
    const cred = await createUserWithEmailAndPassword(provisioner, authEmail, newPassword).catch((err) => {
      throw friendlyError(err, 'Could not create the new login.');
    });
    try {
      const { codeRef, phoneRef } = loginKeys(tenantId, emp.employeeCode, emp.phoneNumber);
      const batch = writeBatch(db);
      batch.update(empRef, { uid: cred.user.uid, authEmail, updatedAt: new Date().toISOString() });
      batch.set(doc(db, 'users', cred.user.uid), {
        uid: cred.user.uid,
        tenantId,
        role: 'employee',
        employeeId: id,
        displayName: emp.fullName,
        createdAt: serverTimestamp(),
      });
      if (emp.uid) batch.delete(doc(db, 'users', String(emp.uid)));
      batch.set(codeRef, { tenantId, employeeId: id, authEmail, type: 'employee_code' });
      batch.set(phoneRef, { tenantId, employeeId: id, authEmail, type: 'phone' });
      batch.set(
        newAuditRef(tenantId),
        auditData(tenantId, 'EMPLOYEE_PASSWORD_RESET', 'employee', id, `Reset password for ${emp.employeeCode}`)
      );
      await batch.commit();
    } catch (err) {
      await cred.user.delete().catch(() => undefined);
      throw friendlyError(err, 'Could not reset the password.');
    } finally {
      await firebaseSignOut(provisioner).catch(() => undefined);
    }
  }

  async deleteEmployee(tenantId: string, id: string): Promise<void> {
    forgetEmployees(tenantId);
    const { db } = requireFirebase();
    const empRef = doc(db, 'tenants', tenantId, 'employees', id);
    const snap = await getDoc(empRef);
    if (!snap.exists()) throw new Error('Employee not found.');
    const emp = snap.data();
    if (emp.activeSessionId) throw new Error('Cannot delete an employee while they are checked in.');

    const { codeRef, phoneRef } = loginKeys(tenantId, emp.employeeCode, emp.phoneNumber);
    const batch = writeBatch(db);
    batch.delete(empRef);
    if (emp.uid) batch.delete(doc(db, 'users', String(emp.uid)));
    batch.delete(codeRef);
    batch.delete(phoneRef);
    batch.set(
      newAuditRef(tenantId),
      auditData(tenantId, 'EMPLOYEE_DELETED', 'employee', id, `Deleted employee ${emp.employeeCode}`)
    );
    await batch.commit().catch((err) => {
      throw friendlyError(err, 'Could not delete the employee.');
    });
  }
}

// --------------------------------------------------------------------------- attendance

export class FirebaseAttendanceRepository implements AttendanceRepository {
  async listLogs(tenantId: string, filter?: AttendanceFilter): Promise<AttendanceLog[]> {
    const { db } = requireFirebase();
    if (!tenantCache.has(tenantId)) await new FirebaseTenantRepository().getTenant(tenantId);

    // A single day inside a month that is already downloaded costs no further reads.
    if (filter?.date && !filter.sessionStatus) {
      const month = fresh(monthLogsCache.get(`${tenantId}:${filter.date.slice(0, 7)}`));
      if (month) {
        return month.logs.filter(
          (log) => log.workDate === filter.date && (!filter.employeeId || log.employeeId === filter.employeeId)
        );
      }
    }

    // A whole month (calendar, salary) is downloaded once and reused for a while.
    const wholeMonth =
      filter?.dateFrom && filter.dateTo && !filter.date && !filter.employeeId && !filter.sessionStatus && !filter.maxRows &&
      filter.dateFrom.endsWith('-01') && filter.dateTo === `${filter.dateFrom.slice(0, 7)}-31`
        ? `${tenantId}:${filter.dateFrom.slice(0, 7)}`
        : null;
    if (wholeMonth) {
      const cached = fresh(monthLogsCache.get(wholeMonth));
      if (cached) return cached.logs;
    }

    const constraints: QueryConstraint[] = [];
    // The employeeId filter is also what lets the rules prove an employee reads only their own.
    if (filter?.employeeId) constraints.push(where('employeeId', '==', filter.employeeId));
    if (filter?.date) constraints.push(where('workDate', '==', filter.date));
    if (filter?.dateFrom) constraints.push(where('workDate', '>=', filter.dateFrom));
    if (filter?.dateTo) constraints.push(where('workDate', '<=', filter.dateTo));
    if (filter?.sessionStatus && filter.sessionStatus !== 'all') {
      constraints.push(where('sessionStatus', '==', filter.sessionStatus));
    }
    const ranged = Boolean(filter?.dateFrom || filter?.dateTo);
    if (ranged) constraints.push(orderBy('workDate', 'desc'));
    constraints.push(orderBy('checkInAt', 'desc'), limit(filter?.maxRows ?? (ranged ? 2000 : 100)));

    const snap = await getDocs(query(collection(db, 'tenants', tenantId, 'attendance_sessions'), ...constraints));
    const rows = snap.docs.map((d) => mapAttendanceDoc(d.data(), d.id));
    if (wholeMonth) monthLogsCache.set(wholeMonth, { at: Date.now(), logs: rows });
    return rows;
  }

  /** Summaries are computed from the month's sessions (there is no server to pre-aggregate). */
  async listDailySummaries(tenantId: string, yearMonth: string): Promise<DailySummary[]> {
    const key = `${tenantId}:${yearMonth}`;
    const [employees, logs] = await Promise.all([
      new FirebaseEmployeeRepository().listEmployees(tenantId),
      fresh(monthLogsCache.get(key))?.logs ??
        this.listLogs(tenantId, { dateFrom: `${yearMonth}-01`, dateTo: `${yearMonth}-31` }),
    ]);
    monthLogsCache.set(key, { at: fresh(monthLogsCache.get(key))?.at ?? Date.now(), logs });
    return Array.from(computeDailySummaries(tenantId, employees, logs).values());
  }

  async watchDay(tenantId: string, date: string, onChange: (logs: AttendanceLog[]) => void): Promise<() => void> {
    const { db } = requireFirebase();
    let first = true;
    // One listener on today's sessions. Firestore bills the documents once when it starts,
    // then one read per check-in or check-out. Nothing is polled.
    return onSnapshot(
      query(collection(db, 'tenants', tenantId, 'attendance_sessions'), where('workDate', '==', date)),
      (snap) => {
        if (!first) forgetAttendance(tenantId);
        first = false;
        onChange(snap.docs.map((d) => mapAttendanceDoc(d.data({ serverTimestamps: 'estimate' }), d.id)));
      },
      () => {
        /* offline or signed out: the screen keeps what it has */
      }
    );
  }

  async getOpenLogForEmployee(tenantId: string, employeeId: string): Promise<AttendanceLog | null> {
    const logs = await this.listLogs(tenantId, { employeeId, sessionStatus: 'working' });
    return logs[0] ?? null;
  }

  async getFullPhoto(_tenantId: string, photo: AttendancePhotoMeta): Promise<string> {
    const { db } = requireFirebase();
    const fallback = photo.watermarkPreviewUrl ?? photo.previewUrl;
    if (!photo.storagePath.includes('/attendance_photos/')) return fallback;
    const snap = await getDoc(doc(db, photo.storagePath)).catch(() => null);
    return snap?.exists() ? String(snap.data().dataUrl) : fallback;
  }

  /**
   * One atomic batch: the selfie, the session (stamped with Firestore's clock) and the
   * employee's "checked in" marker. The rules reject the batch unless all three agree.
   */
  async checkIn(input: CheckInInput): Promise<AttendanceLog> {
    forgetAttendance(input.tenantId);
    forgetEmployees(input.tenantId);
    const { auth, db } = requireFirebase();
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Authentication required.');

    const tenantId = input.tenantId;
    const tenant = tenantCache.get(tenantId) ?? (await new FirebaseTenantRepository().getTenant(tenantId));
    if (!tenant) throw new Error('Company not found.');
    assertLocationAllowed(input.location, tenant.settings);
    if (input.location.accuracyMeters > tenant.settings.maxGpsAccuracyMeters) {
      throw new Error(
        `GPS accuracy (±${Math.round(input.location.accuracyMeters)}m) exceeds the limit (±${tenant.settings.maxGpsAccuracyMeters}m). Move outdoors and tap Locate again.`
      );
    }
    const employee = await new FirebaseEmployeeRepository().getEmployeeById(tenantId, input.employeeId);
    if (!employee) throw new Error('Employee profile not found.');
    if (employee.status !== 'active') throw new Error('Account is not active.');
    if (employee.activeSessionId) throw new Error('Already checked in. Check out first.');

    const { full, thumb } = await encodeSelfie(input.photo);
    const sessionRef = doc(collection(db, 'tenants', tenantId, 'attendance_sessions'));
    const photoRef = doc(db, 'tenants', tenantId, 'attendance_photos', `${sessionRef.id}_in`);
    const nowIso = new Date().toISOString();

    const batch = writeBatch(db);
    batch.set(photoRef, {
      tenantId,
      employeeId: employee.id,
      sessionId: sessionRef.id,
      kind: 'in',
      dataUrl: full,
      sizeBytes: full.length,
      createdAt: serverTimestamp(),
    });
    batch.set(sessionRef, {
      id: sessionRef.id,
      tenantId,
      employeeId: employee.id,
      employeeUid: uid,
      employeeCode: employee.employeeCode,
      workDate: toTimezoneDateKey(nowIso, tenant.settings.timezone),
      checkInAt: serverTimestamp(),
      checkOutAt: null,
      checkInClientAt: input.photo.capturedAt,
      checkOutClientAt: null,
      checkInLocation: cleanLocation(input.location),
      checkOutLocation: null,
      checkInPhoto: {
        storagePath: photoRef.path,
        previewUrl: thumb,
        watermarkPath: null,
        watermarkPreviewUrl: null,
        sizeBytes: full.length,
        mimeType: 'image/jpeg',
        capturedAt: input.photo.capturedAt,
      },
      checkOutPhoto: null,
      durationMinutes: null,
      sessionStatus: 'working',
      punctuality: evaluatePunctuality(nowIso, tenant.settings.lateCutoffMinutes, tenant.settings.timezone),
      notes: (input.notes ?? '').trim().slice(0, 500),
      correctionCount: 0,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'tenants', tenantId, 'employees', employee.id), {
      activeSessionId: sessionRef.id,
      updatedAt: nowIso,
    });
    await batch.commit().catch((err) => {
      throw friendlyError(err, 'Check-in failed.');
    });

    const snap = await getDoc(sessionRef);
    return mapAttendanceDoc(snap.data()!, snap.id);
  }

  async checkOut(input: CheckOutInput): Promise<AttendanceLog> {
    forgetAttendance(input.tenantId);
    forgetEmployees(input.tenantId);
    const { db } = requireFirebase();
    const tenantId = input.tenantId;
    const sessionRef = doc(db, 'tenants', tenantId, 'attendance_sessions', input.sessionId);
    const current = await getDoc(sessionRef);
    if (!current.exists()) throw new Error('Active session not found.');
    const session = current.data();
    if (session.checkOutAt) throw new Error('Session is already checked out.');
    assertLocationAllowed(
      input.location,
      (tenantCache.get(tenantId) ?? (await new FirebaseTenantRepository().getTenant(tenantId)))?.settings
    );

    const { full, thumb } = await encodeSelfie(input.photo);
    const photoRef = doc(db, 'tenants', tenantId, 'attendance_photos', `${input.sessionId}_out`);
    const nowIso = new Date().toISOString();
    const note = (input.notes ?? '').trim().slice(0, 500);
    const previousNotes = String(session.notes ?? '');

    const batch = writeBatch(db);
    batch.set(photoRef, {
      tenantId,
      employeeId: session.employeeId,
      sessionId: input.sessionId,
      kind: 'out',
      dataUrl: full,
      sizeBytes: full.length,
      createdAt: serverTimestamp(),
    });
    batch.update(sessionRef, {
      checkOutAt: serverTimestamp(),
      checkOutClientAt: input.photo.capturedAt,
      checkOutLocation: cleanLocation(input.location),
      checkOutPhoto: {
        storagePath: photoRef.path,
        previewUrl: thumb,
        watermarkPath: null,
        watermarkPreviewUrl: null,
        sizeBytes: full.length,
        mimeType: 'image/jpeg',
        capturedAt: input.photo.capturedAt,
      },
      durationMinutes: Math.max(0, calculateDurationMinutes(toIso(session.checkInAt), nowIso)),
      sessionStatus: 'completed',
      notes: note ? (previousNotes ? `${previousNotes} | Out: ${note}` : note) : previousNotes,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'tenants', tenantId, 'employees', String(session.employeeId)), {
      activeSessionId: null,
      updatedAt: nowIso,
    });
    await batch.commit().catch((err) => {
      throw friendlyError(err, 'Check-out failed.');
    });

    const snap = await getDoc(sessionRef);
    return mapAttendanceDoc(snap.data()!, snap.id);
  }

  /** Owner/admin correction: counted, audit-logged, and it frees the employee to check in again. */
  async correctAttendance(input: AttendanceCorrectionInput): Promise<AttendanceLog> {
    forgetAttendance(input.tenantId);
    forgetEmployees(input.tenantId);
    const { db } = requireFirebase();
    const reason = input.reason.trim();
    if (reason.length < 3) throw new Error('Correction reason is required.');
    const { tenantId, sessionId } = input;
    const sessionRef = doc(db, 'tenants', tenantId, 'attendance_sessions', sessionId);

    const parse = (value: string, label: string) => {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) throw new Error(`${label} is not a valid date.`);
      return Timestamp.fromDate(date);
    };

    await runTransaction(db, async (tx) => {
      const snap = await tx.get(sessionRef);
      if (!snap.exists()) throw new Error('Attendance session not found.');
      const before = snap.data();
      const empRef = doc(db, 'tenants', tenantId, 'employees', String(before.employeeId));
      const emp = await tx.get(empRef);

      const nextIn = input.checkInAt ? parse(input.checkInAt, 'Check-in time') : (before.checkInAt as Timestamp);
      const nextOut =
        input.checkOutAt === null
          ? null
          : input.checkOutAt
          ? parse(input.checkOutAt, 'Check-out time')
          : ((before.checkOutAt as Timestamp | null) ?? null);
      if (nextOut && nextOut.toMillis() < nextIn.toMillis()) {
        throw new Error('Check-out cannot be before check-in.');
      }
      const nextStatus = input.sessionStatus ?? (nextOut ? 'completed' : before.sessionStatus);
      const previousNotes = String(before.notes ?? '');

      tx.update(sessionRef, {
        checkInAt: nextIn,
        checkOutAt: nextOut,
        durationMinutes: nextOut ? Math.round((nextOut.toMillis() - nextIn.toMillis()) / 60000) : null,
        sessionStatus: nextStatus,
        punctuality: input.punctuality ?? before.punctuality,
        correctionCount: Number(before.correctionCount ?? 0) + 1,
        notes: `${previousNotes ? `${previousNotes} | ` : ''}Admin edit: ${reason}`.slice(0, 1900),
        updatedAt: serverTimestamp(),
      });
      if (nextStatus !== 'working' && emp.exists() && emp.data().activeSessionId === sessionId) {
        tx.update(empRef, { activeSessionId: null, updatedAt: new Date().toISOString() });
      }
      tx.set(
        newAuditRef(tenantId),
        auditData(tenantId, 'ATTENDANCE_CORRECTED', 'attendance_session', sessionId, `Corrected ${before.employeeCode} (${before.workDate}): ${reason}`)
      );
    }).catch((err) => {
      throw friendlyError(err, 'Correction failed.');
    });

    const snap = await getDoc(sessionRef);
    return mapAttendanceDoc(snap.data()!, snap.id);
  }
}
