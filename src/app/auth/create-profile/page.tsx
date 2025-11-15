// src/app/auth/create-profile/page.tsx
import NextDynamic from "next/dynamic";
import { Card, CardContent } from "@/components/ui/card";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Client-only form (avoids hydration mismatches)
const CompleteProfileForm = NextDynamic(
  () => import("@/components/auth/CompleteProfileForm").then((m) => m.CompleteProfileForm),
  { ssr: false }
);

/* ----------------------------- helpers ----------------------------- */

/** Same-origin absolute paths only; avoid /auth/* to prevent loops */
function sanitizeNext(raw: unknown): string {
  const s = typeof raw === "string" ? raw : "/feed";
  if (!s.startsWith("/")) return "/feed";
  if (s.startsWith("/auth/")) return "/feed";
  return s;
}

/** Unwrap nested /auth/create-profile?next=... or ?redirectUrl=... into a terminal path. */
function unwrapCreateProfileNext(raw: unknown): string {
  let next = sanitizeNext(raw);

  // Protect against accidental nesting (e.g., next=/auth/create-profile?next=/feed)
  for (let i = 0; i < 5; i++) {
    if (!next.startsWith("/auth/create-profile")) break;
    try {
      const u = new URL(next, "http://local"); // base is ignored for path parsing
      const inner = u.searchParams.get("next") || u.searchParams.get("redirectUrl");
      if (!inner) {
        next = "/feed";
        break;
      }
      next = sanitizeNext(inner);
    } catch {
      next = "/feed";
      break;
    }
  }

  return next;
}

/* ----------------------------- page ----------------------------- */

export default function CreateProfilePage({
  searchParams,
}: {
  searchParams?: Record<string, string | string[] | undefined>;
}) {
  // Prefer ?next=, accept ?redirectUrl=, default to /feed
  const rawNextParam =
    (typeof searchParams?.next === "string" ? searchParams?.next : undefined) ??
    (typeof searchParams?.redirectUrl === "string" ? searchParams?.redirectUrl : undefined) ??
    "/feed";

  const next = unwrapCreateProfileNext(rawNextParam);

  // No redirects here — this page stays dumb.
  // The CompleteProfileForm should handle submission, saving, and then a single navigation
  // (e.g., replace to /auth/login?next=... or straight to `next` if that’s your flow).
  return (
    <div className="flex min-h-screen items-center justify-center bg-background/50 p-4">
      <Card className="w-full max-w-3xl rounded-2xl shadow-sm">
        <CardContent className="p-6 md:p-8">
          <CompleteProfileForm next={next} />
        </CardContent>
      </Card>
    </div>
  );
}
