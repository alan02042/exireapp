// src/app/profile/[userId]/error.tsx
'use client';

export default function ErrorProfile({ error }: { error: Error & { digest?: string } }) {
  return (
    <div className="container mx-auto max-w-7xl px-4 py-12 text-center">
      <h1 className="mb-2 text-xl font-semibold">We couldn’t load this profile</h1>
      <p className="text-sm text-muted-foreground">
        {error.message || 'Please try again.'}
      </p>
    </div>
  );
}
