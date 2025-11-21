import * as functions from 'firebase-functions/v1';
import * as admin from 'firebase-admin';

// v1 modules
import { deleteExpiredVentures } from './scheduled-functions';
import { createUserProfile } from './authTriggers';

// v2 Firestore triggers (auto-scoring + claims plumbing)
//export { scoreBusinessApplication } from './scoreBusinessApplication';
//export { onBusinessApplicationApproved } from './onBusinessApplicationApproved';

// Initialize Firebase Admin SDK only once
if (admin.apps.length === 0) {
  admin.initializeApp();
}

/** ✅ Scheduled function to clean up expired ventures (v1) */
export const deleteExpiredVenturesFn = deleteExpiredVentures;

/** ✅ Auth trigger to seed user profile on auth create (v1) */
export const createUserProfileFn = createUserProfile;

/* ─────────────────────────────────────────
 * NEW: authSession HTTP function
 * Mirrors /api/auth/session (POST/GET/HEAD/DELETE)
 * ───────────────────────────────────────── */

function cacheOffHeaders() {
  return {
    'Cache-Control': 'no-store',
    Pragma: 'no-cache',
    Expires: '0',
    Vary: 'Cookie',
  };
}

function getBearerFromRequest(req: any): string | null {
  const h =
    (req.headers['authorization'] as string | undefined) ||
    (req.headers['Authorization'] as string | undefined);
  if (!h) return null;
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() ?? null;
}

function getCookieName(): string {
  const explicit = (process.env.SESSION_COOKIE_NAME || '').trim();
  if (explicit) return explicit;
  // default like your Next.js route
  return '__Host-session';
}

function readSessionCookieFromRequest(
  req: any
): { name: string; value: string } | null {
  const header: string | undefined = req.headers.cookie;
  if (!header) return null;

  const candidates = [getCookieName(), '__Host-session', 'session', '__session'];
  const pairs = header.split(';').map((p) => p.trim());

  for (const pair of pairs) {
    const [name, ...rest] = pair.split('=');
    const value = rest.join('=');
    if (candidates.includes(name) && value) {
      return { name, value };
    }
  }
  return null;
}

function getExpiresInMs(): number {
  const raw = process.env.SESSION_TTL_DAYS || '5';
  const num = parseInt(raw, 10) || 5;
  const clamped = Math.min(Math.max(num, 1), 14);
  return clamped * 24 * 60 * 60 * 1000;
}

/**
 * authSession
 *
 * Handles:
 *  - POST   /api/auth/session   -> create session cookie
 *  - GET    /api/auth/session   -> verify session cookie
 *  - HEAD   /api/auth/session   -> cheap probe (204/401)
 *  - DELETE /api/auth/session   -> clear session cookies
 */
export const authSession = functions
  .region('us-central1')
  .https.onRequest(async (req, res) => {
    const headers = cacheOffHeaders();
    res.set(headers);

    const adminAuth = admin.auth();

    try {
      /* ---------- POST: create session cookie ---------- */
      if (req.method === 'POST') {
        let idToken = getBearerFromRequest(req);

        if (!idToken) {
          // Try to read from JSON body { idToken }
          if (
            req.is('application/json') &&
            req.body &&
            typeof req.body.idToken === 'string'
          ) {
            idToken = req.body.idToken.trim();
          }
        }

        if (!idToken) {
          res.status(400).json({
            success: false,
            code: 'MISSING_ID_TOKEN',
            message: 'ID token is required.',
          });
          return;
        }

        let decoded: admin.auth.DecodedIdToken;
        try {
          decoded = await adminAuth.verifyIdToken(idToken);
        } catch (err) {
          console.error('[authSession] verifyIdToken failed', err);
          res.status(401).json({
            success: false,
            code: 'INVALID_ID_TOKEN',
            message: 'INVALID_ID_TOKEN',
          });
          return;
        }

        const any: any = decoded;
        const emailVerified = Boolean(
          any.email_verified ?? (decoded as any).email_verified
        );
        if (!emailVerified) {
          console.warn('[authSession] EMAIL_NOT_VERIFIED for uid', decoded.uid);
          res.status(401).json({
            success: false,
            code: 'EMAIL_NOT_VERIFIED',
            message: 'EMAIL_NOT_VERIFIED',
          });
          return;
        }

        const expiresInMs = getExpiresInMs();

        let sessionCookie: string;
        try {
          sessionCookie = await adminAuth.createSessionCookie(idToken, {
            expiresIn: expiresInMs,
          });
        } catch (err) {
          console.error('[authSession] createSessionCookie failed', err);
          res.status(401).json({
            success: false,
            code: 'CREATE_SESSION_FAILED',
            message: 'CREATE_SESSION_FAILED',
          });
          return;
        }

        const name = getCookieName();

        // Clear legacy cookie names
        const others = new Set<string>([
          '__Host-session',
          'session',
          '__session',
          name,
        ]);
        others.delete(name);
        for (const n of others) {
          res.cookie(n, '', {
            maxAge: 0,
            httpOnly: true,
            secure: true,
            sameSite: 'lax',
            path: '/',
          });
        }

        // Set new session cookie
        res.cookie(name, sessionCookie, {
          maxAge: Math.floor(expiresInMs / 1000),
          httpOnly: true,
          secure: true,
          sameSite: 'lax',
          path: '/',
        });

        res.status(200).json({
          success: true,
          uid: decoded.uid,
          message: 'Session cookie set.',
        });
        return;
      }

      /* ---------- GET: verify existing session cookie ---------- */
      if (req.method === 'GET') {
        const found = readSessionCookieFromRequest(req);
        if (!found?.value) {
          res.status(401).json({ authenticated: false });
          return;
        }

        try {
          const decoded = await adminAuth.verifySessionCookie(found.value, true);
          const any: any = decoded;
          const uid: string = decoded.uid;
          const email: string | undefined = (decoded as any).email ?? undefined;
          const emailVerified = Boolean(
            any.email_verified ?? (decoded as any).email_verified
          );
          const provider: string | null =
            any.firebase?.sign_in_provider ?? null;

          res.status(200).json({
            authenticated: true,
            uid,
            email,
            emailVerified,
            user: {
              uid,
              userId: uid,
              email: email ?? null,
              emailVerified,
              signInProvider: provider,
              profileComplete: false, // keep same shape as your Next.js route
            },
          });
          return;
        } catch (err) {
          console.error('[authSession] verifySessionCookie failed', err);
          res.status(401).json({ authenticated: false });
          return;
        }
      }

      /* ---------- HEAD: cheap probe ---------- */
      if (req.method === 'HEAD') {
        const found = readSessionCookieFromRequest(req);
        if (!found?.value) {
          res.status(401).end();
          return;
        }

        try {
          await adminAuth.verifySessionCookie(found.value, true);
          res.status(204).end();
          return;
        } catch (err) {
          console.error('[authSession] HEAD verify failed', err);
          res.status(401).end();
          return;
        }
      }

      /* ---------- DELETE: clear session cookies ---------- */
      if (req.method === 'DELETE') {
        const names = new Set<string>([
          getCookieName(),
          '__Host-session',
          'session',
          '__session',
        ]);

        for (const n of names) {
          res.cookie(n, '', {
            maxAge: 0,
            httpOnly: true,
            secure: true,
            sameSite: 'lax',
            path: '/',
          });
        }

        res.status(200).json({ success: true, message: 'Session cleared.' });
        return;
      }

      // Any other method
      res.status(405).json({
        success: false,
        message: 'Method not allowed',
      });
    } catch (err) {
      console.error('[authSession] unexpected error:', err);
      res.status(401).json({
        success: false,
        code: 'CREATE_SESSION_FAILED',
        message: 'CREATE_SESSION_FAILED',
      });
    }
  });
