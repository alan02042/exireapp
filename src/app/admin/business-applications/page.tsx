// src/app/admin/business-applications/page.tsx
import { unstable_noStore as noStore } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getFirebaseAdmin } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import AdminBusinessApplicationsClient from '@/components/admin/AdminBusinessApplicationsClient';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type AppRow = {
  id: string; // == uid
  userId: string;
  businessName: string;
  contactEmail: string | null;
  status: 'pending' | 'auto_approved' | 'approved' | 'rejected' | 'needs_info' | string;
  score?: number | null;
  riskLevel?: 'low' | 'medium' | 'high' | null;
  updatedAt?: string | null;
  createdAt?: string | null;
};

export default async function AdminBusinessApplicationsPage() {
  noStore();
  const session = cookies().get('session')?.value;
  if (!session) redirect('/auth/login');

  // ✅ Lazy-init admin inside the request handler
  const { adminAuth, adminDb } = getFirebaseAdmin();

  const decoded = await adminAuth.verifySessionCookie(session, true).catch(() => null);
  if (!decoded) redirect('/auth/login');

  const isAdmin =
    (decoded as any)?.admin === true ||
    (Array.isArray((decoded as any)?.roles) && (decoded as any).roles.includes('admin'));
  if (!isAdmin) redirect('/');

  // Pull latest ~50 apps (camelCase collection you’ve been using)
  const snap = await adminDb
    .collection('businessApplications')
    .orderBy('updatedAt', 'desc')
    .limit(50)
    .get();

  const rows: AppRow[] = snap.docs.map((d) => {
    const data = d.data() || {};
    const asIso = (t: any) => (t instanceof Timestamp ? t.toDate().toISOString() : t ?? null);
    return {
      id: d.id,
      userId: String(data.userId ?? d.id),
      businessName: String(data.legalName ?? data.businessName ?? 'Business'),
      contactEmail: data.contactEmail ?? data.email ?? null,
      status: data.applicationDecision?.status ?? data.status ?? 'pending',
      score: typeof data.score === 'number' ? data.score : null,
      riskLevel: (data.riskLevel ?? null) as any,
      createdAt: asIso(data.createdAt),
      updatedAt: asIso(data.updatedAt),
    };
  });

  return <AdminBusinessApplicationsClient initialRows={rows} />;
}
