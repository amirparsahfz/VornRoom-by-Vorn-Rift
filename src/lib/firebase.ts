/**
 * Firebase client, loaded on demand.
 *
 * The SDK is deliberately **not** part of the initial bundle: a visitor on a public
 * page never needs it until they open the auth dialog, and the live room / dashboard
 * only need it once they are entered. This module keeps the same small API the rest of
 * the app already uses (`authFetch`, `signInWithGoogle`, `logOut`, `getCurrentUser`).
 */
import type { Auth, User } from 'firebase/auth';

let bootstrapPromise: Promise<{ auth: Auth; mod: typeof import('firebase/auth') }> | null = null;
let cachedUser: User | null = null;

function loadFirebase() {
  if (!bootstrapPromise) {
    bootstrapPromise = (async () => {
      const [firebaseApp, firebaseAuth, firebaseConfig] = await Promise.all([
        import('firebase/app'),
        import('firebase/auth'),
        import('../../firebase-applet-config.json'),
      ]);
      const config = firebaseConfig.default ?? firebaseConfig;
      const app = firebaseApp.getApps().length
        ? firebaseApp.getApp()
        : firebaseApp.initializeApp(config as Record<string, string>);
      const auth = firebaseAuth.getAuth(app);
      return { auth, mod: firebaseAuth };
    })().catch((err) => {
      // Allow a later retry (e.g. flaky network) instead of caching the failure forever.
      bootstrapPromise = null;
      throw err;
    });
  }
  return bootstrapPromise;
}

export async function signInWithGoogle(): Promise<string | null> {
  const { auth, mod } = await loadFirebase();
  const provider = new mod.GoogleAuthProvider();
  const cred = await mod.signInWithPopup(auth, provider);
  return cred.user ? cred.user.getIdToken() : null;
}

export async function logOut(): Promise<void> {
  if (!bootstrapPromise && !cachedUser) return;
  try {
    const { auth, mod } = await loadFirebase();
    await mod.signOut(auth);
  } catch {
    // ignore optional firebase signout failure
  }
  cachedUser = null;
}

/** Subscribes to Firebase auth state, loading the SDK if it is not loaded yet. */
export function subscribeAuthState(callback: (user: User | null) => void): () => void {
  let unsub: (() => void) | null = null;
  let cancelled = false;

  void loadFirebase()
    .then(({ auth, mod }) => {
      if (cancelled) return;
      unsub = mod.onAuthStateChanged(auth, (user) => {
        cachedUser = user;
        callback(user);
      });
    })
    .catch(() => {
      if (!cancelled) callback(null);
    });

  return () => {
    cancelled = true;
    unsub?.();
  };
}

/** Last known user, or null. Never triggers a load, so it is safe in render paths. */
export function getCurrentUser(): User | null {
  return cachedUser;
}

export async function getOptionalFirebaseIdToken(): Promise<string | null> {
  if (!bootstrapPromise && !cachedUser) return null;
  try {
    const { auth } = await loadFirebase();
    await auth.authStateReady();
    if (!auth.currentUser) return null;
    return await auth.currentUser.getIdToken();
  } catch {
    return null;
  }
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const mod = await import('./authClient.ts');
  return mod.authFetch(input, init);
}
