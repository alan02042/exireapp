// src/app/auth/signup/page.tsx
"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { SignupForm } from "@/components/auth/SignupForm";
import { UserPlus, Building2 } from "lucide-react";
import { prefetchSafe } from "@/lib/prefetch-safe";

function SignupPageContent() {
  const router = useRouter();
  const search = useSearchParams();

  // Detect initial business mode from query (?type=business)
  const initialIsBusiness = useMemo(
    () => (search.get("type") || "").toLowerCase() === "business",
    [search]
  );

  // Local state mirrors the checkbox in the form
  const [isBusinessMode, setIsBusinessMode] = useState<boolean>(initialIsBusiness);

  // Prefetch common next steps to keep things fast (connection-aware, throttled)
  useEffect(() => {
    prefetchSafe(router, "/auth/verify-email", 1000);
    prefetchSafe(router, "/auth/login", 1400);
  }, [router]);

  const TitleIcon = isBusinessMode ? Building2 : UserPlus;
  const title = isBusinessMode ? "Create a Business Account" : "Create an Account";
  const description = isBusinessMode
    ? "Sign up your business to post events on Explore."
    : "Join the community and start your adventure.";

  return (
    <Card className="w-full max-w-sm rounded-[12px]">
      <CardHeader className="text-center">
        <TitleIcon className="mx-auto h-12 w-12 text-primary mb-2" />
        <CardTitle className="text-2xl font-headline">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>

      <CardContent>
        {/* The form controls isBusinessMode via the checkbox.
            - defaultIsBusiness sets initial state
            - onBusinessModeChange keeps this page's header in sync */}
        <SignupForm
          defaultIsBusiness={isBusinessMode}
          onBusinessModeChange={setIsBusinessMode}
        />

        <div className="mt-4 text-center text-sm">
          Already have an account?{" "}
          <Link href="/auth/login" prefetch={false} className="text-primary hover:underline">
            Sign In
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

export default function SignupPage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <Suspense fallback={<div>Loading…</div>}>
        <SignupPageContent />
      </Suspense>
    </div>
  );
}
