// src/lib/firebase-admin.ts
import 'server-only';
import * as admin from 'firebase-admin';

const isDev = process.env.NODE_ENV !== 'production';

console.log('🔥 [firebase-admin] module loaded (about to init)');

/**
 * Parse JSON from env (handles escaped \n in private keys).
 */
function parseEnvJson(raw: string) {
  const cleaned = raw.replace(/\\n/g, '\n');
  return JSON.parse(cleaned);
}

/**
 * Decide which credential to use for Firebase Admin:
 * - FIREBASE_SERVICE_ACCOUNT_KEY / FIREBASE_SERVICE_ACCOUNT_KEY_JSON (JSON string)
 * - Application Default Credentials (Cloud Run / Hosting)
 */
function buildCredential(): { credential: admin.credential.Credential; source: string } {
  console.log('🔥 [firebase-admin] buildCredential() start');

  const raw =
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY ||
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY_JSON;

  if (raw) {
    try {
      const parsed = parseEnvJson(raw);
      if (isDev) {
        console.log('✅ [firebase-admin] using FIREBASE_SERVICE_ACCOUNT_KEY (env JSON)');
      }
      return {
        credential: admin.credential.cert(parsed as any),
        source: 'FIREBASE_SERVICE_ACCOUNT_KEY',
      };
    } catch (e) {
      console.error('❌ [firebase-admin] FIREBASE_SERVICE_ACCOUNT_KEY JSON invalid:', e);
      // fall through to ADC
    }
  }

  if (isDev) {
    console.log('ℹ️ [firebase-admin] using applicationDefault() (ADC)');
  }
  return {
    credential: admin.credential.applicationDefault(),
    source: 'applicationDefault',
  };
}

/* ─────────────────────────────────────────
 * One-time initialization (per process)
 * ───────────────────────────────────────── */

function initFirebaseAdmin() {
  console.log('🔥 [firebase-admin] initFirebaseAdmin() start');

  if (!admin.apps.length) {
    const { credential, source } = buildCredential();

    const projectId =
      process.env.FIREBASE_PROJECT_ID ||
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
      process.env.GOOGLE_CLOUD_PROJECT ||
      process.env.GCLOUD_PROJECT;

    const storageBucket =
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ||
      process.env.FIREBASE_STORAGE_BUCKET;

    const app = admin.initializeApp({
      credential,
      projectId,
      storageBucket,
    });

    const db = admin.firestore(app);
    db.settings({ ignoreUndefinedProperties: true });

    console.log('✅ [firebase-admin] Firebase Admin SDK initialized.', {
      source,
      projectId: app.options.projectId,
      storageBucket: app.options.storageBucket,
    });

    return {
      adminApp: app,
      adminDb: db,
      adminAuth: admin.auth(app),
      adminStorage: admin.storage(app), // Storage; call .bucket() where needed
    };
  } else {
    const app = admin.app();
    const db = admin.firestore(app);
    db.settings({ ignoreUndefinedProperties: true });

    if (isDev) {
      console.log('ℹ️ [firebase-admin] already initialized, reusing default app.');
    }

    return {
      adminApp: app,
      adminDb: db,
      adminAuth: admin.auth(app),
      adminStorage: admin.storage(app),
    };
  }
}

/**
 * Singleton instance for this process.
 */
const singleton = initFirebaseAdmin();

/**
 * Preferred accessor for other modules that want adminDb/adminAuth/etc.
 * This is what `/api/auth/session/route.ts` and `/api/auth/signup/route.ts` expect.
 */
export function getFirebaseAdmin() {
  return singleton;
}

export const adminApp = singleton.adminApp;
export const adminDb = singleton.adminDb;
export const adminAuth = singleton.adminAuth;
export const adminStorage = singleton.adminStorage;

/**
 * Optional health check used by some routes.
 */
export async function ensureAdminReady(timeoutMs = 3000): Promise<void> {
  const { adminDb } = singleton;
  try {
    await Promise.race([
      adminDb.collection('_health').limit(1).get(),
      new Promise<void>((_, reject) =>
        setTimeout(
          () => reject(new Error('Firestore connectivity check timed out')),
          timeoutMs,
        ),
      ),
    ]);
  } catch (err) {
    console.warn('⚠️ [firebase-admin] Firebase Admin health check failed (non-fatal):', err);
  }
}

/* Convenience exports that do NOT touch the default app */
export const FieldValue = admin.firestore.FieldValue;
export const Timestamp = admin.firestore.Timestamp;

export default admin;
