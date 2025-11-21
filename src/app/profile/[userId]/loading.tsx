// src/app/profile/[userId]/loading.tsx
/* eslint-disable tailwindcss/classnames-order */
export default function LoadingProfile() {
  return (
    <div className="container mx-auto max-w-7xl px-4 py-8 space-y-6">
      <div className="h-32 w-full rounded-xl bg-muted animate-pulse" />
      <div className="h-16 w-full rounded-xl bg-muted animate-pulse" />
      <div className="h-64 w-full rounded-xl bg-muted animate-pulse" />
    </div>
  );
}
