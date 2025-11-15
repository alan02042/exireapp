// src/lib/firebase.ts
import { initializeApp, getApps, getApp, type FirebaseOptions } from "firebase/app";
import { getAuth, connectAuthEmulator, type Auth } from "firebase/auth";
import { getFirestore, connectFirestoreEmulator, type Firestore } from "firebase/firestore";
import { getStorage, connectStorageEmulator, type FirebaseStorage } from "firebase/storage";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";

/* ----------------------------- config ----------------------------- */
const firebaseConfig: FirebaseOptions = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

/* ----------------------------- init ----------------------------- */
function initializeServices() {
  const required: (keyof FirebaseOptions)[] = [
    "apiKey",
    "authDomain",
    "projectId",
    "storageBucket",
    "messagingSenderId",
    "appId",
  ];
  const missing = required.filter((k) => !firebaseConfig[k]);
  if (missing.length) {
    console.warn(`[firebase] Missing env for: ${missing.join(", ")}. Check .env.local (NEXT_PUBLIC_*).`);
  }

  const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

  /* ----------------------------- App Check ----------------------------- */
  const isBrowser = typeof window !== "undefined";
  if (isBrowser && process.env.NEXT_PUBLIC_DISABLE_APPCHECK !== "true") {
    const g = globalThis as any;
    if (!g.__appCheckInited) {
      const siteKey = process.env.NEXT_PUBLIC_RECAPTCHA_V3_KEY;
      if (process.env.NEXT_PUBLIC_APPCHECK_DEBUG === "true") {
        (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN =
          process.env.NEXT_PUBLIC_APPCHECK_DEBUG_TOKEN || true;
      }
      if (!siteKey) {
        console.warn("[firebase] NEXT_PUBLIC_RECAPTCHA_V3_KEY missing. If App Check is enforced, requests will fail.");
      } else {
        try {
          initializeAppCheck(app, {
            provider: new ReCaptchaV3Provider(siteKey),
            isTokenAutoRefreshEnabled: true,
          });
          g.__appCheckInited = true;
          if (process.env.NODE_ENV === "development") {
            console.log("[AppCheck] init OK · appId:", app.options.appId, "· v3 key:", siteKey.slice(0, 8) + "…");
          }
        } catch (err) {
          console.warn("[firebase] App Check init skipped:", err);
        }
      }
    }
  }

  /* ----------------------------- SDK instances ----------------------------- */
  const auth = getAuth(app);
  const db = getFirestore(app);
  const storage = getStorage(app);
  return { app, auth, db, storage };
}

/* ----------------------------- emulators ----------------------------- */
function connectToEmulators(auth: Auth, db: Firestore, storage: FirebaseStorage) {
  if (process.env.NEXT_PUBLIC_USE_EMULATORS === "true") {
    const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
    const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:10000";
    const storageHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST || "127.0.0.1:10008";

    const [firestoreIp, firestorePortStr] = firestoreHost.split(":");
    const [storageIp, storagePortStr] = storageHost.split(":");
    const firestorePort = parseInt(firestorePortStr || "8080", 10);
    const storagePort = parseInt(storagePortStr || "10008", 10);

    connectFirestoreEmulator(db, firestoreIp, firestorePort);
    connectAuthEmulator(auth, authHost.startsWith("http") ? authHost : `http://${authHost}`);
    connectStorageEmulator(storage, storageIp, storagePort);

    console.log("[firebase] Connected to emulators:", {
      firestore: `${firestoreIp}:${firestorePort}`,
      auth: authHost,
      storage: `${storageIp}:${storagePort}`,
    });
  }
}

/* ----------------------------- boot ----------------------------- */
const { app, auth, db, storage } = initializeServices();

/* ----------------------------- dev diagnostics ----------------------------- */
if (process.env.NODE_ENV === "development") {
  const proj = firebaseConfig.projectId || "(unset)";
  const appId = app.options.appId;
  console.log("[firebase] projectId:", proj, "· appId:", appId);

  // quick mismatch guard – helps diagnose 401 CREATE_SESSION_FAILED
  const adminProject = process.env.GCLOUD_PROJECT || process.env.FIREBASE_CONFIG;
  if (adminProject && !adminProject.includes(proj)) {
    console.warn(
      `[firebase] ⚠️ Possible project mismatch: client=${proj} · admin=${adminProject}. ` +
        "Both must match or /api/auth/session will fail."
    );
  }

  if (process.env.NEXT_PUBLIC_USE_EMULATORS === "true") {
    connectToEmulators(auth, db, storage);
  }
}

/* ----------------------------- exports ----------------------------- */
export { app, auth, db, storage };

if (typeof window !== "undefined") {
  (window as any).__exire = { app, auth, db, storage };
}
