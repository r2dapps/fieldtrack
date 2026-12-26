import type {
  AttendanceRepository,
  AuthRepository,
  EmployeeRepository,
  PlatformRepository,
  TenantRepository,
} from './contracts';

const USE_FIREBASE = import.meta.env.VITE_BACKEND_MODE === 'firebase';

/**
 * The data layer (and with it the whole Firebase SDK) is the largest part of the app, and
 * nothing on the sign-in screen needs it to draw. It is therefore loaded as a separate
 * file, in the background, the first time any repository method is called.
 *
 * Strict factory: when VITE_BACKEND_MODE=firebase this NEVER falls back to localStorage.
 */
const loadFirebase = () => import('./firebaseAdapter');
const loadLocal = () => import('./localStorageAdapter');

/** A stand-in whose every method waits for the real repository, then calls it. */
function lazyRepository<T extends object>(create: () => Promise<T>): T {
  let instance: Promise<T> | null = null;
  return new Proxy({} as T, {
    get(_target, method) {
      return (...args: unknown[]) =>
        (instance ??= create()).then((repo) =>
          (repo as Record<PropertyKey, (...a: unknown[]) => unknown>)[method](...args)
        );
    },
  });
}

export const authRepository = lazyRepository<AuthRepository>(() =>
  USE_FIREBASE ? loadFirebase().then((m) => new m.FirebaseAuthRepository()) : loadLocal().then((m) => new m.LocalAuthRepository())
);

export const tenantRepository = lazyRepository<TenantRepository>(() =>
  USE_FIREBASE ? loadFirebase().then((m) => new m.FirebaseTenantRepository()) : loadLocal().then((m) => new m.LocalTenantRepository())
);

export const employeeRepository = lazyRepository<EmployeeRepository>(() =>
  USE_FIREBASE ? loadFirebase().then((m) => new m.FirebaseEmployeeRepository()) : loadLocal().then((m) => new m.LocalEmployeeRepository())
);

export const attendanceRepository = lazyRepository<AttendanceRepository>(() =>
  USE_FIREBASE ? loadFirebase().then((m) => new m.FirebaseAttendanceRepository()) : loadLocal().then((m) => new m.LocalAttendanceRepository())
);

export const platformRepository = lazyRepository<PlatformRepository>(() =>
  USE_FIREBASE ? loadFirebase().then((m) => new m.FirebasePlatformRepository()) : loadLocal().then((m) => new m.LocalPlatformRepository())
);

export const isLocalPreviewMode = !USE_FIREBASE;
