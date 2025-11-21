// src/components/auth/CompleteProfileForm.tsx
/* eslint-disable tailwindcss/classnames-order */
"use client";

import { useForm, SubmitHandler } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/hooks/use-toast";
import { LocationAutocomplete } from "@/components/ui/LocationAutocomplete";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CalendarIcon, Loader2, UploadCloud, UserCheck } from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Icons } from "@/components/ui/icons";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useOptimisticUpdate } from "@/hooks/use-optimistic-update";
import { UserAvatar } from "@/components/ui/UserAvatar";
import { signOutAndClearSession } from "@/services/auth-service.client";
import { useOneShotNav } from "@/hooks/useOneShotNav";
import { prefetchSafe } from "@/lib/prefetch-safe";

/* -------------------------------------------------------------------------- */
/*                               CONFIG + SCHEMA                              */
/* -------------------------------------------------------------------------- */

const MAX_BYTES = 7 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/heic",
  "image/heif",
]);

const MIN_AGE = 18;
const today = new Date();
const defaultDobMonth = new Date(today.getFullYear() - 25, today.getMonth(), 1);
const cutoff = new Date(
  today.getFullYear() - MIN_AGE,
  today.getMonth(),
  today.getDate()
);
const urlOrEmpty = z.string().trim().max(2048).url().or(z.literal("")).optional();

const completeProfileSchema = z.object({
  dateOfBirth: z
    .date({ required_error: "A date of birth is required." })
    .refine((d) => d <= cutoff, {
      message: `You must be at least ${MIN_AGE} years old.`,
    }),
  city: z.string().min(1, "City is required"),
  state: z.string().min(1, "State/Province is required"),
  country: z.string().min(1, "Country is required"),
  location: z.string().optional(),
  profileImageFile: z.any().optional(),
  instagramUrl: urlOrEmpty,
  facebookUrl: urlOrEmpty,
  xUrl: urlOrEmpty,
  linkedinUrl: urlOrEmpty,
});

type CompleteProfileFormValues = z.infer<typeof completeProfileSchema>;
type SocialLink = "instagram" | "facebook" | "x" | "linkedin";

/* Same-origin absolute paths only; block /auth/* to avoid loops */
function sanitizeNext(next?: string | null): string | null {
  if (!next) return null;
  if (
    next.startsWith("http://") ||
    next.startsWith("https://") ||
    next.startsWith("//")
  )
    return null;
  if (!next.startsWith("/")) return null;
  if (next.startsWith("/auth/")) return null;
  return next;
}

/* normalizes optional social URL inputs */
function normalizeUrl(s?: string | null) {
  if (!s) return "";
  const t = s.trim();
  if (!t) return "";
  if (/^https?:\/\//i.test(t)) return t;
  return `https://${t}`;
}

/* -------------------------------------------------------------------------- */
/*                                  COMPONENT                                 */
/* -------------------------------------------------------------------------- */

type CompleteProfileFormProps = {
  next?: string;
};

export function CompleteProfileForm({ next }: CompleteProfileFormProps) {
  const { user, currentUser, loading, updateCurrentUser } = useAuth();
  const { toast } = useToast();
  const router = useRouter();
  const navOnce = useOneShotNav();

  const safeNext = useMemo(() => sanitizeNext(next) ?? "/feed", [next]);

  // Connection-aware prefetches
  useEffect(() => {
    prefetchSafe(router, safeNext, 400);
    prefetchSafe(router, "/auth/login", 700);
  }, [router, safeNext]);

  const safeLocation = currentUser?.location ?? "";
  const safeCity = currentUser?.city ?? "";
  const safeState = currentUser?.state ?? "";
  const safeCountry = currentUser?.country ?? "";

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [profilePreview, setProfilePreview] = useState<string | null>(null);
  const [activeSocial, setActiveSocial] = useState<SocialLink | null>(null);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);

  const form = useForm<CompleteProfileFormValues>({
    resolver: zodResolver(completeProfileSchema),
    defaultValues: {
      location: safeLocation,
      city: safeCity,
      state: safeState,
      country: safeCountry,
      instagramUrl: "",
      facebookUrl: "",
      xUrl: "",
      linkedinUrl: "",
    },
  });
  const { isSubmitting: rhfSubmitting } = form.formState;

  const firstName = useMemo(() => {
    const nameFromAuth = currentUser?.name?.split(" ")[0];
    const nameFromStorage =
      typeof window !== "undefined"
        ? localStorage.getItem("exireFirstName")
        : null;
    return nameFromAuth || nameFromStorage || null;
  }, [currentUser?.name]);

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_MIME.has(file.type)) {
      toast({
        variant: "destructive",
        title: "Unsupported image",
        description: "Use JPG, PNG, WEBP, GIF, or AVIF.",
      });
      return;
    }
    if (file.size > MAX_BYTES) {
      toast({
        variant: "destructive",
        title: "Image too large",
        description: "Max file size is 7 MB.",
      });
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      setProfilePreview(reader.result as string);
      form.setValue("profileImageFile", file, {
        shouldValidate: true,
        shouldDirty: true,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleSocialClick = (social: SocialLink) => {
    setActiveSocial((prev) => (prev === social ? null : social));
  };

  const { optimisticUpdate } = useOptimisticUpdate();

  const onSubmit: SubmitHandler<CompleteProfileFormValues> = useCallback(
    async (data) => {
      if (isSubmitting || rhfSubmitting) return;
      setIsSubmitting(true);

      try {
        if (!user?.uid) {
          toast({
            variant: "destructive",
            title: "Not signed in",
            description: "Please log in again.",
          });
          setIsSubmitting(false);
          return;
        }

        const displayName =
          currentUser?.name || user.displayName || firstName || "";
        if (!displayName) {
          toast({
            variant: "destructive",
            title: "Name required",
            description: "Please set your name before continuing.",
          });
          setIsSubmitting(false);
          return;
        }

        const idToken = await user.getIdToken(true);
        const formData = new FormData();

        formData.append("userId", currentUser?.id ?? user.uid);
        formData.append("name", displayName);
        formData.append("location", data.location || "");
        formData.append("city", data.city);
        formData.append("state", data.state);
        formData.append("country", data.country);

        if (data.dateOfBirth) {
          formData.append(
            "dateOfBirth",
            data.dateOfBirth.toISOString().split("T")[0]
          );
        }

        if (data.instagramUrl)
          formData.append("instagramUrl", normalizeUrl(data.instagramUrl));
        if (data.facebookUrl)
          formData.append("facebookUrl", normalizeUrl(data.facebookUrl));
        if (data.xUrl) formData.append("xUrl", normalizeUrl(data.xUrl));
        if (data.linkedinUrl)
          formData.append("linkedinUrl", normalizeUrl(data.linkedinUrl));

        if (data.profileImageFile instanceof File) {
          formData.append("profileImageFile", data.profileImageFile);
        }

        const response = await fetch("/api/users/update-profile", {
          method: "POST",
          body: formData,
          headers: { Authorization: `Bearer ${idToken}` },
          credentials: "include",
        });

        let result: any = null;
        try {
          result = await response.json();
        } catch {}

        if (response.ok && result?.success) {
          const newAvatar =
            result?.profile?.avatarUrl ??
            result?.avatarUrl ??
            currentUser?.avatarUrl ??
            null;

          await optimisticUpdate(
            () => {
              updateCurrentUser({
                city: data.city,
                state: data.state,
                country: data.country,
                location: data.location ?? "",
                ...(newAvatar
                  ? { avatarUrl: newAvatar, photoURL: newAvatar }
                  : {}),
                dateOfBirth: data.dateOfBirth
                  ?.toISOString()
                  .split("T")[0],
                isProfileComplete: true,
              } as any);
            },
            async () => result,
            () => {
              updateCurrentUser({ isProfileComplete: false } as any);
            },
            {
              successMessage: "Profile updated!",
              errorMessage: "Failed to update profile.",
            }
          );

          if (typeof window !== "undefined") {
            localStorage.removeItem("exireFirstName");
          }

          try {
            await signOutAndClearSession();
            await new Promise((r) => setTimeout(r, 50));
          } finally {
            const dest = `/auth/login?profile=created&next=${encodeURIComponent(
              safeNext
            )}`;
            navOnce(() => router.replace(dest));
          }
        } else {
          toast({
            variant: "destructive",
            title: "Failed to update profile",
            description: result?.message || "An unknown error occurred.",
          });
        }
      } catch (error) {
        console.error("CompleteProfileForm submit error:", error);
        toast({
          variant: "destructive",
          title: "Unexpected error",
          description: "Please try again.",
        });
      } finally {
        setIsSubmitting(false);
      }
    },
    [
      isSubmitting,
      rhfSubmitting,
      user,
      currentUser,
      firstName,
      updateCurrentUser,
      optimisticUpdate,
      toast,
      navOnce,
      router,
      safeNext,
    ]
  );

  const socialButtons: {
    name: SocialLink;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { name: "instagram", icon: Icons.instagram },
    { name: "facebook", icon: Icons.facebook },
    { name: "x", icon: Icons.x },
    { name: "linkedin", icon: Icons.linkedin },
  ];

  if (loading || !currentUser) {
    return (
      <div className="text-center">
        <div className="mb-4 flex justify-center">
          <Loader2 className="size-12 animate-spin text-primary" />
        </div>
        <h1 className="mb-4 font-headline text-xl font-bold md:text-2xl">
          Loading profile...
        </h1>
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  return (
    <div className="text-center">
      <div className="mb-4 flex justify-center">
        <UserCheck className="size-12 text-primary" />
      </div>
      <h1 className="mb-4 font-headline text-xl font-bold md:text-2xl">
        {firstName && `${firstName}, `}Complete your profile
      </h1>

      <Form {...form}>
        {/* noValidate prevents native email/url popups from fighting zod messages */}
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          className="mx-auto max-w-lg space-y-4 text-left"
          noValidate
        >
          {/* Date of Birth */}
          <FormField
            control={form.control}
            name="dateOfBirth"
            render={({ field }) => (
              <FormItem className="flex flex-col">
                <FormLabel>Date of Birth</FormLabel>
                <Popover open={isCalendarOpen} onOpenChange={setIsCalendarOpen}>
                  <PopoverTrigger asChild>
                    <FormControl>
                      <Button
                        variant="outline"
                        className={cn(
                          "w-full rounded-[12px] pl-3 text-left font-normal",
                          !field.value && "text-muted-foreground"
                        )}
                        aria-label="Select your date of birth"
                      >
                        {field.value ? (
                          format(field.value, "PPP")
                        ) : (
                          <span>Pick a date</span>
                        )}
                        <CalendarIcon className="ml-auto size-4 opacity-50" />
                      </Button>
                    </FormControl>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                      mode="single"
                      selected={field.value}
                      onSelect={(date) => {
                        if (date) {
                          field.onChange(date);
                          setIsCalendarOpen(false);
                        }
                      }}
                      captionLayout="dropdown"
                      defaultMonth={field.value ?? defaultDobMonth}
                      fromYear={1940}
                      toYear={cutoff.getFullYear()}
                      disabled={(date) => date > new Date()}
                    />
                  </PopoverContent>
                </Popover>
                <FormMessage />
              </FormItem>
            )}
          />

          {/* Location Autocomplete */}
          <FormField
            control={form.control}
            name="location"
            render={() => (
              <FormItem>
                <FormLabel>Find Location</FormLabel>
                <FormControl>
                  <LocationAutocomplete
                    initialValue={safeLocation}
                    onLocationSelect={(details) => {
                      if (details) {
                        form.setValue(
                          "location",
                          details.formattedAddress,
                          { shouldDirty: true, shouldValidate: true }
                        );
                        form.setValue(
                          "city",
                          details.city || "",
                          { shouldDirty: true, shouldValidate: true }
                        );
                        form.setValue(
                          "state",
                          details.state || "",
                          { shouldDirty: true, shouldValidate: true }
                        );
                        form.setValue(
                          "country",
                          details.country || "",
                          { shouldDirty: true, shouldValidate: true }
                        );
                      } else {
                        form.setValue("location", "", {
                          shouldDirty: true,
                          shouldValidate: true,
                        });
                        form.setValue("city", "", {
                          shouldDirty: true,
                          shouldValidate: true,
                        });
                        form.setValue("state", "", {
                          shouldDirty: true,
                          shouldValidate: true,
                        });
                        form.setValue("country", "", {
                          shouldDirty: true,
                          shouldValidate: true,
                        });
                      }
                    }}
                    inputClassName="rounded-[12px]"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          {/* City, State, Country */}
          {(["city", "state", "country"] as const).map((key) => (
            <FormField
              key={key}
              control={form.control}
              name={key}
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="capitalize">{key}</FormLabel>
                  <FormControl>
                    <Input
                      {...field}
                      readOnly
                      placeholder={`${key} will be auto-filled`}
                      className="rounded-[12px]"
                      autoComplete={
                        key === "city"
                          ? "address-level2"
                          : key === "state"
                          ? "address-level1"
                          : "country-name"
                      }
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          ))}

          {/* Avatar upload */}
          <FormField
            control={form.control}
            name="profileImageFile"
            render={() => (
              <FormItem>
                <FormControl>
                  <label
                    htmlFor="profileImage"
                    className="mb-0 flex justify-center cursor-pointer"
                  >
                    <div
                      className={cn(
                        "inline-flex items-center justify-center rounded-[14px] border-2 border-dashed bg-secondary p-2 transition-colors hover:border-sky-blue"
                      )}
                      title="Upload profile picture"
                    >
                      {profilePreview ? (
                        <UserAvatar
                          shape="soft"
                          size="xl"
                          user={{
                            name: currentUser?.name ?? "You",
                            avatarUrl: profilePreview,
                            photoURL: profilePreview,
                          } as any}
                          className="!rounded-[16px]"
                        />
                      ) : (
                        <div className="grid size-40 place-content-center text-muted-foreground">
                          <UploadCloud className="mx-auto size-10" />
                          <p className="mt-1 text-sm">Profile Picture</p>
                        </div>
                      )}
                    </div>
                  </label>
                </FormControl>
                <Input
                  id="profileImage"
                  type="file"
                  accept="image/*"
                  onChange={handleImageChange}
                  className="hidden"
                  aria-describedby="profileImageHelp"
                />
              </FormItem>
            )}
          />

          {/* Social links */}
          <div className="space-y-4 text-center">
            <h3 className="text-lg font-medium">Add your social links</h3>
            <div className="flex items-center justify-center gap-4">
              {socialButtons.map((btn) => (
                <button
                  key={btn.name}
                  type="button"
                  onClick={() => handleSocialClick(btn.name)}
                  className="relative flex size-12 items-center justify-center rounded-[12px] bg-secondary"
                  aria-label={`Add ${btn.name} link`}
                >
                  <btn.icon
                    className={cn(
                      "size-7 text-primary",
                      btn.name === "linkedin" && "size-8",
                      btn.name === "x" && "size-8 translate-y-px"
                    )}
                  />
                </button>
              ))}
            </div>

            {activeSocial && (
              <div className="flex items-center justify-center py-2">
                <FormField
                  control={form.control}
                  name={
                    `${activeSocial}Url` as
                      | "instagramUrl"
                      | "facebookUrl"
                      | "xUrl"
                      | "linkedinUrl"
                  }
                  render={({ field }) => (
                    <FormItem className="w-full max-w-sm">
                      <FormControl>
                        <Input
                          placeholder={`https://${activeSocial}.com/yourprofile`}
                          {...field}
                          className="rounded-[12px]"
                          autoComplete="url"
                          inputMode="url"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            )}
          </div>

          <div className="flex justify-center">
            <Button
              type="submit"
              disabled={isSubmitting || rhfSubmitting}
              size="lg"
              className="w-full rounded-[12px] md:w-auto"
              aria-busy={isSubmitting || rhfSubmitting}
            >
              {isSubmitting || rhfSubmitting ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" /> Saving...
                </>
              ) : (
                "Save and Continue"
              )}
            </Button>
          </div>
        </form>
      </Form>
    </div>
  );
}
