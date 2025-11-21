// src/app/ventures/[groupId]/loading.tsx
/* eslint-disable tailwindcss/classnames-order */
export default function Loading() {
  return (
    <div className="mx-auto max-w-3xl p-4">
      <div className="h-7 w-44 rounded bg-muted animate-pulse" />
      <div className="mt-4 w-full h-64 rounded-2xl bg-muted animate-pulse" />
    </div>
  );
}
