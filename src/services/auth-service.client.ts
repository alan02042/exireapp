// src/services/auth-service.client.ts
"use client";

import {
  applyActionCode,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  setPersistence,
  browserLocalPersistence,
  signOut,
  type UserCredential,
} from "firebase/auth";
import { auth } from "@/lib/firebase";

/* ──────────────────────────
   Verification email throttle
   ────────────────────────── */
const VERIF_TS_KEY = (uid?: string) =>
  uid ? `lastVerificationEmailAt:${uid}` : "lastVerificationEmailAt";

function canSendVerificationNow(key = VERIF_TS_KEY()): boolean {
  try {
    const last = Number(localStorage.getItem(key) || 0);
    return !last || Date.now() - last > 60_000; // 60s cooldown
  } catch {
    return true;
  }
}

function verificationCooldownMsLeft(key = VERIF_TS_KEY()): number {
  try {
    const last = Number(localStorage.getItem(key) || 0);
    if (!last) return 0;
    const elapsed = Date.now() - last;
    return Math.max(0, 60_000 - elapsed);
  } catch {
    return 0;
  }
}

function markVerificationSent(key = VERIF_TS_KEY()): void {
  try {
    localStorage.setItem(key, String(Date.now()));
  } catch {}
}

/* ──────────────────────────
   Fetch with timeout (no-store + include by default)
   ────────────────────────── */
async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit & { timeoutMs?: number } = {}
) {
  const { timeoutMs = 12_000, headers, credentials, cache, ...rest } = init;
  const ac = new AbortController();
  const id = timeoutMs > 0 ? setTimeout(() => ac.abort(), timeoutMs) : null;

  try {
    return await fetch(input, {
      ...rest,
      signal: ac.signal,
      credentials: credentials ?? "include",
      cache: cache ?? "no-store",
      headers: {
        "Cache-Control": "no-store",
        ...(headers || {}),
      },
    });
  } finally {
    if (id) clearTimeout(id);
  }
}

/* ──────────────────────────
   reCAPTCHA v2 verification
   ────────────────────────── */
async function verifyRecaptcha(token: string): Promise<void> {
  const res = await fetchWithTimeout("/api/recaptcha/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });

  const data: any = await res.json().catch(() => ({}));
  const codes =
    (Array.isArray(data?.["error-codes"]) && data["error-codes"]) ||
    (Array.isArray(data?.errorCodes) && data.errorCodes) ||
    (Array.isArray(data?.errors) && data.errors) ||
    [];

  if (!res.ok || !data?.success) {
    throw new Error(
      `reCAPTCHA verification failed${codes.length ? ` (${codes.join(",")})` : ""}`
    );
  }
}

/* ──────────────────────────
   Handle email verification OOB code
   (No redirects here; caller decides)
   ────────────────────────── */
export async function handleVerifyEmail(
  actionCode: string
): Promise<{ success: boolean; message: string }> {
  try {
    await applyActionCode(auth, actionCode);

    const currentUser = auth.currentUser;

    if (currentUser) {
      try {
        await currentUser.reload();
        const idToken = await currentUser.getIdToken(true);

        // Ensure server sees updated emailVerified & issues/refreshes session cookie
        const response = await fetchWithTimeout("/api/auth/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken }),
          timeoutMs: 12_000,
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          console.warn(
            "Session refresh failed:",
            errorData?.message || response.status
          );
        }
      } catch (e: any) {
        const name = e?.name || e?.constructor?.name;
        if (name !== "AbortError" && !/aborted/i.test(String(e?.message))) {
          console.warn("handleVerifyEmail: session sync warn:", e);
        }
      }
    }

    return { success: true, message: "Email verified successfully!" };
  } catch (error: any) {
    const code = String(error?.code || "").toLowerCase();
    let message = "Invalid or expired verification link.";
    if (code === "auth/invalid-action-code") {
      message =
        "The verification link is invalid or has expired. Please request a new one.";
    }
    console.error("Email verification error:", error);
    return { success: false, message };
  }
}

/* ──────────────────────────
   Sign in with persistence
   ────────────────────────── */
export async function signInWithEmail(
  email: string,
  password: string
): Promise<UserCredential> {
  try {
    await setPersistence(auth, browserLocalPersistence);
  } catch {
    // environments that block persistence APIs shouldn't block sign-in
  }
  const e = email.trim().toLowerCase();
  return signInWithEmailAndPassword(auth, e, password);
}

/* ──────────────────────────
   Logout helper: clear cookie + Firebase client signOut
   (No navigation here; caller decides)
   ────────────────────────── */
export async function signOutAndClearSession() {
  try {
    await fetchWithTimeout("/api/auth/session", { method: "DELETE" });
  } catch (err) {
    console.error("[signOutAndClearSession] failed to clear session cookie", err);
  }

  try {
    await signOut(auth);
  } catch (err) {
    console.warn("[signOutAndClearSession] Firebase signOut failed", err);
  }
}

/* ──────────────────────────
   Public auth service
   ────────────────────────── */
export const authService = {
  handleVerifyEmail,
  signInWithEmail,
  signOutAndClearSession,

  signupWithEmailAndPassword: async (
    email: string,
    password: string,
    recaptchaToken: string
  ): Promise<UserCredential> => {
    await verifyRecaptcha(recaptchaToken);

    try {
      await setPersistence(auth, browserLocalPersistence);
    } catch {}
    auth.useDeviceLanguage?.();

    const e = email.trim().toLowerCase();
    const cred = await createUserWithEmailAndPassword(auth, e, password);

    // NOTE: AuthProvider should check this to skip duplicate work once post-redirect
    (globalThis as any).__skipAuthObserverOnce = true;

    try {
      await cred.user.getIdToken(true); // fresh token for immediate server calls
    } catch {
      /* non-fatal */
    }

    try {
      const key = VERIF_TS_KEY(cred.user.uid);
      if (canSendVerificationNow(key)) {
        await sendEmailVerification(cred.user /*, actionCodeSettings */);
        markVerificationSent(key);
      } else {
        console.warn("Verification email throttled (cooldown).");
      }
    } catch (e) {
      console.warn("sendEmailVerification failed:", e);
    }

    return cred;
  },

  resendVerificationEmail: async (): Promise<void> => {
    const user = auth.currentUser;
    if (!user) throw new Error("No authenticated user.");
    auth.useDeviceLanguage?.();

    const key = VERIF_TS_KEY(user.uid);
    if (!canSendVerificationNow(key)) {
      const ms = verificationCooldownMsLeft(key);
      const sec = Math.ceil(ms / 1000);
      throw new Error(`Please wait ${sec}s before requesting another email.`);
    }

    try {
      await sendEmailVerification(user /*, actionCodeSettings */);
      markVerificationSent(key);
    } catch (e: any) {
      const code = String(e?.code || "").toLowerCase();
      if (code === "auth/too-many-requests") {
        throw new Error("Too many requests. Please try again later.");
      }
      throw new Error("Could not send a verification email. Please try again.");
    }
  },

  getVerificationCooldownMs: () => verificationCooldownMsLeft(),
};
