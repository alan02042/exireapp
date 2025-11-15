// src/app/profile/[userId]/error.tsx
'use client';

export default function ErrorProfile({ error }: { error: Error & { digest?: string } }) {
  return (
    <div className="container max-w-7xl mx-auto px-4 py-12 text-center">
      <h1 className="text-xl font-semibold mb-2">We couldn’t load this profile</h1>
      <p className="text-sm text-muted-foreground">{error.message || 'Please try again.'}</p>
    </div>
  );
}
