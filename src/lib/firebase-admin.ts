// src/lib/firebase-admin.ts
import 'server-only';
import * as admin from 'firebase-admin';

let cachedApp: admin.app.App | null = null;

function initFirebaseAdmin(): admin.app.App {
  if (cachedApp) return cachedApp;

  const projectId =
  process.env.FIREBASE_PROJECT_ID ||
  process.env.GOOGLE_CLOUD_PROJECT ||
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;

  const storageBucket =
    process.env.FIREBASE_STORAGE_BUCKET ||
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;

  console.log('🔥 [firebase-admin] initFirebaseAdmin() start', {
    projectId,
    storageBucket,
    nodeEnv: process.env.NODE_ENV,
  });

  try {
    // Use existing app if something else initialized admin first
    const app =
      admin.apps.length > 0
        ? admin.app()
        : admin.initializeApp({
            credential: admin.credential.applicationDefault(),
            ...(projectId ? { projectId } : {}),
            ...(storageBucket ? { storageBucket } : {}),
          });

    cachedApp = app;

    console.log('✅ [firebase-admin] Firebase Admin SDK initialized via ADC.');
    return app;
  } catch (err) {
    console.error('❌ [firebase-admin] Failed to initialize Firebase Admin via ADC:', err);
    throw err;
  }
}

export function getFirebaseAdmin() {
  const app = initFirebaseAdmin();
  const adminAuth = admin.auth(app);
  const adminDb = admin.firestore(app);
  const adminStorage = admin.storage(app);

  return { app, adminAuth, adminDb, adminStorage };
}

// Keep convenient named exports for existing imports
const { adminAuth, adminDb, adminStorage } = getFirebaseAdmin();
export { adminAuth, adminDb, adminStorage };

export async function ensureAdminReady() {
  const { adminDb } = getFirebaseAdmin();
  try {
    await adminDb.collection('_admin_health').limit(1).get();
  } catch (err: any) {
    console.warn(
      '⚠️ [firebase-admin] Firebase Admin health check failed (non-fatal):',
      err?.message || err
    );
  }
}
