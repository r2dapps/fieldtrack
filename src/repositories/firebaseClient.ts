import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  connectAuthEmulator,
  getAuth,
  inMemoryPersistence,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, type Firestore } from 'firebase/firestore';

/**
 * Spark-plan Firebase: Authentication + Cloud Firestore only.
 * (Cloud Functions and Cloud Storage both require the paid Blaze plan.)
 */
export interface FirebaseBundle {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
}

let cachedBundle: FirebaseBundle | null = null;
let provisioningAuth: Auth | null = null;

const USE_EMULATORS = import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true';

function firebaseOptions() {
  return {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  };
}

export function isFirebaseConfigured(): boolean {
  return (
    import.meta.env.VITE_BACKEND_MODE === 'firebase' &&
    Boolean(import.meta.env.VITE_FIREBASE_API_KEY) &&
    Boolean(import.meta.env.VITE_FIREBASE_PROJECT_ID)
  );
}

export function getFirebaseBundle(): FirebaseBundle | null {
  if (!isFirebaseConfigured()) return null;
  if (cachedBundle) return cachedBundle;

  const app = getApps().find((a) => a.name === '[DEFAULT]') ?? initializeApp(firebaseOptions());
  const auth = getAuth(app);
  const db = getFirestore(app);

  if (USE_EMULATORS) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }

  cachedBundle = { app, auth, db };
  return cachedBundle;
}

/**
 * A second, throw-away Auth instance used ONLY to create an employee's login.
 * Creating an account signs that account in; doing it on a separate app instance keeps the
 * owner/admin who is doing the work signed in on the main one. Nothing is persisted.
 */
export async function getProvisioningAuth(): Promise<Auth> {
  if (provisioningAuth) return provisioningAuth;
  const app =
    getApps().find((a) => a.name === 'provisioner') ?? initializeApp(firebaseOptions(), 'provisioner');
  const auth = getAuth(app);
  if (USE_EMULATORS) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  }
  await setPersistence(auth, inMemoryPersistence);
  provisioningAuth = auth;
  return auth;
}
