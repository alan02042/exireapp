// src/app/profile/[userId]/loading.tsx
export default function LoadingProfile() {
    return (
      <div className="container max-w-7xl mx-auto px-4 py-8 space-y-6">
        <div className="h-32 w-full rounded-xl bg-muted animate-pulse" />
        <div className="h-16 w-full rounded-xl bg-muted animate-pulse" />
        <div className="h-64 w-full rounded-xl bg-muted animate-pulse" />
      </div>
    );
  }
  