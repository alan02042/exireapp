// src/lib/auth-errors.ts
export type MappedAuthError = {
  message: string;
  recoverable: boolean;   // can the user retry immediately?
  hint?: string;          // short next-step guidance
};

// Helper: extract a Firebase auth error code safely.
// Prefers err.code, but will scan err.message (or nested cause) for "auth/…".
function getCode(err: unknown): string {
  if (!err) return '';
  if (typeof err === 'string') return err.toLowerCase();

  const anyErr = err as any;

  // Direct code field (most Firebase errors)
  const rawCode = anyErr?.code || anyErr?.error?.code;
  if (typeof rawCode === 'string' && rawCode) return rawCode.toLowerCase();

  // Some fetch/abort shapes
  const name = String(anyErr?.name || '').toLowerCase();
  if (name === 'aborterror') return 'auth/timeout';

  // Try message and nested cause.message
  const msgs: string[] = [];
  if (typeof anyErr?.message === 'string') msgs.push(anyErr.message);
  if (typeof anyErr?.cause?.message === 'string') msgs.push(anyErr.cause.message);

  for (const rawMsg of msgs) {
    const msg = rawMsg.toLowerCase();
    const m = msg.match(/auth\/[a-z0-9-]+/);
    if (m?.[0]) return m[0];
  }

  try {
    return String(anyErr).toLowerCase();
  } catch {
    return '';
  }
}

export function mapAuthError(err: unknown): MappedAuthError {
  const code = getCode(err);

  // Groups / aliases
  const badCred = ['auth/invalid-credential', 'auth/wrong-password', 'auth/invalid-login-credentials'];
  const popupClosed = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request'];
  const blocked = ['auth/popup-blocked', 'auth/popup-blocked-by-browser'];
  const needsRecent = ['auth/requires-recent-login', 'auth/user-token-expired'];
  const emailConflict = ['auth/email-already-in-use', 'auth/credential-already-in-use'];
  const providerConflict = ['auth/account-exists-with-different-credential'];
  const invalidEmail = ['auth/invalid-email'];
  const userDisabled = ['auth/user-disabled'];
  const userNotFound = ['auth/user-not-found'];
  const envNotSupported = ['auth/operation-not-supported-in-this-environment'];
  const unauthorizedDomain = ['auth/unauthorized-domain'];
  const rejectedCredential = ['auth/rejected-credential']; // often third-party cookies blocked

  // Network-ish & throttling
  const networkish = ['auth/network-request-failed', 'auth/timeout'];
  const tooMany = ['auth/too-many-requests', 'auth/quota-exceeded'];

  // Missing fields
  const missingEmail = ['auth/missing-email'];
  const missingPassword = ['auth/missing-password'];

  // Generic/unknown bucket
  const genericUnknown = ['auth/unknown', 'auth/internal-error'];

  // Exact matches / groups
  if (badCred.includes(code)) {
    return { message: 'Incorrect email or password.', recoverable: true };
  }
  if (userNotFound.includes(code)) {
    return { message: 'No account found with that email.', recoverable: true, hint: 'Check for typos or sign up.' };
  }
  if (userDisabled.includes(code)) {
    return { message: 'This account has been disabled.', recoverable: false, hint: 'Contact support if this seems wrong.' };
  }
  if (missingEmail.includes(code)) {
    return { message: 'Email is required.', recoverable: true, hint: 'Enter your email address.' };
  }
  if (missingPassword.includes(code)) {
    return { message: 'Password is required.', recoverable: true, hint: 'Enter your password.' };
  }
  if (networkish.includes(code)) {
    return { message: 'Network issue. Please try again.', recoverable: true, hint: 'Check your connection and retry.' };
  }
  if (tooMany.includes(code)) {
    return { message: 'Too many attempts. Please try again later.', recoverable: false, hint: 'Wait a minute before retrying.' };
  }
  if (popupClosed.includes(code)) {
    return { message: 'Sign-in was canceled.', recoverable: true, hint: 'Try again and complete the popup flow.' };
  }
  if (blocked.includes(code)) {
    return { message: 'Your browser blocked the sign-in popup.', recoverable: true, hint: 'Allow popups for this site and retry.' };
  }
  if (rejectedCredential.includes(code)) {
    return { message: 'Your browser blocked third-party sign-in.', recoverable: true, hint: 'Enable third-party cookies or use a different browser.' };
  }
  if (needsRecent.includes(code)) {
    return { message: 'Please reauthenticate to continue.', recoverable: true, hint: 'Sign out and sign in again, then retry.' };
  }
  if (emailConflict.includes(code)) {
    return { message: 'Email already in use.', recoverable: true, hint: 'Try signing in instead, or use a different email.' };
  }
  if (providerConflict.includes(code)) {
    return { message: 'This email is linked to a different sign-in method.', recoverable: true, hint: 'Use the original provider (e.g., Google) for this email.' };
  }
  if (invalidEmail.includes(code)) {
    return { message: 'Invalid email address.', recoverable: true, hint: 'Double-check the email format.' };
  }
  if (envNotSupported.includes(code)) {
    return { message: 'This sign-in method is not supported in this environment.', recoverable: false, hint: 'Try a different browser/device or sign-in method.' };
  }
  if (unauthorizedDomain.includes(code)) {
    return { message: 'This domain is not authorized for sign-in.', recoverable: false, hint: 'Ask support to add this domain in Firebase Auth settings.' };
  }
  if (code === 'auth/operation-not-allowed') {
    return { message: 'This sign-in method is not enabled.', recoverable: false, hint: 'Ask support to enable this provider.' };
  }
  if (code === 'auth/weak-password') {
    return { message: 'Password is too weak.', recoverable: true, hint: 'Use at least 8–12 characters and mix types.' };
  }
  // Useful when reusing mapper for OOB flows (verify/reset)
  if (code === 'auth/invalid-action-code') {
    return { message: 'This link is invalid or expired.', recoverable: true, hint: 'Request a new email and try again.' };
  }
  // Generic/unknown fallback (now explicitly handled)
  if (genericUnknown.includes(code) || code === '') {
    return { message: 'Something went wrong signing you in. Please try again.', recoverable: true };
  }

  // Fallthrough (dev: log unmapped codes to help expand coverage)
  if (process.env.NODE_ENV !== 'production' && code) {
    // eslint-disable-next-line no-console
    console.warn('[mapAuthError] Unmapped error code:', code, err);
  }
  return { message: 'Something went wrong. Please try again.', recoverable: true };
}
