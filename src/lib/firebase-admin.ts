import { cert, getApps, getApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

type FirebaseServiceAccount = {
  project_id?: string;
  projectId?: string;
  client_email?: string;
  clientEmail?: string;
  private_key?: string;
  privateKey?: string;
};

function resolveFirebaseAdminOptions() {
  const rawServiceAccount = process.env['FIREBASE_SERVICE_ACCOUNT_JSON']?.trim();
  if (rawServiceAccount) {
    let account: FirebaseServiceAccount;
    try {
      const parsed: unknown = JSON.parse(rawServiceAccount);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Service-account JSON must be an object.');
      }
      account = parsed as FirebaseServiceAccount;
    } catch {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON must contain valid service-account JSON.');
    }

    const projectId = account.project_id || account.projectId || process.env['FIREBASE_PROJECT_ID'] || firebaseConfig.projectId;
    const clientEmail = account.client_email || account.clientEmail;
    const privateKey = (account.private_key || account.privateKey || '').replace(/\\n/g, '\n');
    if (!projectId || !clientEmail || !privateKey) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is missing project_id, client_email, or private_key.');
    }
    return { projectId, credential: cert({ projectId, clientEmail, privateKey }) };
  }

  const clientEmail = process.env['FIREBASE_CLIENT_EMAIL']?.trim();
  const privateKey = process.env['FIREBASE_PRIVATE_KEY']?.replace(/\\n/g, '\n').trim();
  if (clientEmail || privateKey) {
    if (!clientEmail || !privateKey) {
      throw new Error('Set both FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY when using split Firebase credentials.');
    }
    const projectId = process.env['FIREBASE_PROJECT_ID'] || firebaseConfig.projectId;
    return { projectId, credential: cert({ projectId, clientEmail, privateKey }) };
  }

  // On Google Cloud, Application Default Credentials may be available automatically.
  // On Railway, configure FIREBASE_SERVICE_ACCOUNT_JSON for Firebase token verification.
  return { projectId: process.env['FIREBASE_PROJECT_ID'] || firebaseConfig.projectId, credential: undefined };
}

const adminOptions = getApps().length ? null : resolveFirebaseAdminOptions();
const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: adminOptions!.projectId,
      ...(adminOptions!.credential ? { credential: adminOptions!.credential } : {}),
    });

export const adminAuth = getAuth(adminApp);
