// src/app/messages/layout.tsx
import React from 'react';
import AppLayout from '@/components/layout/AppLayout'; // ✅ Default import

export default function MessagesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AppLayout>{children}</AppLayout>;
}
