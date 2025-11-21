// src/components/auth/SignupForm.tsx
/* eslint-disable tailwindcss/classnames-order */
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useRouter, useSearchParams } from "next/navigation";
import { getAuth } from "firebase/auth";
import { Loader2, Eye, EyeOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import ReCAPTCHA, { type ReCAPTCHAV2Handle } from "./ReCAPTCHA";

import { authService } from "@/services/auth-service.client";
import { signupSchema as baseSignupSchema } from "@/features/auth/schemas/signup-schema";
import { suggestHandle } from "@/services/handle-suggest";

/*
  We cannot use .extend() on baseSignupSchema because it’s a ZodEffects
  (due to .superRefine). Intersect with a UI-only schema and then refine.
*/
const UiAddon = z.object({
  password: z
    .string()
    .min(8, { message: "Password must be at least 8 characters." })
    .max(100, { message: "Password cannot exceed 100 characters." }),
  confirmPassword: z
    .string()
    .min(8, { message: "Password must be at least 8 characters." })
    .max(100, { message: "Password cannot exceed 100 characters." }),
  recaptchaToken: z.string().min(1, { message: "Please complete the reCAPTCHA." }),
});

// Combine: base schema (ZodEffects) AND UI-only fields
const Combined = baseSignupSchema.and(UiAddon);

// Explicit type to avoid "implicitly any" in refine
type CombinedType = z.infer<typeof Combined>;

const uiSchema = Combined.refine(
  (data: CombinedType) => data.password === data.confirmPassword,
  {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  }
);

type SignupFormValues = z.infer<typeof uiSchema>;

/** External props for pre-selecting and reacting to business mode. */
export type SignupFormProps = {
  /** If provided, overrides the query param (?type=business) for initial state. */
  defaultIsBusiness?: boolean;
  /** Called whenever the “I’m a business” checkbox changes. */
  onBusinessModeChange?: (isBusiness: boolean) => void;
};

// helpers
function normalizeSpaces(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

export function SignupForm({ defaultIsBusiness, onBusinessModeChange }: SignupFormProps) {
  const router = useRouter();
  const search = useSearchParams();
  const { toast } = useToast();

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [recaptchaToken, setRecaptchaToken] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const recaptchaRef = useRef<ReCAPTCHAV2Handle>(null);

  // Determine initial business mode:
  //   1) If prop provided, prefer it.
  //   2) Else, derive from ?type=business.
  const initialIsBusiness =
    typeof defaultIsBusiness === "boolean"
      ? defaultIsBusiness
      : (search.get("type") || "").toLowerCase() === "business";

  const form = useForm<SignupFormValues>({
    resolver: zodResolver(uiSchema),
    defaultValues: {
      email: "",
      isBusiness: initialIsBusiness,
      firstName: "", // doubles as Company Name when business
      lastName: "",
      companyName: "", // optional; harmless in defaults
      password: "",
      confirmPassword: "",
      recaptchaToken: "",
    },
  });

  // If no prop override, watch the query param only on mount to preselect.
  useEffect(() => {
    if (typeof defaultIsBusiness === "boolean") return; // prop already set the initial state
    const type = search.get("type");
    if (type?.toLowerCase() === "business") {
      form.setValue("isBusiness", true, { shouldDirty: false, shouldTouch: false, shouldValidate: false });
      onBusinessModeChange?.(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, defaultIsBusiness]);

  const isBusiness = form.watch("isBusiness");
  const firstName = form.watch("firstName");
  const lastName = form.watch("lastName");

  // Read-only preview for the user (e.g. "@acme_outdoors" or "@john_doe")
  const handlePreview = useMemo(
    () =>
      suggestHandle({
        isBusiness,
        firstName, // company name if business
        lastName,
      }),
    [isBusiness, firstName, lastName]
  );

  const onSubmit = async (values: SignupFormValues) => {
    if (isSubmitting) return;

    // Normalize names to avoid trailing space handles
    const safeFirstName = normalizeSpaces(values.firstName || "");
    const safeLastName = isBusiness ? "" : normalizeSpaces(values.lastName || "");
    if (!safeFirstName) {
      form.setError("firstName", {
        type: "manual",
        message: isBusiness ? "Company name is required." : "First name is required.",
      });
      return;
    }

    // Ensure reCAPTCHA is present and surface an inline error as well as toast
    if (!recaptchaToken) {
      form.setError("recaptchaToken", { type: "manual", message: "Please complete the reCAPTCHA." });
      toast({
        title: "reCAPTCHA Error",
        description: "Please complete the reCAPTCHA challenge.",
        variant: "destructive",
      });
      return;
    }

    localStorage.setItem("exireFirstName", safeFirstName);
    setIsSubmitting(true);

    try {
      // 1) Create Firebase Auth user (service verifies reCAPTCHA)
      const userCredential = await authService.signupWithEmailAndPassword(
        values.email,
        values.password,
        recaptchaToken
      );
      const user = userCredential.user;
      const idToken = await user.getIdToken();

      // 2) Call server signup (assigns unique handle + role/claims)
      //    IMPORTANT: the server expects "uid" (NOT "id")
      const body = {
        uid: user.uid,
        email: values.email,
        isBusiness,
        // When business, "firstName" UI field is used as company name
        firstName: isBusiness ? null : safeFirstName,
        lastName: isBusiness ? null : safeLastName,
        companyName: isBusiness ? safeFirstName : null,
        // Use the preview base to hint; server ensures uniqueness
        handleBase: handlePreview.replace(/^@/, ""),
      };

      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        let message = "Signup profile creation failed.";
        try {
          const j = await res.json();
          message = j?.message || message;
        } catch {
          const t = await res.text().catch(() => "");
          if (t) message = t;
        }
        throw new Error(message);
      }

      const json = await res.json();
      const assigned = json?.handle ? `@${json.handle}` : null;

      // Force-refresh the ID token so any custom claims are immediately visible
      try {
        await getAuth().currentUser?.getIdToken(true);
      } catch {
        // non-fatal
      }

      toast({
        title: "Account created",
        description: assigned
          ? `Your handle is ${assigned}. Please verify your email.`
          : "Your account has been created successfully! Please verify your email.",
      });

      // Navigate to verify-email page
      router.push("/auth/verify-email");
    } catch (error: any) {
      console.error("Signup error:", error);
      toast({
        title: "Signup failed",
        description: error?.message || "An unexpected error occurred during signup.",
        variant: "destructive",
      });
    } finally {
      // Always reset widget & clear token so next submit gets a FRESH token
      recaptchaRef.current?.reset();
      setRecaptchaToken(null);
      form.setValue("recaptchaToken", "");
      setIsSubmitting(false);
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
        {/* Business toggle */}
        <FormField
          control={form.control}
          name="isBusiness"
          render={({ field }) => (
            <FormItem className="flex items-center gap-3">
              <FormControl>
                <Checkbox
                  id="isBusiness"
                  checked={field.value}
                  onCheckedChange={(c) => {
                    const v = Boolean(c);
                    field.onChange(v);
                    onBusinessModeChange?.(v); // notify parent page
                  }}
                  aria-label="I'm a business"
                />
              </FormControl>
              <FormLabel htmlFor="isBusiness" className="m-0">
                I’m a business
              </FormLabel>
              <FormMessage />
            </FormItem>
          )}
        />
  
        {/* First Name -> Company Name (dynamic) */}
        <div className="grid grid-cols-2 gap-4">
          <FormField
            control={form.control}
            name="firstName"
            render={({ field }) => (
              <FormItem className={isBusiness ? "col-span-2" : "col-span-1"}>
                <FormLabel htmlFor={isBusiness ? "company" : "firstName"}>
                  {isBusiness ? "Company Name" : "First Name"}
                </FormLabel>
                <FormControl>
                  <Input
                    id={isBusiness ? "company" : "firstName"}
                    placeholder={isBusiness ? "Acme Outdoors" : "John"}
                    type="text"
                    autoComplete={isBusiness ? "organization" : "given-name"}
                    autoCapitalize="words"
                    spellCheck={false}
                    {...field}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      field.onChange(e.target.value)
                    }
                    className="rounded-[12px]"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
  
          {!isBusiness && (
            <FormField
              control={form.control}
              name="lastName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel htmlFor="lastName">Last Name</FormLabel>
                  <FormControl>
                    <Input
                      id="lastName"
                      placeholder="Doe"
                      type="text"
                      autoComplete="family-name"
                      autoCapitalize="words"
                      spellCheck={false}
                      {...field}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                        field.onChange(e.target.value)
                      }
                      className="rounded-[12px]"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}
        </div>
  
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem>
              <FormLabel htmlFor="email">Email</FormLabel>
              <FormControl>
                <Input
                  id="email"
                  placeholder="name@example.com"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  {...field}
                  className="rounded-[12px]"
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
  
        {/* Password */}
        <FormField
          control={form.control}
          name="password"
          render={({ field }) => (
            <FormItem>
              <FormLabel htmlFor="password">Password</FormLabel>
              <div className="relative">
                <FormControl>
                  <Input
                    id="password"
                    placeholder="••••••••"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"   // signup → new password
                    {...field}
                    className="rounded-[12px] pr-9"
                  />
                </FormControl>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="absolute right-1 top-1/2 -translate-y-1/2 size-7 rounded-[12px]"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  <span className="sr-only">Toggle password visibility</span>
                </Button>
              </div>
              <FormMessage />
            </FormItem>
          )}
        />
  
        {/* Confirm Password */}
        <FormField
          control={form.control}
          name="confirmPassword"
          render={({ field }) => (
            <FormItem>
              <FormLabel htmlFor="confirmPassword">Confirm Password</FormLabel>
              <div className="relative">
                <FormControl>
                  <Input
                    id="confirmPassword"
                    placeholder="••••••••"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"   // same hint per spec
                    {...field}
                    className="rounded-[12px] pr-9"
                  />
                </FormControl>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="absolute right-1 top-1/2 -translate-y-1/2 size-7 rounded-[12px]"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  <span className="sr-only">Toggle confirm password visibility</span>
                </Button>
              </div>
              <FormMessage />
            </FormItem>
          )}
        />
  
        {/* Handle preview (read-only) */}
        <p className="text-sm text-muted-foreground">
          Handle preview: <span className="font-mono">{handlePreview}</span>
          <br />
          Your final handle will be confirmed after signup if this exact one is taken.
        </p>
  
        {/* reCAPTCHA */}
        <div className="flex justify-center">
          <ReCAPTCHA
            ref={recaptchaRef}
            onChange={(token) => {
              if (token) {
                setRecaptchaToken(token);
                form.setValue("recaptchaToken", token, { shouldValidate: true });
                form.clearErrors("recaptchaToken");
              }
            }}
            onExpire={() => {
              setRecaptchaToken(null);
              form.setValue("recaptchaToken", "", { shouldValidate: true });
            }}
          />
        </div>
        {form.formState.errors.recaptchaToken && (
          <p className="text-sm font-medium text-destructive">
            {form.formState.errors.recaptchaToken.message}
          </p>
        )}
  
        <Button type="submit" className="w-full rounded-[12px]" disabled={isSubmitting}>
          {isSubmitting ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" />
              Creating Account...
            </>
          ) : (
            "Sign Up"
          )}
        </Button>
      </form>
    </Form>
  );
}  
