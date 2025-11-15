// src/features/business-applications/ResultDialogs.tsx
"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  CheckCircle2,
  Info,
  XCircle,
  ExternalLink,
  Mail,
} from "lucide-react";

export type ResultStatus =
  | "passed"
  | "approved"
  | "under_review"
  | "submitted"
  | "rejected"
  | "failed";

export type ResultDialogsProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;

  /** Outcome from the submit/verify flow */
  status: ResultStatus;

  /** Optional reason/details on rejection or review state */
  reason?: string | null;

  /** If a cooldown is in effect, show disabled context (optional) */
  cooldownUntil?: Date | string | null;

  /** “Create event” handler for success */
  onCreateEvent?: () => void;

  /** “Email now” handler for rejection; defaults to mailto: */
  onEmailSupport?: () => void;

  /** “Cancel application” handler for rejection */
  onCancelApplication?: () => void;

  /** Text overrides */
  strings?: Partial<{
    successTitle: string;
    successDesc: string;
    reviewTitle: string;
    reviewDesc: string;
    rejectTitle: string;
    rejectDescFallback: string;
    emailNow: string;
    cancel: string;
    ok: string;
    createEvent: string;
  }>;
};

function coerceDate(d?: Date | string | null) {
  if (!d) return null;
  try {
    return typeof d === "string" ? new Date(d) : d;
  } catch {
    return null;
  }
}

export default function ResultDialogs({
  open,
  onOpenChange,
  status,
  reason,
  cooldownUntil,
  onCreateEvent,
  onEmailSupport,
  onCancelApplication,
  strings,
}: ResultDialogsProps) {
  const s = {
    successTitle: "Congratulations! You’ve been verified",
    successDesc: "You can now create events on Explore.",
    reviewTitle: "Verification in progress",
    reviewDesc:
      "We’re verifying your account. Check back in Explore within 24–48 hours.",
    rejectTitle: "We couldn’t verify your business",
    rejectDescFallback:
      "If you believe this was an error, email us or try submitting another application after 48 hours.",
    emailNow: "Email now",
    cancel: "Cancel application",
    ok: "OK",
    createEvent: "Create event",
    ...strings,
  };

  const isSuccess = status === "passed" || status === "approved";
  const isReview = status === "under_review" || status === "submitted";
  const isRejected = status === "rejected" || status === "failed";

  const cd = coerceDate(cooldownUntil);
  const showCooldown =
    isRejected && cd && !Number.isNaN(cd.getTime()) && cd.getTime() > Date.now();

  const handleEmail =
    onEmailSupport ||
    (() => {
      window.location.href = "mailto:support@joinexire.com";
    });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md rounded-[16px]">
        {isSuccess && (
          <>
            <DialogHeader>
              <CheckCircle2 className="h-10 w-10 text-green-600 mx-auto mb-2" />
              <DialogTitle className="text-center">{s.successTitle}</DialogTitle>
              <DialogDescription className="text-center">
                {s.successDesc}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="sm:justify-center">
              <Button
                className="rounded-[12px]"
                onClick={onCreateEvent ?? (() => (window.location.href = "/events/new"))}
              >
                <ExternalLink className="h-4 w-4 mr-2" />
                {s.createEvent}
              </Button>
            </DialogFooter>
          </>
        )}

        {isReview && (
          <>
            <DialogHeader>
              <Info className="h-10 w-10 text-primary mx-auto mb-2" />
              <DialogTitle className="text-center">{s.reviewTitle}</DialogTitle>
              <DialogDescription className="text-center">
                {reason || s.reviewDesc}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="sm:justify-center">
              <Button
                variant="secondary"
                className="rounded-[12px]"
                onClick={() => onOpenChange(false)}
              >
                {s.ok}
              </Button>
            </DialogFooter>
          </>
        )}

        {isRejected && (
          <>
            <DialogHeader>
              <XCircle className="h-10 w-10 text-destructive mx-auto mb-2" />
              <DialogTitle className="text-center">{s.rejectTitle}</DialogTitle>
              <DialogDescription className="text-center">
                {reason || s.rejectDescFallback}
                {showCooldown && (
                  <>
                    <br />
                    <span className="text-xs">
                      Cooldown in effect until{" "}
                      {cd?.toLocaleString?.() ?? String(cooldownUntil)}
                    </span>
                  </>
                )}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="sm:justify-between gap-2">
              <Button
                variant="ghost"
                className="rounded-[12px]"
                onClick={handleEmail}
              >
                <Mail className="h-4 w-4 mr-2" />
                {s.emailNow}
              </Button>
              <Button
                variant="outline"
                className="rounded-[12px]"
                onClick={onCancelApplication ?? (() => onOpenChange(false))}
                disabled={!!showCooldown} // optional: prevent cancel during cooldown if you prefer
              >
                {s.cancel}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
