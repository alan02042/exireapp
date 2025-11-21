// src/features/business-applications/BusinessWizard.tsx
/* eslint-disable tailwindcss/classnames-order */
"use client";

import * as React from "react";
import { useState } from "react";
import { useForm, FormProvider, Controller } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth";
import {
  Loader2,
  CheckCircle2,
  Info,
  ShieldCheck,
  ArrowLeft,
  ArrowRight,
  Building2,
  ExternalLink,
  Mail,
  XCircle,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter as DialogFooterRoot,
} from "@/components/ui/dialog";

/* ──────────────────────────────────────────────────────────
 * Validation
 * ────────────────────────────────────────────────────────── */

const urlish = (v?: string) => {
  if (!v) return true;
  const s = v.trim();
  if (!s) return true;
  try {
    const u = new URL(s.startsWith("http") ? s : `https://${s}`);
    return !!u.host && !!u.protocol;
  } catch {
    return false;
  }
};

const httpsify = (v?: string | null) => {
  if (!v) return undefined;
  const s = v.trim();
  if (!s) return undefined;
  return s.startsWith("http://") || s.startsWith("https://") ? s : `https://${s}`;
};

const Schema = z
  .object({
    // Step 1 — Basics
    legalName: z.string().trim().min(2, "Legal/Brand name is required").max(120),
    businessType: z.enum(["sole_prop", "incorporated", "cooperative", "nonprofit"], {
      required_error: "Select a business type",
    }),
    address: z.string().trim().min(5, "Business address is required").max(200),
    website: z
      .string()
      .trim()
      .max(500)
      .optional()
      .refine(urlish, { message: "Enter a valid URL or leave blank" }),
    contactEmail: z.string().trim().email("Valid email required"),
    contactPhone: z.string().trim().min(7, "Valid phone required").max(40),

    // Step 2 — Socials (at least one required)
    googleBusiness: z.string().trim().optional().refine(urlish, { message: "Invalid URL" }),
    facebook: z.string().trim().optional().refine(urlish, { message: "Invalid URL" }),
    instagram: z.string().trim().optional().refine(urlish, { message: "Invalid URL" }),
    linkedin: z.string().trim().optional().refine(urlish, { message: "Invalid URL" }),
    tiktok: z.string().trim().optional().refine(urlish, { message: "Invalid URL" }),
    youtube: z.string().trim().optional().refine(urlish, { message: "Invalid URL" }),
    x: z.string().trim().optional().refine(urlish, { message: "Invalid URL" }),

    // Step 3 — Ads intent
    wantsAdvertising: z.boolean().default(false),
  })
  .superRefine((data, ctx) => {
    const socials = [
      data.googleBusiness,
      data.facebook,
      data.instagram,
      data.linkedin,
      data.tiktok,
      data.youtube,
      data.x,
    ].map((s) => (s || "").trim());
    const atLeastOne = socials.some((s) => !!s);
    if (!atLeastOne) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Add at least one social profile",
        path: ["instagram"], // any field; we show a general error in UI
      });
    }
  });

type WizardForm = z.infer<typeof Schema>;

/* ──────────────────────────────────────────────────────────
 * UI helpers
 * ────────────────────────────────────────────────────────── */

function StepHeader({
  title,
  description,
  icon,
}: {
  title: string;
  description?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className="mb-6">
      <h2 className="flex items-center font-headline font-semibold text-xl md:text-2xl">
        {icon ?? <Building2 className="mr-2 size-5 text-primary" />}
        {title}
      </h2>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
    </div>
  );
}

/* ──────────────────────────────────────────────────────────
 * Wizard
 * ────────────────────────────────────────────────────────── */

export function BusinessApplicationWizard({
  currentUser,
}: {
  currentUser: { id?: string; uid?: string; name?: string; email?: string; companyName?: string | null };
}) {
  const { user } = useAuth();
  const { toast } = useToast();

  const defaultLegal = currentUser?.companyName || currentUser?.name || "";

  const form = useForm<WizardForm>({
    resolver: zodResolver(Schema),
    defaultValues: {
      // Step 1
      legalName: defaultLegal,
      businessType: undefined as any,
      address: "",
      website: "",
      contactEmail: user?.email || currentUser?.email || "",
      contactPhone: "",

      // Step 2
      googleBusiness: "",
      facebook: "",
      instagram: "",
      linkedin: "",
      tiktok: "",
      youtube: "",
      x: "",

      // Step 3
      wantsAdvertising: false,
    },
    mode: "onChange",
  });

  // Steps: Basics → Socials → Advertising / Submit
  const [step, setStep] = useState<number>(1);
  const maxStep = 3;

  const next = async () => {
    const ok = await form.trigger(
      step === 1
        ? ["legalName", "businessType", "address", "website", "contactEmail", "contactPhone"]
        : step === 2
        ? ["googleBusiness", "facebook", "instagram", "linkedin", "tiktok", "youtube", "x"]
        : []
    );
    if (!ok) return;
    setStep((s) => Math.min(maxStep, s + 1));
  };

  const prev = () => setStep((s) => Math.max(1, s - 1));

  /* ────────────────────────────────────────────────────────
   * Result dialogs (passed / under_review / rejected)
   * ──────────────────────────────────────────────────────── */
  type ResultStatus = "passed" | "approved" | "under_review" | "submitted" | "rejected" | "failed";
  const [resultOpen, setResultOpen] = useState(false);
  const [result, setResult] = useState<{
    status: ResultStatus;
    reason?: string | null;
  } | null>(null);

  const closeDialog = () => setResultOpen(false);

  const [submitting, setSubmitting] = useState(false);
  const onSubmit = async (data: WizardForm) => {
    try {
      setSubmitting(true);

      const socials =
        [
          data.googleBusiness ? { type: "google", url: httpsify(data.googleBusiness)! } : null,
          data.facebook ? { type: "facebook", url: httpsify(data.facebook)! } : null,
          data.instagram ? { type: "instagram", url: httpsify(data.instagram)! } : null,
          data.linkedin ? { type: "linkedin", url: httpsify(data.linkedin)! } : null,
          data.tiktok ? { type: "tiktok", url: httpsify(data.tiktok)! } : null,
          data.youtube ? { type: "youtube", url: httpsify(data.youtube)! } : null,
          data.x ? { type: "x", url: httpsify(data.x)! } : null,
        ].filter(Boolean) as { type: string; url: string }[];

      const payload = {
        legalName: data.legalName,
        businessType: data.businessType, // 'sole_prop' | 'incorporated' | 'cooperative' | 'nonprofit'
        address: data.address,
        websiteUrl: httpsify(data.website) ?? null,
        contactEmail: data.contactEmail,
        contactPhone: data.contactPhone,
        socials,
        wantsAdvertising: !!data.wantsAdvertising,
      };

      // Attach ID token
      let headers: HeadersInit = { "Content-Type": "application/json" };
      try {
        const { getAuth } = await import("firebase/auth");
        const t = await getAuth().currentUser?.getIdToken();
        if (t) headers = { ...headers, Authorization: `Bearer ${t}` };
      } catch {
        /* ignore */
      }

      const res = await fetch("/api/business-applications/submit", {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        cache: "no-store",
        credentials: "same-origin",
      });

      const body = await res.json().catch(() => ({}));
      if (!res.ok || body?.success !== true) {
        throw new Error(body?.message || "Failed to submit application.");
      }

      // Expected response: { success: true, status: 'passed' | 'under_review' | 'rejected', reason?, cooldownUntil? }
      const status: ResultStatus = String(body.status || "under_review").toLowerCase() as any;

      // Toast + open dialog
      toast({
        title: "Application submitted",
        description:
          status === "passed"
            ? "You’ve been auto-verified—welcome!"
            : status === "rejected"
            ? "We couldn't auto-verify. You can appeal or try again later."
            : "We’re reviewing your application.",
      });

      setResult({ status, reason: body?.reason || null });
      setResultOpen(true);
      setStep(3); // stay on last step
    } catch (e: any) {
      toast({
        title: "Submission failed",
        description: e?.message || "Please try again in a moment.",
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const values = form.watch();

  return (
    <>
      <div className="container mx-auto max-w-3xl px-4 py-8">
        <Card className="rounded-xl shadow-lg">
          <CardHeader>
            <CardTitle className="font-headline text-2xl">Business Application</CardTitle>
            <CardDescription>
              Apply to post official events on Explore. Complete the steps below—verification runs
              automatically after submission.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-6">
            <FormProvider {...form}>
              {step === 1 && (
                <>
                  <StepHeader
                    title="Basics"
                    description="Tell us about your business and how we can contact you."
                    icon={<Building2 className="mr-2 size-5 text-primary" />}
                  />
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="md:col-span-2">
                      <Label htmlFor="legalName">Legal / Brand Name *</Label>
                      <Input id="legalName" {...form.register("legalName")} />
                      <p className="mt-1 text-xs text-destructive">
                        {form.formState.errors.legalName?.message as string}
                      </p>
                    </div>

                    <div>
                      <Label htmlFor="businessType">Business Type *</Label>
                      <select
                        id="businessType"
                        className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                        {...form.register("businessType")}
                      >
                        <option value="" hidden>
                          Select…
                        </option>
                        <option value="sole_prop">Sole Proprietorship</option>
                        <option value="incorporated">Incorporated Business</option>
                        <option value="cooperative">Cooperative</option>
                        <option value="nonprofit">Nonprofit</option>
                      </select>
                      <p className="mt-1 text-xs text-destructive">
                        {form.formState.errors.businessType?.message as string}
                      </p>
                    </div>

                    <div>
                      <Label htmlFor="website">Website</Label>
                      <Input
                        id="website"
                        placeholder="https://example.com"
                        {...form.register("website")}
                      />
                      <p className="mt-1 text-xs text-destructive">
                        {form.formState.errors.website?.message as string}
                      </p>
                    </div>

                    <div className="md:col-span-2">
                      <Label htmlFor="address">Business Address *</Label>
                      <Input
                        id="address"
                        placeholder="Street, City, State/Province, Country"
                        {...form.register("address")}
                      />
                      <p className="mt-1 text-xs text-destructive">
                        {form.formState.errors.address?.message as string}
                      </p>
                    </div>

                    <div>
                      <Label htmlFor="contactEmail">Contact Email *</Label>
                      <Input id="contactEmail" type="email" {...form.register("contactEmail")} />
                      <p className="mt-1 text-xs text-destructive">
                        {form.formState.errors.contactEmail?.message as string}
                      </p>
                    </div>

                    <div>
                      <Label htmlFor="contactPhone">Contact Phone *</Label>
                      <Input id="contactPhone" {...form.register("contactPhone")} />
                      <p className="mt-1 text-xs text-destructive">
                        {form.formState.errors.contactPhone?.message as string}
                      </p>
                    </div>
                  </div>
                </>
              )}

              {step === 2 && (
                <>
                  <StepHeader
                    title="Social profiles"
                    description="Add at least one business profile link."
                    icon={<Info className="mr-2 size-5 text-primary" />}
                  />
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="md:col-span-2">
                      <Label htmlFor="googleBusiness">Google Business Profile</Label>
                      <Input
                        id="googleBusiness"
                        placeholder="https://maps.google.com/..."
                        {...form.register("googleBusiness")}
                      />
                      <p className="mt-1 text-xs text-destructive">
                        {form.formState.errors.googleBusiness?.message as string}
                      </p>
                    </div>
                    <div>
                      <Label htmlFor="facebook">Facebook</Label>
                      <Input
                        id="facebook"
                        placeholder="https://facebook.com/yourbrand"
                        {...form.register("facebook")}
                      />
                      <p className="mt-1 text-xs text-destructive">
                        {form.formState.errors.facebook?.message as string}
                      </p>
                    </div>
                    <div>
                      <Label htmlFor="instagram">Instagram</Label>
                      <Input
                        id="instagram"
                        placeholder="https://instagram.com/yourbrand"
                        {...form.register("instagram")}
                      />
                      <p className="mt-1 text-xs text-destructive">
                        {form.formState.errors.instagram?.message as string}
                      </p>
                    </div>
                    <div>
                      <Label htmlFor="linkedin">LinkedIn</Label>
                      <Input
                        id="linkedin"
                        placeholder="https://linkedin.com/company/yourbrand"
                        {...form.register("linkedin")}
                      />
                      <p className="mt-1 text-xs text-destructive">
                        {form.formState.errors.linkedin?.message as string}
                      </p>
                    </div>
                    <div>
                      <Label htmlFor="tiktok">TikTok</Label>
                      <Input
                        id="tiktok"
                        placeholder="https://tiktok.com/@yourbrand"
                        {...form.register("tiktok")}
                      />
                      <p className="mt-1 text-xs text-destructive">
                        {form.formState.errors.tiktok?.message as string}
                      </p>
                    </div>
                    <div>
                      <Label htmlFor="youtube">YouTube</Label>
                      <Input
                        id="youtube"
                        placeholder="https://youtube.com/@yourbrand"
                        {...form.register("youtube")}
                      />
                      <p className="mt-1 text-xs text-destructive">
                        {form.formState.errors.youtube?.message as string}
                      </p>
                    </div>
                    <div>
                      <Label htmlFor="x">X (Twitter)</Label>
                      <Input
                        id="x"
                        placeholder="https://x.com/yourbrand"
                        {...form.register("x")}
                      />
                      <p className="mt-1 text-xs text-destructive">
                        {form.formState.errors.x?.message as string}
                      </p>
                    </div>

                    {/* General validation error: at least one social */}
                    {![
                      values.googleBusiness,
                      values.facebook,
                      values.instagram,
                      values.linkedin,
                      values.tiktok,
                      values.youtube,
                      values.x,
                    ].some((v) => (v || "").trim()) && (
                      <p className="text-xs text-destructive md:col-span-2">
                        Add at least one social profile.
                      </p>
                    )}
                  </div>
                </>
              )}

              {step === 3 && (
                <>
                  <StepHeader
                    title="Promotions"
                    description="Tell us if you want to promote or advertise your events."
                    icon={<ShieldCheck className="mr-2 size-5 text-primary" />}
                  />
                  <div className="flex items-center justify-between rounded-md border p-4">
                    <div>
                      <Label htmlFor="wantsAdvertising" className="font-medium">
                        I’d like to promote or advertise my events.
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        We’ll contact you about rates and options after approval.
                      </p>
                    </div>
                    <Controller
                      name="wantsAdvertising"
                      control={form.control}
                      render={({ field }) => (
                        <Switch
                          checked={field.value}
                          onCheckedChange={field.onChange}
                          id="wantsAdvertising"
                        />
                      )}
                    />
                  </div>

                  <Separator className="my-4" />

                  <div className="flex justify-end">
                    <Button onClick={form.handleSubmit(onSubmit)} disabled={submitting}>
                      {submitting ? (
                        <>
                          <Loader2 className="mr-2 size-4 animate-spin" />
                          Submitting…
                        </>
                      ) : (
                        "Submit application"
                      )}
                    </Button>
                  </div>
                </>
              )}
            </FormProvider>
          </CardContent>

          <CardFooter className="flex justify-between">
            <div className="flex items-center text-xs text-muted-foreground">
              Step {step} of {maxStep}
            </div>
            <div className="space-x-2">
              {step > 1 && step <= maxStep && (
                <Button type="button" variant="outline" onClick={prev}>
                  <ArrowLeft className="mr-2 size-4" /> Back
                </Button>
              )}

              {step < maxStep && (
                <Button type="button" onClick={next}>
                  Next <ArrowRight className="ml-2 size-4" />
                </Button>
              )}
            </div>
          </CardFooter>
        </Card>
      </div>

      {/* Result Dialog */}
      <Dialog open={resultOpen} onOpenChange={setResultOpen}>
        <DialogContent className="rounded-[16px] sm:max-w-md">
          {result?.status === "passed" || result?.status === "approved" ? (
            <>
              <DialogHeader>
                <CheckCircle2 className="mx-auto mb-2 size-10 text-green-600" />
                <DialogTitle className="text-center">
                  Congratulations! You’ve been verified
                </DialogTitle>
                <DialogDescription className="text-center">
                  You can now create events on Explore.
                </DialogDescription>
              </DialogHeader>
              <DialogFooterRoot className="sm:justify-center">
                <Button
                  className="rounded-[12px]"
                  onClick={() => (window.location.href = "/events/new")}
                >
                  <ExternalLink className="mr-2 size-4" />
                  Create event
                </Button>
              </DialogFooterRoot>
            </>
          ) : result?.status === "under_review" || result?.status === "submitted" ? (
            <>
              <DialogHeader>
                <Info className="mx-auto mb-2 size-10 text-primary" />
                <DialogTitle className="text-center">Verification in progress</DialogTitle>
                <DialogDescription className="text-center">
                  We’re verifying your account. Check back in Explore within 24–48 hours.
                </DialogDescription>
              </DialogHeader>
              <DialogFooterRoot className="sm:justify-center">
                <Button variant="secondary" className="rounded-[12px]" onClick={closeDialog}>
                  OK
                </Button>
              </DialogFooterRoot>
            </>
          ) : (
            <>
              <DialogHeader>
                <XCircle className="mx-auto mb-2 size-10 text-destructive" />
                <DialogTitle className="text-center">
                  We couldn’t verify your business
                </DialogTitle>
                <DialogDescription className="text-center">
                  {result?.reason ||
                    "If you believe this was an error, email us or try submitting another application after 48 hours."}
                </DialogDescription>
              </DialogHeader>
              <DialogFooterRoot className="gap-2 sm:justify-between">
                <Button
                  variant="ghost"
                  className="rounded-[12px]"
                  onClick={() => (window.location.href = "mailto:support@joinexire.com")}
                >
                  <Mail className="mr-2 size-4" />
                  Email now
                </Button>
                <Button variant="outline" className="rounded-[12px]" onClick={closeDialog}>
                  Cancel application
                </Button>
              </DialogFooterRoot>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
