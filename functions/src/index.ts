import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

initializeApp();

const db = getFirestore();
const auth = getAuth();
const storage = getStorage();

function normalizeIdentifier(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '');
}

function normalizeCompanyCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

function makeCompanyCode(companyName: string): string {
  const prefix = companyName
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4)
    .padEnd(4, 'X');
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${suffix}`;
}

function getDateKey(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function getMinutesOfDay(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return h * 60 + m;
}

function assertTenantAdmin(
  authContext: { uid: string; token: Record<string, unknown> } | undefined,
  tenantId: string
): void {
  if (!authContext) throw new HttpsError('unauthenticated', 'Authentication required.');
  const role = authContext.token.role;
  if (authContext.token.tenantId !== tenantId || (role !== 'owner' && role !== 'admin')) {
    throw new HttpsError('permission-denied', 'Tenant administrator access required.');
  }
}

function assertValidAttendancePhoto(
  tenantId: string,
  uid: string,
  photo: Record<string, unknown> | undefined
): void {
  if (!photo || typeof photo.storagePath !== 'string') {
    throw new HttpsError('invalid-argument', 'Attendance photograph storage path is required.');
  }
  const expectedPrefix = `tenants/${tenantId}/attendance/${uid}/`;
  if (!photo.storagePath.startsWith(expectedPrefix)) {
    throw new HttpsError(
      'permission-denied',
      'Photograph path does not belong to the authenticated employee and tenant.'
    );
  }
  if (typeof photo.previewUrl === 'string' && photo.previewUrl.startsWith('data:')) {
    throw new HttpsError('invalid-argument', 'Base64 image data must never be stored in Firestore.');
  }
  if (Number(photo.sizeBytes ?? 0) > 2 * 1024 * 1024) {
    throw new HttpsError('invalid-argument', 'Photograph exceeds 2 MB limit.');
  }
}

async function checkRateLimit(bucketKey: string, maxRequests: number, windowSeconds: number) {
  const ref = db.collection('rate_limits').doc(bucketKey);
  const nowMs = Date.now();
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data()! : null;
    const windowStart = data ? Number(data.windowStartMs ?? 0) : nowMs;
    const count = data && nowMs - windowStart < windowSeconds * 1000 ? Number(data.count ?? 0) : 0;
    if (count >= maxRequests) {
      throw new HttpsError('resource-exhausted', 'Too many requests. Try again shortly.');
    }
    tx.set(ref, {
      windowStartMs: nowMs - windowStart < windowSeconds * 1000 ? windowStart : nowMs,
      count: count + 1,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
}

/**
 * Self-service company registration.
 */
export const registerCompany = onCall(async (request) => {
  const { companyName, adminName, email, password, timezone = 'Asia/Kolkata' } =
    (request.data ?? {}) as Record<string, string>;

  if (!companyName || companyName.trim().length < 2) {
    throw new HttpsError('invalid-argument', 'Company name is required.');
  }
  if (!adminName || adminName.trim().length < 2) {
    throw new HttpsError('invalid-argument', 'Administrator name is required.');
  }
  if (!email || !password || password.length < 8) {
    throw new HttpsError('invalid-argument', 'Valid email and password (8+ chars) required.');
  }

  const cleanEmail = email.trim().toLowerCase();
  const userRecord = await auth.createUser({
    email: cleanEmail,
    password,
    displayName: adminName.trim(),
    emailVerified: false,
  });

  const tenantRef = db.collection('tenants').doc();
  const tenantId = tenantRef.id;
  const companyCode = makeCompanyCode(companyName);
  const now = FieldValue.serverTimestamp();

  await auth.setCustomUserClaims(userRecord.uid, { tenantId, role: 'owner' });

  const batch = db.batch();
  batch.set(tenantRef, {
    id: tenantId,
    companyCode,
    ownerUid: userRecord.uid,
    branding: {
      appDisplayName: companyName.trim(),
      companyName: companyName.trim(),
      logoUrl: null,
      primaryColor: '#2563eb',
      secondaryColor: '#0f172a',
    },
    settings: {
      timezone,
      lateCutoffMinutes: 570,
      maxGpsAccuracyMeters: 150,
      requirePhoneOtpVerification: false,
      requirePhotoWatermark: true,
      autoFlagIncompleteAfterHours: 16,
      retentionDays: 365,
    },
    status: 'active',
    createdAt: now,
    updatedAt: now,
  });
  batch.set(db.collection('company_codes').doc(companyCode), {
    tenantId,
    companyCode,
    createdAt: now,
  });
  batch.set(tenantRef.collection('members').doc(userRecord.uid), {
    uid: userRecord.uid,
    role: 'owner',
    displayName: adminName.trim(),
    email: cleanEmail,
    status: 'active',
    createdAt: now,
  });
  batch.set(tenantRef.collection('usage').doc('current'), {
    tenantId,
    employeeCount: 0,
    attendanceRecordCount: 0,
    photoCount: 0,
    estimatedStorageBytes: 0,
    uploadCount: 0,
    uploadFailureCount: 0,
    estimatedFirestoreReads: 0,
    estimatedFirestoreWrites: 5,
    estimatedFunctionCalls: 1,
    estimatedStorageDownloads: 0,
    lastUpdatedAt: now,
  });
  batch.set(tenantRef.collection('audit_logs').doc(), {
    tenantId,
    actorUid: userRecord.uid,
    actorRole: 'owner',
    action: 'COMPANY_CREATED',
    targetType: 'tenant',
    targetId: tenantId,
    summary: `Created company "${companyName.trim()}" (${companyCode})`,
    createdAt: now,
  });
  await batch.commit();

  return { tenantId, companyCode, uid: userRecord.uid };
});

/**
 * Resolves companyCode + (Employee ID or Phone) to the Firebase Auth sign-in email.
 * Rate-limited with generic error messages to reduce enumeration risk.
 */
export const resolveEmployeeLoginIdentifier = onCall(
  { enforceAppCheck: false }, // Set to true once App Check keys are configured in Firebase Console
  async (request) => {
    const { companyCode, identifier } = (request.data ?? {}) as Record<string, string>;
    if (!companyCode || !identifier) {
      throw new HttpsError('invalid-argument', 'Company code and login identifier are required.');
    }

    const cleanCode = normalizeCompanyCode(companyCode);
    await checkRateLimit(`resolve_${cleanCode}`, 30, 60);

    const companySnap = await db.collection('company_codes').doc(cleanCode).get();
    if (!companySnap.exists) {
      throw new HttpsError('not-found', 'Invalid company code or credentials.');
    }

    const tenantId = String(companySnap.data()!.tenantId);
    const key = normalizeIdentifier(identifier);
    const codeDoc = await db.collection('login_identifiers').doc(`${tenantId}:code:${key}`).get();
    if (codeDoc.exists) {
      return { authEmail: codeDoc.data()!.authEmail as string, tenantId };
    }
    const phoneDoc = await db.collection('login_identifiers').doc(`${tenantId}:phone:${key}`).get();
    if (phoneDoc.exists) {
      return { authEmail: phoneDoc.data()!.authEmail as string, tenantId };
    }

    throw new HttpsError('not-found', 'Invalid company code or credentials.');
  }
);

/**
 * Admin-only employee creation with Firebase Auth account + identifier lookup docs.
 */
export const createEmployeeAccount = onCall(async (request) => {
  const {
    tenantId,
    employeeCode,
    fullName,
    phoneNumber,
    email,
    password,
    department = '',
    designation = '',
    assignedZone = '',
  } = (request.data ?? {}) as Record<string, string>;

  assertTenantAdmin(request.auth, tenantId);
  if (!fullName || !phoneNumber || !password || password.length < 8) {
    throw new HttpsError('invalid-argument', 'Name, phone number, and password (8+) required.');
  }

  const tenantSnap = await db.collection('tenants').doc(tenantId).get();
  if (!tenantSnap.exists) throw new HttpsError('not-found', 'Tenant not found.');
  const requireOtp = Boolean(tenantSnap.data()?.settings?.requirePhoneOtpVerification);

  const cleanCode = (employeeCode || `EMP-${Math.floor(1000 + Math.random() * 9000)}`)
    .trim()
    .toUpperCase();
  const cleanPhone = phoneNumber.trim();
  const codeKey = `${tenantId}:code:${normalizeIdentifier(cleanCode)}`;
  const phoneKey = `${tenantId}:phone:${normalizeIdentifier(cleanPhone)}`;

  const [existingCode, existingPhone] = await Promise.all([
    db.collection('login_identifiers').doc(codeKey).get(),
    db.collection('login_identifiers').doc(phoneKey).get(),
  ]);
  if (existingCode.exists) {
    throw new HttpsError('already-exists', 'Employee ID already exists in this company.');
  }
  if (existingPhone.exists) {
    throw new HttpsError('already-exists', 'Mobile number already exists in this company.');
  }

  const syntheticEmail = email?.trim()
    ? email.trim().toLowerCase()
    : `${cleanCode.toLowerCase()}.${tenantId.slice(0, 6)}@emp.fieldtrack.internal`;

  const userRecord = await auth.createUser({
    email: syntheticEmail,
    password,
    displayName: fullName.trim(),
    phoneNumber: cleanPhone.startsWith('+') ? cleanPhone : undefined,
  });

  await auth.setCustomUserClaims(userRecord.uid, {
    tenantId,
    role: 'employee',
    employeeCode: cleanCode,
  });

  const now = FieldValue.serverTimestamp();
  const tenantRef = db.collection('tenants').doc(tenantId);
  const status = requireOtp ? 'pending_verification' : 'active';

  const batch = db.batch();
  batch.set(tenantRef.collection('employees').doc(userRecord.uid), {
    id: userRecord.uid,
    tenantId,
    uid: userRecord.uid,
    employeeCode: cleanCode,
    fullName: fullName.trim(),
    email: email?.trim().toLowerCase() ?? '',
    authEmail: syntheticEmail,
    phoneNumber: cleanPhone,
    phoneVerified: !requireOtp,
    department: department.trim(),
    designation: designation.trim(),
    assignedZone: assignedZone.trim(),
    status,
    activeSessionId: null,
    createdAt: now,
    updatedAt: now,
  });
  batch.set(db.collection('login_identifiers').doc(codeKey), {
    tenantId,
    uid: userRecord.uid,
    authEmail: syntheticEmail,
    type: 'employee_code',
  });
  batch.set(db.collection('login_identifiers').doc(phoneKey), {
    tenantId,
    uid: userRecord.uid,
    authEmail: syntheticEmail,
    type: 'phone',
  });
  batch.update(tenantRef.collection('usage').doc('current'), {
    employeeCount: FieldValue.increment(1),
    estimatedFunctionCalls: FieldValue.increment(1),
    estimatedFirestoreWrites: FieldValue.increment(3),
    lastUpdatedAt: now,
  });
  batch.set(tenantRef.collection('audit_logs').doc(), {
    tenantId,
    actorUid: request.auth!.uid,
    actorRole: request.auth!.token.role,
    action: 'EMPLOYEE_CREATED',
    targetType: 'employee',
    targetId: userRecord.uid,
    summary: `Created employee ${cleanCode} (${fullName.trim()})`,
    createdAt: now,
  });
  await batch.commit();

  return { employeeId: userRecord.uid, employeeCode: cleanCode, status };
});

/**
 * Admin-only employee profile update.
 */
export const updateEmployee = onCall(async (request) => {
  const { tenantId, employeeId, patch } = (request.data ?? {}) as {
    tenantId: string;
    employeeId: string;
    patch: Record<string, unknown>;
  };
  assertTenantAdmin(request.auth, tenantId);
  if (!employeeId || !patch) throw new HttpsError('invalid-argument', 'Employee ID and patch required.');

  const empRef = db.collection('tenants').doc(tenantId).collection('employees').doc(employeeId);
  const snap = await empRef.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Employee not found.');

  const allowed: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  for (const field of ['fullName', 'email', 'phoneNumber', 'department', 'designation', 'assignedZone', 'status']) {
    if (patch[field] !== undefined) allowed[field] = patch[field];
  }
  await empRef.update(allowed);

  await db.collection('tenants').doc(tenantId).collection('audit_logs').add({
    tenantId,
    actorUid: request.auth!.uid,
    actorRole: request.auth!.token.role,
    action: 'EMPLOYEE_UPDATED',
    targetType: 'employee',
    targetId: employeeId,
    summary: `Updated employee ${snap.data()!.employeeCode}`,
    createdAt: FieldValue.serverTimestamp(),
  });
  return { employeeId };
});

/**
 * Admin-only password reset for an employee within the same tenant.
 */
export const resetEmployeePassword = onCall(async (request) => {
  const { tenantId, employeeId, newPassword } = (request.data ?? {}) as Record<string, string>;
  assertTenantAdmin(request.auth, tenantId);
  if (!employeeId || !newPassword || newPassword.length < 8) {
    throw new HttpsError('invalid-argument', 'Employee ID and password (8+ chars) required.');
  }

  const empRef = db.collection('tenants').doc(tenantId).collection('employees').doc(employeeId);
  const snap = await empRef.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Employee not found.');

  await auth.updateUser(employeeId, { password: newPassword });
  await db.collection('tenants').doc(tenantId).collection('audit_logs').add({
    tenantId,
    actorUid: request.auth!.uid,
    actorRole: request.auth!.token.role,
    action: 'EMPLOYEE_PASSWORD_RESET',
    targetType: 'employee',
    targetId: employeeId,
    summary: `Reset password for ${snap.data()!.employeeCode}`,
    createdAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
});

/**
 * Admin-only safe employee deletion (blocks if employee has active open session).
 */
export const deleteEmployee = onCall(async (request) => {
  const { tenantId, employeeId } = (request.data ?? {}) as Record<string, string>;
  assertTenantAdmin(request.auth, tenantId);
  if (!employeeId) throw new HttpsError('invalid-argument', 'Employee ID required.');

  const tenantRef = db.collection('tenants').doc(tenantId);
  const empRef = tenantRef.collection('employees').doc(employeeId);
  const snap = await empRef.get();
  if (!snap.exists) throw new HttpsError('not-found', 'Employee not found.');
  const emp = snap.data()!;
  if (emp.activeSessionId) {
    throw new HttpsError('failed-precondition', 'Cannot delete employee while checked in.');
  }

  const batch = db.batch();
  batch.delete(empRef);
  batch.delete(db.collection('login_identifiers').doc(`${tenantId}:code:${normalizeIdentifier(emp.employeeCode)}`));
  batch.delete(db.collection('login_identifiers').doc(`${tenantId}:phone:${normalizeIdentifier(emp.phoneNumber)}`));
  batch.set(tenantRef.collection('audit_logs').doc(), {
    tenantId,
    actorUid: request.auth!.uid,
    actorRole: request.auth!.token.role,
    action: 'EMPLOYEE_DELETED',
    targetType: 'employee',
    targetId: employeeId,
    summary: `Deleted employee ${emp.employeeCode}`,
    createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  await auth.deleteUser(employeeId).catch(() => undefined);
  return { ok: true };
});

/**
 * Atomic server-timestamped CHECK-IN using Firestore transaction.
 */
export const checkIn = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const { tenantId, location, photo, clientCapturedAt, notes = '' } = request.data ?? {};
  if (request.auth.token.tenantId !== tenantId) {
    throw new HttpsError('permission-denied', 'Tenant mismatch.');
  }
  if (!location) throw new HttpsError('invalid-argument', 'GPS location is required.');

  const uid = request.auth.uid;
  assertValidAttendancePhoto(tenantId, uid, photo as Record<string, unknown> | undefined);

  const tenantRef = db.collection('tenants').doc(tenantId);
  const empRef = tenantRef.collection('employees').doc(uid);
  const serverNow = new Date();
  const serverTimestamp = Timestamp.fromDate(serverNow);

  return db.runTransaction(async (tx) => {
    const [tenantSnap, empSnap] = await Promise.all([tx.get(tenantRef), tx.get(empRef)]);
    if (!empSnap.exists) throw new HttpsError('not-found', 'Employee profile not found.');

    const emp = empSnap.data()!;
    if (emp.status !== 'active') {
      throw new HttpsError('failed-precondition', 'Account is not active.');
    }
    if (emp.activeSessionId) {
      throw new HttpsError('already-exists', 'Active attendance session already exists.');
    }

    const settings = tenantSnap.data()?.settings ?? {};
    const timeZone = (settings.timezone as string) || 'Asia/Kolkata';
    const lateCutoff = Number(settings.lateCutoffMinutes ?? 570);
    const maxAccuracy = Number(settings.maxGpsAccuracyMeters ?? 150);
    if (Number(location.accuracyMeters) > maxAccuracy) {
      throw new HttpsError(
        'failed-precondition',
        `GPS accuracy (±${Math.round(location.accuracyMeters)}m) exceeds limit (±${maxAccuracy}m).`
      );
    }

    const workDate = getDateKey(serverNow, timeZone);
    const punctuality = getMinutesOfDay(serverNow, timeZone) > lateCutoff ? 'late' : 'on_time';
    const sessionRef = tenantRef.collection('attendance_sessions').doc();
    const eventRef = tenantRef.collection('attendance_events').doc();
    const summaryRef = tenantRef.collection('daily_summaries').doc(workDate);

    tx.set(sessionRef, {
      id: sessionRef.id,
      tenantId,
      employeeId: uid,
      employeeUid: uid,
      employeeCode: emp.employeeCode,
      workDate,
      checkInAt: serverTimestamp,
      checkOutAt: null,
      checkInClientAt: clientCapturedAt ?? null,
      checkOutClientAt: null,
      checkInLocation: location,
      checkOutLocation: null,
      checkInPhoto: photo,
      checkOutPhoto: null,
      durationMinutes: null,
      sessionStatus: 'working',
      punctuality,
      notes: String(notes).trim(),
      correctionCount: 0,
      updatedAt: serverTimestamp,
    });
    tx.set(eventRef, {
      id: eventRef.id,
      sessionId: sessionRef.id,
      tenantId,
      employeeUid: uid,
      type: 'CHECK_IN',
      serverAt: serverTimestamp,
      location,
      photo,
    });
    tx.update(empRef, { activeSessionId: sessionRef.id, updatedAt: serverTimestamp });
    tx.set(
      summaryRef,
      {
        date: workDate,
        tenantId,
        checkedInCount: FieldValue.increment(1),
        workingCount: FieldValue.increment(1),
        lateCount: FieldValue.increment(punctuality === 'late' ? 1 : 0),
        updatedAt: serverTimestamp,
      },
      { merge: true }
    );
    tx.update(tenantRef.collection('usage').doc('current'), {
      attendanceRecordCount: FieldValue.increment(1),
      photoCount: FieldValue.increment(1),
      uploadCount: FieldValue.increment(1),
      estimatedStorageBytes: FieldValue.increment(Number(photo.sizeBytes ?? 0)),
      estimatedFunctionCalls: FieldValue.increment(1),
      lastUpdatedAt: serverTimestamp,
    });

    return { sessionId: sessionRef.id, workDate, punctuality };
  });
});

/**
 * Atomic server-timestamped CHECK-OUT preserving punctuality (`late` / `on_time`).
 */
export const checkOut = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.');
  const { tenantId, sessionId, location, photo, clientCapturedAt, notes = '' } =
    request.data ?? {};
  if (request.auth.token.tenantId !== tenantId) {
    throw new HttpsError('permission-denied', 'Tenant mismatch.');
  }
  if (!sessionId || !location) {
    throw new HttpsError('invalid-argument', 'Session ID and GPS location are required.');
  }

  const uid = request.auth.uid;
  assertValidAttendancePhoto(tenantId, uid, photo as Record<string, unknown> | undefined);

  const tenantRef = db.collection('tenants').doc(tenantId);
  const empRef = tenantRef.collection('employees').doc(uid);
  const sessionRef = tenantRef.collection('attendance_sessions').doc(sessionId);
  const serverNow = new Date();
  const serverTimestamp = Timestamp.fromDate(serverNow);

  return db.runTransaction(async (tx) => {
    const [empSnap, sessionSnap] = await Promise.all([tx.get(empRef), tx.get(sessionRef)]);
    if (!empSnap.exists || !sessionSnap.exists) {
      throw new HttpsError('not-found', 'Active session not found.');
    }
    const session = sessionSnap.data()!;
    if (session.employeeUid !== uid) {
      throw new HttpsError('permission-denied', 'Cannot close another employee session.');
    }
    if (session.checkOutAt) {
      throw new HttpsError('failed-precondition', 'Session is already checked out.');
    }

    const checkInMs = (session.checkInAt as Timestamp).toMillis();
    const durationMinutes = Math.max(0, Math.round((serverNow.getTime() - checkInMs) / 60000));
    const summaryRef = tenantRef.collection('daily_summaries').doc(session.workDate as string);
    const eventRef = tenantRef.collection('attendance_events').doc();

    tx.update(sessionRef, {
      checkOutAt: serverTimestamp,
      checkOutClientAt: clientCapturedAt ?? null,
      checkOutLocation: location,
      checkOutPhoto: photo,
      durationMinutes,
      sessionStatus: 'completed',
      notes: String(notes).trim()
        ? session.notes
          ? `${session.notes} | Out: ${String(notes).trim()}`
          : String(notes).trim()
        : session.notes,
      updatedAt: serverTimestamp,
    });
    tx.set(eventRef, {
      id: eventRef.id,
      sessionId,
      tenantId,
      employeeUid: uid,
      type: 'CHECK_OUT',
      serverAt: serverTimestamp,
      location,
      photo,
    });
    tx.update(empRef, { activeSessionId: null, updatedAt: serverTimestamp });
    tx.set(
      summaryRef,
      {
        workingCount: FieldValue.increment(-1),
        completedCount: FieldValue.increment(1),
        updatedAt: serverTimestamp,
      },
      { merge: true }
    );
    tx.update(tenantRef.collection('usage').doc('current'), {
      photoCount: FieldValue.increment(1),
      uploadCount: FieldValue.increment(1),
      estimatedStorageBytes: FieldValue.increment(Number(photo.sizeBytes ?? 0)),
      estimatedFunctionCalls: FieldValue.increment(1),
      lastUpdatedAt: serverTimestamp,
    });

    return { sessionId, durationMinutes, sessionStatus: 'completed' };
  });
});

/**
 * Admin-only authoritative attendance correction with audit trail and daily summary sync.
 */
export const correctAttendance = onCall(async (request) => {
  const { tenantId, sessionId, checkInAt, checkOutAt, sessionStatus, punctuality, reason } =
    (request.data ?? {}) as Record<string, string | null | undefined>;

  assertTenantAdmin(request.auth, String(tenantId ?? ''));
  if (!sessionId || !reason || reason.trim().length < 3) {
    throw new HttpsError('invalid-argument', 'Session ID and correction reason are required.');
  }

  const tenantRef = db.collection('tenants').doc(String(tenantId));
  const sessionRef = tenantRef.collection('attendance_sessions').doc(sessionId);
  const serverTimestamp = FieldValue.serverTimestamp();

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(sessionRef);
    if (!snap.exists) throw new HttpsError('not-found', 'Attendance session not found.');
    const before = snap.data()!;

    const nextIn = checkInAt ? Timestamp.fromDate(new Date(checkInAt)) : (before.checkInAt as Timestamp);
    const nextOut =
      checkOutAt === null
        ? null
        : checkOutAt
        ? Timestamp.fromDate(new Date(checkOutAt))
        : (before.checkOutAt as Timestamp | null);
    const durationMinutes =
      nextOut !== null
        ? Math.max(0, Math.round((nextOut.toMillis() - nextIn.toMillis()) / 60000))
        : null;
    const nextStatus = sessionStatus ?? (nextOut ? 'completed' : before.sessionStatus);
    const nextPunctuality = punctuality ?? before.punctuality;

    tx.update(sessionRef, {
      checkInAt: nextIn,
      checkOutAt: nextOut,
      durationMinutes,
      sessionStatus: nextStatus,
      punctuality: nextPunctuality,
      correctionCount: FieldValue.increment(1),
      updatedAt: serverTimestamp,
    });

    if (before.punctuality !== nextPunctuality) {
      const summaryRef = tenantRef.collection('daily_summaries').doc(before.workDate as string);
      tx.set(
        summaryRef,
        {
          lateCount: FieldValue.increment(nextPunctuality === 'late' ? 1 : -1),
          updatedAt: serverTimestamp,
        },
        { merge: true }
      );
    }

    tx.set(tenantRef.collection('audit_logs').doc(), {
      tenantId,
      actorUid: request.auth!.uid,
      actorRole: request.auth!.token.role,
      action: 'ATTENDANCE_CORRECTED',
      targetType: 'attendance_session',
      targetId: sessionId,
      summary: `Corrected ${before.employeeCode} (${before.workDate}): ${reason.trim()}`,
      createdAt: serverTimestamp,
    });

    return { sessionId, durationMinutes, sessionStatus: nextStatus, punctuality: nextPunctuality };
  });
});

/**
 * Tenant-scoped permanent deletion of attendance records + Storage objects for a tenant.
 */
export const resetTenantAttendanceData = onCall(async (request) => {
  const { tenantId } = (request.data ?? {}) as { tenantId: string };
  assertTenantAdmin(request.auth, tenantId);

  const tenantRef = db.collection('tenants').doc(tenantId);
  const collections = ['attendance_sessions', 'attendance_events', 'daily_summaries'];
  let deletedDocs = 0;

  for (const name of collections) {
    while (true) {
      const snap = await tenantRef.collection(name).limit(400).get();
      if (snap.empty) break;
      const batch = db.batch();
      snap.docs.forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
      deletedDocs += snap.size;
      if (snap.size < 400) break;
    }
  }

  const bucket = storage.bucket();
  await bucket.deleteFiles({ prefix: `tenants/${tenantId}/attendance/` });

  await tenantRef.collection('usage').doc('current').set(
    {
      attendanceRecordCount: 0,
      photoCount: 0,
      estimatedStorageBytes: 0,
      lastUpdatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  await tenantRef.collection('audit_logs').add({
    tenantId,
    actorUid: request.auth!.uid,
    actorRole: request.auth!.token.role,
    action: 'TENANT_ATTENDANCE_RESET',
    targetType: 'tenant',
    targetId: tenantId,
    summary: `Cleared ${deletedDocs} tenant attendance records and photos`,
    createdAt: FieldValue.serverTimestamp(),
  });

  return { deletedDocs };
});
