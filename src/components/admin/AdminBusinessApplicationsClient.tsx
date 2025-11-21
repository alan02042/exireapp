// src/components/admin/AdminBusinessApplicationsClient.tsx
/* eslint-disable tailwindcss/classnames-order */
'use client';

import * as React from 'react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Loader2, CheckCircle2, Hourglass, RefreshCw } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

type Row = {
  id: string;
  userId: string;
  businessName: string;
  contactEmail: string | null;
  status: string;
  score?: number | null;
  riskLevel?: 'low' | 'medium' | 'high' | null;
  updatedAt?: string | null;
  createdAt?: string | null;
};

export default function AdminBusinessApplicationsClient({
  initialRows,
}: {
  initialRows: Row[];
}) {
  const [rows, setRows] = useState<Row[]>(initialRows);
  const [busyId, setBusyId] = useState<string | null>(null);
  const { toast } = useToast();

  async function withAuthHeaders(base: HeadersInit = {}) {
    try {
      const { getAuth } = await import('firebase/auth');
      const token = await getAuth().currentUser?.getIdToken();
      return token ? { ...base, Authorization: `Bearer ${token}` } : base;
    } catch {
      return base;
    }
  }

  const markUnderReview = async (appId: string) => {
    setBusyId(appId);
    try {
      const headers = await withAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(
        `/api/business-applications/${appId}/mark-under-review`,
        {
          method: 'POST',
          headers,
        },
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body?.success !== true) throw new Error(body?.message || 'Failed');

      setRows((prev) =>
        prev.map((r) => (r.id === appId ? { ...r, status: 'under_review' } : r)),
      );
      toast({
        title: 'Marked Under Review',
        description: `Application ${appId} escalated.`,
      });
    } catch (e: any) {
      toast({
        title: 'Action failed',
        description: e?.message || 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setBusyId(null);
    }
  };

  const approve = async (appId: string) => {
    setBusyId(appId);
    try {
      const headers = await withAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/business-applications/${appId}/approve`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ via: 'manual' }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body?.success !== true) throw new Error(body?.message || 'Failed');

      setRows((prev) =>
        prev.map((r) => (r.id === appId ? { ...r, status: 'approved' } : r)),
      );
      toast({
        title: 'Approved',
        description: `Application ${appId} approved.`,
      });
    } catch (e: any) {
      toast({
        title: 'Approval failed',
        description: e?.message || 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="container mx-auto max-w-5xl px-4 py-8">
      <Card className="rounded-xl shadow-sm">
        <CardHeader>
          <CardTitle className="font-headline text-2xl">
            Business Applications
          </CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-muted-foreground">No applications found.</p>
          ) : (
            <div className="overflow-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left">
                    <th className="py-2 pr-3">Business</th>
                    <th className="py-2 pr-3">Email</th>
                    <th className="py-2 pr-3">Score</th>
                    <th className="py-2 pr-3">Risk</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Updated</th>
                    <th className="py-2 pr-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-b">
                      <td className="py-2 pr-3">{r.businessName}</td>
                      <td className="py-2 pr-3">{r.contactEmail || '—'}</td>
                      <td className="py-2 pr-3">{r.score ?? '—'}</td>
                      <td className="py-2 pr-3 capitalize">
                        {r.riskLevel ?? '—'}
                      </td>
                      <td className="py-2 pr-3">
                        <Badge
                          variant={
                            r.status === 'approved' || r.status === 'auto_approved'
                              ? 'default'
                              : r.status === 'pending'
                                ? 'secondary'
                                : r.status === 'rejected'
                                  ? 'destructive'
                                  : 'outline'
                          }
                        >
                          {r.status}
                        </Badge>
                      </td>
                      <td className="py-2 pr-3">
                        {r.updatedAt
                          ? new Date(r.updatedAt).toLocaleString()
                          : '—'}
                      </td>
                      <td className="py-2 pr-0">
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => markUnderReview(r.id)}
                            disabled={busyId === r.id}
                            className="rounded-[10px]"
                          >
                            {busyId === r.id ? (
                              <Loader2 className="size-4 mr-2 animate-spin" />
                            ) : (
                              <Hourglass className="size-4 mr-2" />
                            )}
                            Under Review
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => approve(r.id)}
                            disabled={busyId === r.id}
                            className="rounded-[10px]"
                          >
                            {busyId === r.id ? (
                              <Loader2 className="size-4 mr-2 animate-spin" />
                            ) : (
                              <CheckCircle2 className="size-4 mr-2" />
                            )}
                            Approve
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="mt-4 flex justify-center">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => location.reload()}
                  className="rounded-[10px]"
                >
                  <RefreshCw className="size-4 mr-2" />
                  Refresh
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
