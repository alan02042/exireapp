// src/services/email.ts
import type { Resend as ResendType } from 'resend';

// ─────────────────────────────────────────────────────────────
// Config
// ─────────────────────────────────────────────────────────────
const RESEND_API_KEY = process.env.RESEND_API_KEY;
const EMAIL_FROM = process.env.EMAIL_FROM || 'noreply@example.com';
const EMAIL_FROM_PRETTY = process.env.EMAIL_FROM_PRETTY || `Exire <${EMAIL_FROM}>`;
const APP_BASE_URL = process.env.APP_BASE_URL || 'https://example.com';

export const EMAIL_ENABLED = !!RESEND_API_KEY;

// Lazy-load Resend to avoid importing in edge runtimes accidentally
let resend: InstanceType<typeof import('resend').Resend> | null = null;
function getResend(): InstanceType<typeof import('resend').Resend> | null {
  if (!EMAIL_ENABLED) return null;
  if (!resend) {
    const { Resend } = require('resend') as typeof import('resend');
    resend = new Resend(RESEND_API_KEY!);
  }
  return resend;
}

// ─────────────────────────────────────────────────────────────
// Send utility (best-effort)
// ─────────────────────────────────────────────────────────────
type EmailArgs = {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: string | string[];
};

export async function sendEmail({ to, subject, html, text, replyTo }: EmailArgs): Promise<void> {
  // No-op in local/dev if not configured
  if (!EMAIL_ENABLED) {
    if (process.env.NODE_ENV !== 'production') {
      // eslint-disable-next-line no-console
      console.info('[email:no-op]', { to, subject });
    }
    return;
  }

  const client = getResend();
  if (!client) return;

  try {
    const toList = Array.isArray(to) ? to : [to];
    await client.emails.send({
      from: EMAIL_FROM_PRETTY, // pretty From header, e.g. "Exire <noreply@joinexire.com>"
      to: toList,
      subject,
      html,
      text: text ?? htmlToText(html),
      ...(replyTo ? { reply_to: replyTo } : {}),
    });
  } catch (err) {
    if (process.env.NODE_ENV !== 'production') {
      // eslint-disable-next-line no-console
      console.warn('[email:failed]', (err as Error)?.message);
    }
  }
}

// ─────────────────────────────────────────────────────────────
// Templates
// ─────────────────────────────────────────────────────────────
const baseStyles = `
  font-family: system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif;
  color: #0f172a; /* slate-900 */
`;
const muted = 'color:#475569;'; // slate-600
const btn = `
  display:inline-block;
  background:#111827; /* gray-900 */
  color:#fff;
  text-decoration:none;
  padding:10px 14px;
  border-radius:10px;
  font-weight:600;
`;

// 1) Application received (pending)
export function tplAppReceived({ name, biz }: { name: string; biz: string }) {
  return /* html */ `
  <div style="${baseStyles};max-width:560px;margin:0 auto;padding:24px">
    <h2 style="margin:0 0 12px 0;">Thanks, ${escapeHtml(name)}!</h2>
    <p style="${muted}">We received your business application for <strong>${escapeHtml(biz)}</strong>.</p>
    <p style="${muted}">We’ll notify you in the app and by email when a reviewer makes a decision.</p>
    <p style="${muted}">You can check your status anytime:</p>
    <p><a href="${APP_BASE_URL}/business/applications" style="${btn}">View application</a></p>
  </div>`;
}

// 2) Approved
export function tplApproved({ name }: { name: string }) {
  return /* html */ `
  <div style="${baseStyles};max-width:560px;margin:0 auto;padding:24px">
    <h2 style="margin:0 0 12px 0;">You're approved 🎉</h2>
    <p style="${muted}">Hi ${escapeHtml(name)}, your application has been approved. You can now post events on Explore.</p>
    <p><a href="${APP_BASE_URL}/explore/create" style="${btn}">Create your first event</a></p>
  </div>`;
}

// 3) Rejected
export function tplRejected({ name, notes }: { name: string; notes?: string }) {
  return /* html */ `
  <div style="${baseStyles};max-width:560px;margin:0 auto;padding:24px">
    <h2 style="margin:0 0 12px 0;">Application decision</h2>
    <p style="${muted}">Hi ${escapeHtml(name)}, we couldn’t approve your application at this time.</p>
    ${notes ? `<p style="${muted}"><strong>Notes:</strong> ${escapeHtml(notes)}</p>` : ''}
    <p style="${muted}">If you believe this was in error, reply to this email and our team will take a look.</p>
  </div>`;
}

// 4) Needs more info
export function tplNeedsInfo({ name, fields, notes }: { name: string; fields: string[]; notes?: string }) {
  const items = (fields ?? []).map(f => `<li>${escapeHtml(f)}</li>`).join('');
  return /* html */ `
  <div style="${baseStyles};max-width:560px;margin:0 auto;padding:24px">
    <h2 style="margin:0 0 12px 0;">We need a bit more info</h2>
    <p style="${muted}">Hi ${escapeHtml(name)}, please provide the following:</p>
    ${items ? `<ul style="${muted}">${items}</ul>` : ''}
    ${notes ? `<p style="${muted}"><strong>Message:</strong> ${escapeHtml(notes)}</p>` : ''}
    <p><a href="${APP_BASE_URL}/business/applications" style="${btn}">Update application</a></p>
  </div>`;
}

// ─────────────────────────────────────────────────────────────
/* Helpers */
// ─────────────────────────────────────────────────────────────
function escapeHtml(s: string) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function htmlToText(html: string) {
    return html
      .replace(/<style[\s\S]*?<\/style>/gi, '') // remove <style> blocks
      .replace(/<[^>]+>/g, ' ')                 // strip all tags
      .replace(/\s+/g, ' ')                     // collapse whitespace
      .trim();
  }

export { APP_BASE_URL };
