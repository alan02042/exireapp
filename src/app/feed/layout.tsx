//src/app/feed/layout.tsx
import { ProfileCompletionGuard } from '@/components/auth/ProfileCompletionGuard';

export default function ProtectedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ProfileCompletionGuard>
      {children}
    </ProfileCompletionGuard>
  );
}


