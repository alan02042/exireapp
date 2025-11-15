// src/components/explore/resolveBusinessCta.ts
"use client";

import type { Claims } from "@/lib/auth-claims";
import { canPostEvents, isAdmin } from "@/lib/auth-claims";

/** Keep this in sync with PostEventButton's exported type. */
export type ResolvedCta = {
  label: "Post an event" | "Under review" | "Action required" | "Create event";
  variant?: "default" | "secondary" | "destructive" | "outline";
  disabled?: boolean;
  href?: string;
  ariaLabel?: string;
  onClick?: () => Promise<void> | void;
};

// Firestore app status shape (keep fields optional to be robust to schema drift)
type BusinessApplication = {
  uid?: string;
  status?:
    | "submitted"
    | "under_review"
    | "approved"
    | "rejected"
    | "passed" // some docs may use "passed" for auto-approved
    | "failed"; // some docs may use "failed" for auto-rejected
  createdAt?: any;
  updatedAt?: any;
  decisionAt?: any;
  cooldownUntil?: any;
  reason?: string | null;
};

/** Minimal Router shape we need (keeps this module framework-agnostic). */
type RouterLike = { push: (href: string) => void; refresh?: () => void };

/** Millis until cooldown end; 0 if not cooling down or already expired. */
function msUntilCooldownEnds(app?: BusinessApplication | null): number {
  if (!app?.cooldownUntil) return 0;
  const until =
    typeof app.cooldownUntil?.toDate === "function"
      ? app.cooldownUntil.toDate().getTime()
      : new Date(app.cooldownUntil).getTime();
  const now = Date.now();
  return Math.max(0, until - now);
}

/**
 * Fetch the user's latest business application.
 * We try (uid == current) ordered by createdAt desc; fallback to updatedAt desc.
 */
async function getLatestBusinessApplication(uid: string): Promise<BusinessApplication | null> {
  const { getFirestore, collection, query, where, orderBy, limit, getDocs } = await import(
    "firebase/firestore"
  );
  const db = getFirestore();

  // Prefer createdAt desc
  const base = collection(db, "business_applications");
  const q1 = query(base, where("uid", "==", uid), orderBy("createdAt", "desc"), limit(1));
  const snap1 = await getDocs(q1);
  if (!snap1.empty) return (snap1.docs[0].data() as any) ?? null;

  // Fallback to updatedAt desc
  const q2 = query(base, where("uid", "==", uid), orderBy("updatedAt", "desc"), limit(1));
  const snap2 = await getDocs(q2);
  if (!snap2.empty) return (snap2.docs[0].data() as any) ?? null;

  return null;
}

/**
 * Core resolver used by the Explore CTA button.
 *
 * Rules (in priority order):
 *  1) Not signed in → "Post an event" → Login (with redirect)
 *  2) Admins → "Create event" (always allowed)
 *  3) If claims indicate posting allowed (verified/approved/capability) → "Create event"
 *  4) If user has an application:
 *      - under_review/submitted → "Under review" (disabled)
 *      - approved/passed → "Create event"
 *      - rejected/failed → "Action required" (routes to appeal/resubmit)
 *      - rejected with cooldown → "Action required" (disabled until cooldown ends)
 *  5) Business account but no application yet → "Post an event" (opens wizard)
 *  6) Personal (non-business) account → "Post an event" (invite to create business account)
 */
export async function resolveBusinessCta(args: {
  claims: Partial<Claims> | null;
  refreshClaims: () => Promise<void>;
  router: RouterLike;
}): Promise<ResolvedCta> {
  const { claims, router } = args;

  // 1) Not signed in
  if (!claims?.uid) {
    return {
      label: "Post an event",
      ariaLabel: "Sign in to post an event",
      onClick: () => router.push("/auth/login?redirect=/events/new"),
    };
  }

  // 2) Admins can always create
  if (isAdmin(claims)) {
    return {
      label: "Create event",
      href: "/events/new",
    };
  }

  // 3) If claims already grant posting (e.g., businessVerified or explicit capability)
  if (canPostEvents(claims)) {
    return {
      label: "Create event",
      href: "/events/new",
    };
  }

  // 4) Check the latest application (business accounts use /business_applications)
  const latest = await getLatestBusinessApplication(claims.uid);

  if (latest) {
    const status = String(latest.status || "").toLowerCase();

    // Cooldown handling for rejections
    const coolingMs = msUntilCooldownEnds(latest);

    if (status === "approved" || status === "passed") {
      // In case claims haven't refreshed yet, we still let them proceed.
      return {
        label: "Create event",
        href: "/events/new",
      };
    }

    if (status === "under_review" || status === "submitted") {
      return {
        label: "Under review",
        variant: "secondary",
        disabled: true,
        ariaLabel: "Your business verification is under review",
      };
    }

    if (status === "rejected" || status === "failed") {
      // Action required (cooldown-aware)
      if (coolingMs > 0) {
        return {
          label: "Action required",
          variant: "destructive",
          disabled: true,
          ariaLabel: "Your application was rejected and is in cooldown",
        };
      }
      return {
        label: "Action required",
        variant: "destructive",
        onClick: () => router.push("/business/apply?reason=appeal"),
        ariaLabel: "Your application was rejected. Tap to see next steps.",
      };
    }
  }

  // 5) If the account is a business but has no app yet, start the wizard
  //    (Most clients store isBusiness in profile; here we infer from claims where possible.)
  const isBusinessStyle =
    (claims as any)?.isBusiness === true ||
    (claims?.roles ?? []).includes("business") ||
    claims?.role === "business";

  if (isBusinessStyle) {
    return {
      label: "Post an event",
      onClick: () => router.push("/business/apply"),
      ariaLabel: "Start your business verification to post an event",
    };
  }

  // 6) Personal users: invite to create a business account
  return {
    label: "Post an event",
    onClick: () => router.push("/auth/signup"),
    ariaLabel: "Create a business account to post an event",
  };
}
