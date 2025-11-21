// src/features/groups/components/CreateGroupForm.tsx
'use client';

import { useState, useEffect, useRef, type ChangeEvent } from 'react';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Form, FormControl, FormField, FormItem, FormMessage, FormLabel } from '@/components/ui/form';
import {
  Calendar as CalendarIcon,
  Send,
  Lock,
  Image as ImageIconLucide,
  Users2,
  FileText,
  AlertTriangle,
  Loader2,
  ChevronDown,
} from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import Image from 'next/image';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { WallCategory } from '@/types/wall';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { getAuth } from 'firebase/auth';
import { TimePicker } from '@/components/ui/time-picker';

export type CreateGroupInitial = Partial<{
  groupType: 'squad' | 'venture';
  name: string;
  description: string;
  associatedWall: string;
  city: string;
  state: string;
  maxParticipants: number;
  eventDate: Date;
  eventTime: string;
}>;

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

function cap(s?: string) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}
function to24h(t?: string | null) {
  if (!t) return undefined;
  const s = t.trim();
  const m24 = s.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (m24) return `${m24[1].padStart(2, '0')}:${m24[2]}`;
  const m12 = s.match(/^(\d{1,2}):([0-5]\d)\s*([ap]m)$/i);
  if (!m12) return undefined;
  const [, hh, mm, ap] = m12;
  let h = parseInt(hh, 10) % 12;
  if (ap.toLowerCase() === 'pm') h += 12;
  return `${String(h).padStart(2, '0')}:${mm}`;
}

const groupFormSchema = z
  .object({
    name: z
      .string()
      .min(3, 'Name must be at least 3 characters.')
      .max(50, 'Name is too long.'),
    description: z
      .string()
      .min(10, 'Description must be at least 10 characters.')
      .max(200, 'Description is too long.'),
    associatedWall: z.string().min(1, 'Wall category is required.'),

    // Optional free-text / back-compat (not used for choice, but we still allow it to be sent if present)
    location: z.string().max(100, 'Location name is too long.').optional(),

    // City/State OR Maps Link
    city: z.string().optional(),
    state: z.string().optional(),
    mapsLink: z.preprocess(
      (v) =>
        typeof v === 'string' && v.trim() === ''
          ? undefined
          : typeof v === 'string'
            ? v.trim()
            : v,
      z.string().url('Must be a valid link').optional()
    ),

    maxParticipants: z
      .coerce.number({ invalid_type_error: 'Must be a number.' })
      .int('Must be a whole number.')
      .min(1, 'Group must have at least 1 participant (the organizer).'),

    isRecurring: z.boolean().default(false),

    imageFile: z
      .instanceof(File, { message: 'An image file is required.' })
      .refine((file) => file.size <= MAX_FILE_SIZE, `Max file size is 5MB.`)
      .refine(
        (file) => ACCEPTED_IMAGE_TYPES.includes(file.type),
        'Only .jpg, .jpeg, .png and .webp formats are supported.'
      ),

    eventDate: z.date().optional(),
    eventTime: z
      .string()
      .optional()
      .refine((val) => {
        if (val === undefined || val === null || val.trim() === '') return true;
        return /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]( ?(AM|PM|am|pm))?$/.test(val);
      }, 'Invalid time format. Use HH:MM or HH:MM AM/PM.'),

    frequency: z.enum(['daily', 'weekly', 'monthly']).optional(),
    dayOfWeek: z
      .enum(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'])
      .optional(),
    suggestedTime: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    // Venture checks
    if (!data.isRecurring) {
      if (!data.eventDate)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Event date is required for ventures.',
          path: ['eventDate'],
        });
      if (!data.eventTime || data.eventTime.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Event time is required for ventures.',
          path: ['eventTime'],
        });
      } else if (
        !/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]( ?(AM|PM|am|pm))?$/.test(data.eventTime)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Invalid time format for venture. Use HH:MM or HH:MM AM/PM.',
          path: ['eventTime'],
        });
      }
    }

    // Squad checks
    if (data.isRecurring) {
      if (!data.frequency)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Frequency is required for squads.',
          path: ['frequency'],
        });
      if (data.frequency && data.frequency !== 'daily' && !data.dayOfWeek) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Day is required unless frequency is daily.',
          path: ['dayOfWeek'],
        });
      }
      if (!data.suggestedTime || data.suggestedTime.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Time is required for squads.',
          path: ['suggestedTime'],
        });
      }
    }

    // XOR location rule — exactly one of (city+state) OR (mapsLink)
    const city = (data.city ?? '').trim();
    const state = (data.state ?? '').trim();
    const link = (data.mapsLink ?? '').trim();

    const hasCityState = !!city && !!state;
    const hasLink = !!link;

    if ((hasCityState && hasLink) || (!hasCityState && !hasLink)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['locationChoice'],
        message: 'Please provide either city & state OR a Google Maps link (not both).',
      });
    }

    // Soft guard: link should be Google Maps if provided
    if (hasLink) {
      const ok =
        /^https?:\/\/(maps\.google\.com\/|goo\.gl\/maps\/|maps\.app\.goo\.gl\/)/i.test(link);
      if (!ok) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['mapsLink'],
          message: 'Please paste a Google Maps link.',
        });
      }
    }
  });

type GroupFormValues = z.infer<typeof groupFormSchema>;

export const CreateGroupForm = ({
  initial,
  onSuccess,
  compact = false,
  showModeSwitch = false,
}: {
  initial?: CreateGroupInitial;
  onSuccess?: (groupId: string) => void;
  compact?: boolean;
  showModeSwitch?: boolean;
}) => {
  // compact sizing tokens (keeps everything consistent)
  const CONTROL_H = compact ? 'h-9' : 'h-10';
  const CONTROL_TEXT = compact ? 'text-sm' : '';
  const STACK_SPACE = compact ? 'space-y-4' : 'space-y-6';
  const ROUNDED = 'rounded-[12px]';
  const GHOST_FOCUS = 'focus-visible:ring-2 focus-visible:ring-blue-500';

  const [isSubmitting, setIsSubmitting] = useState(false);
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const searchParams = useSearchParams();
  const [isMounted, setIsMounted] = useState(false);
  const [wallCategories, setWallCategories] = useState<WallCategory[]>([]);
  const { currentUser } = useAuth();

  useEffect(() => {
    setIsMounted(true);
    (async () => {
      try {
        const res = await fetch('/api/walls/categories');
        if (!res.ok) throw new Error('Failed to fetch wall categories.');
        const data: WallCategory[] = await res.json();
        setWallCategories(data);
      } catch (error) {
        console.error('Error fetching wall categories:', error);
      }
    })();
  }, []);

  const form = useForm<GroupFormValues>({
    resolver: zodResolver(groupFormSchema),
    defaultValues: {
      name: initial?.name ?? '',
      description: initial?.description ?? '',
      associatedWall: initial?.associatedWall ?? '',
      location: '',
      // no prefills for city/state by design
      city: '',
      state: '',
      mapsLink: '',
      maxParticipants: initial?.maxParticipants ?? 2,
      isRecurring: initial?.groupType === 'squad' ? true : false,
      eventDate: initial?.eventDate ?? undefined,
      eventTime: initial?.eventTime ?? undefined,
      imageFile: undefined,
      frequency: undefined,
      dayOfWeek: undefined,
      suggestedTime: undefined,
    },
  });

  const isRecurringValue = form.watch('isRecurring');

  useEffect(() => {
    if (isRecurringValue) {
      form.setValue('eventDate', undefined, { shouldDirty: true, shouldValidate: true });
      form.setValue('eventTime', undefined, { shouldDirty: true, shouldValidate: true });
    } else {
      form.setValue('frequency', undefined, { shouldDirty: true, shouldValidate: true });
      form.setValue('dayOfWeek', undefined, { shouldDirty: true, shouldValidate: true });
      form.setValue('suggestedTime', undefined, { shouldDirty: true, shouldValidate: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRecurringValue]);

  // Support search param prefill
  useEffect(() => {
    if (!isMounted) return;

    const dv: Partial<GroupFormValues> = {};
    const prefillName = searchParams.get('name');
    const prefillWallSlug = searchParams.get('wallSlug');
    const prefillWallName = searchParams.get('wallName');
    const prefillLocation = searchParams.get('location');
    const prefillMapsLink = searchParams.get('mapsLink');
    const prefillEventDate = searchParams.get('eventDate'); // ISO
    const prefillEventTime = searchParams.get('eventTime');
    const prefillImageUrl = searchParams.get('imageUrl');

    if (prefillName) dv.name = prefillName;

    if (prefillWallSlug) {
      dv.associatedWall = prefillWallSlug;
    } else if (prefillWallName) {
      const match = wallCategories.find(
        (c) => c.name.toLowerCase() === prefillWallName.toLowerCase()
      );
      if (match) dv.associatedWall = match.slug;
    }
    if (prefillLocation) dv.location = prefillLocation;
    if (prefillMapsLink) dv.mapsLink = prefillMapsLink;
    if (prefillEventDate) {
      try {
        dv.eventDate = parseISO(prefillEventDate);
      } catch {}
    }
    if (prefillEventTime) dv.eventTime = prefillEventTime;

    if (Object.keys(dv).length) form.reset({ ...form.getValues(), ...dv });
    if (prefillImageUrl) setImagePreview(prefillImageUrl);
  }, [searchParams, isMounted, wallCategories, form]);

  // Image preview
  const selectedFile = form.watch('imageFile');
  useEffect(() => {
    if (!isMounted) return;
    let objectUrl: string | null = null;
    if (selectedFile) {
      objectUrl = URL.createObjectURL(selectedFile);
      setImagePreview(objectUrl);
    } else if (searchParams.get('imageUrl') && !selectedFile) {
      setImagePreview(searchParams.get('imageUrl'));
    } else {
      setImagePreview(null);
    }
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selectedFile, searchParams, isMounted]);

  const { ref: formFileInputRef } = form.register('imageFile');

  // ---------- MODE BUTTONS (Venture | Squad) ----------
  function ModeButtons() {
    const ventureActive = !isRecurringValue;
    const squadActive = isRecurringValue;
    return (
      <div className="flex gap-2">
        <Button
          type="button"
          variant={ventureActive ? 'default' : 'outline'}
          className={cn(
            'flex h-9 items-center gap-1 rounded-full px-4',
            ventureActive && 'shadow'
          )}
          onClick={() =>
            form.setValue('isRecurring', false, { shouldDirty: true, shouldValidate: true })
          }
        >
          Venture
          <ChevronDown
            className={cn(
              'size-4 transition-transform',
              ventureActive ? 'rotate-180' : ''
            )}
          />
        </Button>
        <Button
          type="button"
          variant={squadActive ? 'default' : 'outline'}
          className={cn(
            'flex h-9 items-center gap-1 rounded-full px-4',
            squadActive && 'shadow'
          )}
          onClick={() =>
            form.setValue('isRecurring', true, { shouldDirty: true, shouldValidate: true })
          }
        >
          Squad
          <ChevronDown
            className={cn('size-4 transition-transform', squadActive ? 'rotate-180' : '')}
          />
        </Button>
      </div>
    );
  }

  const onSubmit: SubmitHandler<GroupFormValues> = async (data) => {
    setIsSubmitting(true);

    const authUser = getAuth().currentUser;
    if (!authUser) {
      toast({
        title: 'Authentication Error',
        description: 'You must be logged in to create a group.',
        variant: 'destructive',
      });
      setIsSubmitting(false);
      return;
    }
    if (!data.associatedWall) {
      toast({
        title: 'Wall required',
        description: 'Please select a wall category.',
        variant: 'destructive',
      });
      setIsSubmitting(false);
      return;
    }

    const idToken = await authUser.getIdToken();

    const eventTime24 = to24h(data.eventTime);
    const suggestedTime24 = to24h(data.suggestedTime);

    if (!data.isRecurring && data.eventDate) {
      if (!eventTime24) {
        toast({
          title: 'Invalid time',
          description:
            'Please enter a valid event time (e.g., 14:00 or 2:00 PM).',
          variant: 'destructive',
        });
        setIsSubmitting(false);
        return;
      }
      try {
        const eventDateString = data.eventDate.toISOString().split('T')[0];
        const eventDateTime = new Date(`${eventDateString}T${eventTime24}:00`);
        const now = new Date();
        if (eventDateTime <= now) {
          toast({
            title: 'Invalid time',
            description: 'Event must start in the future.',
            variant: 'destructive',
          });
          setIsSubmitting(false);
          return;
        }
        const minutesUntil = (eventDateTime.getTime() - now.getTime()) / 60000;
        if (minutesUntil < 90)
          toast({
            title: 'Heads up',
            description:
              'This event starts soon! Make sure users have time to join.',
          });
      } catch {}
    }

    const formData = new FormData();
    formData.append('name', data.name);
    formData.append('description', data.description);
    formData.append('associatedWall', data.associatedWall || '');
    if (data.location) formData.append('location', data.location); // free-text back-compat (optional)
    formData.append('maxParticipants', String(data.maxParticipants));
    formData.append('isRecurring', String(data.isRecurring));
    formData.append('id', currentUser?.id || '');
    formData.append('groupType', data.isRecurring ? 'squad' : 'venture');

    // Send ONLY the chosen location (XOR) + a plain "location" string for back-compat when using city/state
    const city = (data.city ?? '').trim();
    const state = (data.state ?? '').trim();
    const link = (data.mapsLink ?? '').trim();

    const usingCityState = !!city && !!state && !link;
    const usingLink = !!link && !(city || state);

    if (usingCityState) {
      formData.append('city', city);
      formData.append('state', state);
      // satisfy older validators expecting "location"
      formData.append('location', `${city}, ${state}`);
    } else if (usingLink) {
      formData.append('mapsLink', link);
    } else {
      // Should be caught by zod, but guard anyway
      toast({
        title: 'Location required',
        description:
          'Provide either city & state OR a Google Maps link (not both).',
        variant: 'destructive',
      });
      setIsSubmitting(false);
      return;
    }

    if (data.imageFile) formData.append('imageFile', data.imageFile);
    if (data.eventDate)
      formData.append('eventDate', data.eventDate.toISOString().split('T')[0]);
    if (eventTime24) formData.append('eventTime', eventTime24);
    if (data.isRecurring) {
      if (data.frequency) formData.append('frequency', data.frequency);
      if (data.frequency !== 'daily' && data.dayOfWeek)
        formData.append('dayOfWeek', data.dayOfWeek);
      if (suggestedTime24) formData.append('suggestedTime', suggestedTime24);
    }
    const fromEvent = searchParams.get('name');
    if (fromEvent) formData.append('fromEvent', fromEvent);

    const endpoint = data.isRecurring ? '/api/squads/create' : '/api/ventures/create';
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}` },
      body: formData,
    });
    const result = await response.json();

    if (result?.success) {
      const createdId = result?.id || result?.groupId || result?.group?.id || '';
      toast({
        title: 'Group Created!',
        description: `Your new ${
          data.isRecurring ? 'squad' : 'venture'
        } has been successfully created.`,
      });
      form.reset();
      setImagePreview(null);
      fileInputRef.current && (fileInputRef.current.value = '');
      onSuccess?.(createdId);
    } else {
      toast({
        title: 'Error',
        description: result?.errors?.length
          ? `Validation failed: ${result.errors.join(', ')}`
          : result?.message || 'Failed to create group.',
        variant: 'destructive',
      });
    }

    setIsSubmitting(false);
  };

  if (!isMounted) {
    return (
      <Card className="rounded-xl shadow-lg">
        <CardHeader>
          <CardTitle className="flex items-center font-headline text-primatext-xl">
            <Loader2 className="mr-2 size-6 animate-spin text-primary" /> Loading Form...
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="h-96" />
        </CardContent>
      </Card>
    );
  }

  const { ref: _fileRegRef } = form.register('imageFile');
  const maxParticipantsValue = form.watch('maxParticipants');

  function LocationChoice({
    form,
    isSubmitting,
  }: {
    form: ReturnType<typeof useForm<GroupFormValues>>;
    isSubmitting: boolean;
  }) {
    const locErr = (form.formState.errors as any)?.locationChoice
      ?.message as string | undefined;

    // live XOR UI behavior
    const city = (form.watch('city') ?? '').trim();
    const state = (form.watch('state') ?? '').trim();
    const link = (form.watch('mapsLink') ?? '').trim();

    const anyCityStateTyped = !!city || !!state;
    const cityStateComplete = !!city && !!state;
    const linkTyped = !!link;

    const disableCityState = linkTyped;
    const disableLink = anyCityStateTyped;

    return (
      <div className="space-y-2">
        <FormLabel>Where will you meet?</FormLabel>

        {/* City / State (disabled if mapsLink has content) */}
        <div className="grid gap-2 md:grid-cols-2">
          <FormField
            name="city"
            control={form.control}
            render={({ field }) => (
              <FormItem>
                <FormControl>
                  <Input
                    className={cn(CONTROL_H, CONTROL_TEXT, ROUNDED)}
                    placeholder="City (e.g., Calgary)"
                    {...field}
                    disabled={isSubmitting || disableCityState}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            name="state"
            control={form.control}
            render={({ field }) => (
              <FormItem>
                <FormControl>
                  <Input
                    className={cn(CONTROL_H, CONTROL_TEXT, ROUNDED)}
                    placeholder="State/Province (e.g., AB)"
                    {...field}
                    disabled={isSubmitting || disableCityState}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <div className="text-center text-sm text-muted-foreground">or</div>

        {/* Google Maps link (disabled if city/state has any content) */}
        <FormField
          name="mapsLink"
          control={form.control}
          render={({ field }) => (
            <FormItem>
              <FormControl>
                <Input
                  className={cn(CONTROL_H, CONTROL_TEXT, ROUNDED)}
                  inputMode="url"
                  placeholder="Paste a Google Maps link"
                  {...field}
                  disabled={isSubmitting || disableLink}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />

        {/* Single block error if XOR not met */}
        {locErr && <p className="text-sm text-destructive">{locErr}</p>}

        {/* Helpful indicator */}
        <p className="text-xs text-muted-foreground">
          {linkTyped
            ? 'Using Google Maps link.'
            : cityStateComplete
              ? 'Using City & State.'
              : 'Add City & State or a Google Maps link.'}
        </p>
      </div>
    );
  }

  return (
    <Card className={cn('rounded-xl shadow-lg', compact && 'border-0 shadow-none')}>
      <CardHeader className="space-y-1">
        {showModeSwitch && <ModeButtons />}
        <CardTitle className="flex items-center font-headline text-xl">
          <FileText className="mr-2 size-5 text-primary" /> Details
        </CardTitle>
      </CardHeader>

      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(
            onSubmit,
            (errs) => {
              const first = Object.values(errs)[0] as any;
              const msg = first?.message ?? 'Please fix the highlighted fields.';
              toast({
                title: 'Fix form errors',
                description: String(msg),
                variant: 'destructive',
              });
            }
          )}
        >
          <CardContent className={cn(STACK_SPACE)}>
            {/* Name */}
            <FormField
              name="name"
              control={form.control}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input
                      className={cn(CONTROL_H, CONTROL_TEXT, ROUNDED)}
                      placeholder={
                        isRecurringValue ? 'E.g., Weekend Hiking Crew' : 'E.g., Saturday Morning Hike'
                      }
                      {...field}
                      disabled={isSubmitting}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Description */}
            <FormField
              name="description"
              control={form.control}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Description</FormLabel>
                  <FormControl>
                    <Textarea
                      rows={compact ? 3 : 4}
                      className={cn(CONTROL_TEXT, ROUNDED)}
                      placeholder={`Tell us about your ${
                        isRecurringValue ? 'squad' : 'venture'
                      }...`}
                      {...field}
                      disabled={isSubmitting}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Participants */}
            <FormField
              name="maxParticipants"
              control={form.control}
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Participants</FormLabel>
                  <div className="relative">
                    <Users2 className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <FormControl>
                      <Input
                        type="number"
                        placeholder="E.g., 10 (min 2)"
                        {...field}
                        value={field.value ?? ''}
                        className={cn('pl-9', CONTROL_H, CONTROL_TEXT, ROUNDED)}
                        disabled={isSubmitting}
                      />
                    </FormControl>
                  </div>
                  <FormMessage />
                  {maxParticipantsValue &&
                    maxParticipantsValue > 0 &&
                    maxParticipantsValue < 3 && (
                      <div className="mt-2 flex items-start rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-700">
                        <AlertTriangle className="mr-2 mt-0.5 size-4 shrink-0" />
                        <span>
                          Smaller groups can be great for closer connections — remember to keep your
                          safety in mind when meeting new people.
                        </span>
                      </div>
                    )}
                </FormItem>
              )}
            />

            {/* Venture Date/Time vs Squad cadence */}
            {!isRecurringValue ? (
              <>
                {/* Date & Time */}
                <div className="grid gap-x-4 md:grid-cols-2 md:items-start">
                  <FormField
                    name="eventDate"
                    control={form.control}
                    render={({ field }) => (
                      <FormItem className="flex flex-col">
                        <FormLabel>Date</FormLabel>
                        <Popover>
                          <PopoverTrigger asChild>
                            <FormControl>
                              <Button
                                variant="outline"
                                className={cn(
                                  'w-full pl-3 text-left font-normal',
                                  CONTROL_H,
                                  CONTROL_TEXT,
                                  ROUNDED,
                                  !field.value && 'text-muted-foreground'
                                )}
                                disabled={isSubmitting}
                              >
                                {field.value instanceof Date &&
                                !isNaN(field.value.getTime()) ? (
                                  format(field.value, 'PPP')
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
                              onSelect={field.onChange}
                              disabled={(date) =>
                                date <
                                  new Date(
                                    new Date().setHours(0, 0, 0, 0)
                                  ) || isSubmitting
                              }
                              initialFocus
                            />
                          </PopoverContent>
                        </Popover>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    name="eventTime"
                    control={form.control}
                    render={({ field }) => (
                      <FormItem className="mt-2 flex flex-col md:mt-0">
                        <FormLabel>Time</FormLabel>
                        <TimePicker
                          value={field.value ?? undefined}
                          onChange={field.onChange}
                          disabled={isSubmitting}
                          placeholder="Pick a time"
                          minuteStep={5}
                          className={cn(CONTROL_H, CONTROL_TEXT, ROUNDED)}
                        />
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {/* Location choice */}
                <LocationChoice form={form} isSubmitting={isSubmitting} />

                {/* Wall Category */}
                <FormField
                  name="associatedWall"
                  control={form.control}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Wall Category</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value ?? undefined}
                        disabled={isSubmitting}
                      >
                        <FormControl>
                          <SelectTrigger
                            className={cn(CONTROL_H, CONTROL_TEXT, ROUNDED)}
                          >
                            <SelectValue placeholder="Select a wall category" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {wallCategories.map((category) => (
                            <SelectItem key={category.slug} value={category.slug}>
                              {category.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Image */}
                <FormItem>
                  <FormLabel>Add image</FormLabel>
                  {!imagePreview ? (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className={cn(
                        'mt-2 flex h-40 w-full items-center justify-center rounded-[12px] border border-dashed bg-transparent transition hover:bg-muted/40'
                      )}
                    >
                      <ImageIconLucide className="size-8" />
                    </button>
                  ) : (
                    <div className="relative mt-2 h-48 w-full overflow-hidden rounded-[12px] border bg-muted">
                      <Image
                        src={imagePreview}
                        alt="New image preview"
                        fill
                        style={{ objectFit: 'cover' }}
                        sizes="(max-width: 672px) 100vw, 672px"
                      />
                      <div className="absolute right-2 top-2 flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className={cn(ROUNDED, GHOST_FOCUS)}
                          onClick={() => fileInputRef.current?.click()}
                        >
                          Change
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className={cn(
                            ROUNDED,
                            GHOST_FOCUS,
                            'text-red-600 hover:bg-red-50 hover:text-red-700'
                          )}
                          onClick={() => {
                            form.setValue('imageFile', undefined as any, {
                              shouldDirty: true,
                              shouldValidate: true,
                            });
                            setImagePreview(null);
                            if (fileInputRef.current) fileInputRef.current.value = '';
                          }}
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  )}
                  <FormField
                    name="imageFile"
                    control={form.control}
                    render={({ field: { onChange, value, ...rest } }) => (
                      <FormControl>
                        <Input
                          type="file"
                          className="hidden"
                          accept={ACCEPTED_IMAGE_TYPES.join(',')}
                          {...rest}
                          ref={(e) => {
                            formFileInputRef(e);
                            (
                              fileInputRef as React.MutableRefObject<HTMLInputElement | null>
                            ).current = e;
                          }}
                          onChange={(e: ChangeEvent<HTMLInputElement>) =>
                            onChange(e.target.files?.[0])
                          }
                          disabled={isSubmitting}
                        />
                      </FormControl>
                    )}
                  />
                  <FormMessage>{form.formState.errors.imageFile?.message}</FormMessage>
                </FormItem>
              </>
            ) : (
              <>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-m">
                  <span className="font-semibold">Meet</span>
                  <FormField
                    name="frequency"
                    control={form.control}
                    render={({ field }) => (
                      <FormItem>
                        <Select
                          onValueChange={field.onChange}
                          value={field.value ?? undefined}
                          disabled={isSubmitting}
                        >
                          <FormControl>
                            <SelectTrigger
                              className={cn(
                                CONTROL_H,
                                ROUNDED,
                                'border-0 bg-transparent px-3 text-sm shadow-none hover:bg-muted/50'
                              )}
                            >
                              <SelectValue
                                placeholder={
                                  <span className="text-muted-foreground">
                                    frequency
                                  </span>
                                }
                              />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="daily">Daily</SelectItem>
                            <SelectItem value="weekly">Weekly</SelectItem>
                            <SelectItem value="monthly">Monthly</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {form.watch('frequency') !== 'daily' && (
                    <>
                      <span className="font-semibold">on</span>
                      <FormField
                        name="dayOfWeek"
                        control={form.control}
                        render={({ field }) => (
                          <FormItem>
                            <Select
                              onValueChange={field.onChange}
                              value={field.value ?? undefined}
                              disabled={isSubmitting}
                            >
                              <FormControl>
                                <SelectTrigger
                                  className={cn(
                                    CONTROL_H,
                                    ROUNDED,
                                    'border-0 bg-transparent px-3 text-sm shadow-none hover:bg-muted/50'
                                  )}
                                >
                                  <SelectValue
                                    placeholder={
                                      <span className="text-muted-foreground">
                                        day of week
                                      </span>
                                    }
                                  />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {[
                                  'monday',
                                  'tuesday',
                                  'wednesday',
                                  'thursday',
                                  'friday',
                                  'saturday',
                                  'sunday',
                                ].map((d) => (
                                  <SelectItem key={d} value={d}>
                                    {cap(d)}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </>
                  )}
                  <span className="font-semibold">at</span>
                  <FormField
                    name="suggestedTime"
                    control={form.control}
                    render={({ field }) => (
                      <FormItem>
                        <TimePicker
                          value={field.value ?? undefined}
                          onChange={field.onChange}
                          disabled={isSubmitting}
                          placeholder="Select time"
                          minuteStep={5}
                          className={cn(
                            CONTROL_H,
                            ROUNDED,
                            'text-sm text-muted-foreground'
                          )}
                        />
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <LocationChoice form={form} isSubmitting={isSubmitting} />

                <FormField
                  name="associatedWall"
                  control={form.control}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Wall Category</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value ?? undefined}
                        disabled={isSubmitting}
                      >
                        <FormControl>
                          <SelectTrigger
                            className={cn(CONTROL_H, CONTROL_TEXT, ROUNDED)}
                          >
                            <SelectValue placeholder="Select a wall category" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {wallCategories.map((category) => (
                            <SelectItem key={category.slug} value={category.slug}>
                              {category.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormItem>
                  <FormLabel>Add image</FormLabel>
                  {!imagePreview ? (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className={cn(
                        'mt-2 flex h-40 w-full items-center justify-center rounded-[12px] border border-dashed bg-transparent transition hover:bg-muted/40'
                      )}
                    >
                      <ImageIconLucide className="size-8" />
                    </button>
                  ) : (
                    <div className="relative mt-2 h-48 w-full overflow-hidden rounded-[12px] border bg-muted">
                      <Image
                        src={imagePreview}
                        alt="New image preview"
                        fill
                        style={{ objectFit: 'cover' }}
                        sizes="(max-width: 672px) 100vw, 672px"
                      />
                      <div className="absolute right-2 top-2 flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className={cn(ROUNDED, GHOST_FOCUS)}
                          onClick={() => fileInputRef.current?.click()}
                        >
                          Change
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className={cn(
                            ROUNDED,
                            GHOST_FOCUS,
                            'text-red-600 hover:bg-red-50 hover:text-red-700'
                          )}
                          onClick={() => {
                            form.setValue('imageFile', undefined as any, {
                              shouldDirty: true,
                              shouldValidate: true,
                            });
                            setImagePreview(null);
                            if (fileInputRef.current) fileInputRef.current.value = '';
                          }}
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  )}
                  <FormField
                    name="imageFile"
                    control={form.control}
                    render={({ field: { onChange, value, ...rest } }) => (
                      <FormControl>
                        <Input
                          type="file"
                          className="hidden"
                          accept={ACCEPTED_IMAGE_TYPES.join(',')}
                          {...rest}
                          ref={(e) => {
                            formFileInputRef(e);
                            (
                              fileInputRef as React.MutableRefObject<HTMLInputElement | null>
                            ).current = e;
                          }}
                          onChange={(e: ChangeEvent<HTMLInputElement>) =>
                            onChange(e.target.files?.[0])
                          }
                          disabled={isSubmitting}
                        />
                      </FormControl>
                    )}
                  />
                  <FormMessage>{form.formState.errors.imageFile?.message}</FormMessage>
                </FormItem>
              </>
            )}
          </CardContent>

          <CardFooter className="flex items-center justify-between border-t pt-4">
            <p className="flex items-center text-sm text-muted-foreground">
              <Lock className="mr-1.5 size-4" /> Groups are private.
            </p>
            <Button
              type="submit"
              disabled={isSubmitting}
              className={cn('rounded-[12px]', GHOST_FOCUS)}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" /> Creating...
                </>
              ) : (
                <>
                  <Send className="mr-2 size-4" /> Create
                </>
              )}
            </Button>
          </CardFooter>
        </form>
      </Form>
    </Card>
  );
};
