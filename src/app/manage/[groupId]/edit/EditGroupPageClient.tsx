// src/app/manage/[groupId]/edit/EditGroupPageClient.tsx
/* eslint-disable tailwindcss/classnames-order */
'use client';

import { useState, useEffect, useRef, type ChangeEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useForm, type SubmitHandler } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Form, FormControl, FormField, FormItem, FormMessage, FormLabel } from '@/components/ui/form';
import { Label } from '@/components/ui/label';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { Separator } from '@/components/ui/separator';
import {
  CalendarIcon,
  Users,
  Send,
  Edit,
  Loader2,
  AlertTriangle,
  UserPlus,
  UserX,
  Trash2,
  Crown,
  Image as ImageIconLucide,
} from 'lucide-react';
import { format } from 'date-fns';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import AppLayout from '@/components/layout/AppLayout';
import { Group } from '@/types/group';
import { UserProfile as LibUser } from '@/types/user';
import { WallCategory } from '@/types/wall';
import Image from 'next/image';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { JoinRequestsPanel } from '@/features/groups/components/JoinRequestsPanel';
import { useAuth } from '@/lib/auth';
import { getAuth } from 'firebase/auth';

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

const groupFormSchema = z
  .object({
    name: z.string().min(3, 'Name must be at least 3 characters.').max(50, 'Name is too long.'),
    description: z
      .string()
      .min(10, 'Description must be at least 10 characters.')
      .max(200, 'Description is too long.'),
    activityType: z.string().min(1, 'Activity type is required.'),
    associatedWall: z.string().min(1, 'Wall category is required.'),
    location: z.string().min(1, 'Location is required.').max(100, 'Location name is too long.'),
    city: z.string().optional(),
    state: z.string().optional(),
    maxParticipants: z.coerce
      .number({ invalid_type_error: 'Must be a number.' })
      .int('Must be a whole number.')
      .min(1, 'Group must have at least 1 participant (the organizer).'),
    isRecurring: z.boolean().default(false),
    eventDate: z.date().optional(),
    eventTime: z
      .string()
      .regex(
        /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]( ?(AM|PM|am|pm))?$/,
        'Invalid time format. Use HH:MM or HH:MM AM/PM.'
      )
      .optional()
      .or(z.literal('')),
    imageFile: z
      .instanceof(File)
      .refine((file) => file.size <= MAX_FILE_SIZE, 'Max file size is 5MB.')
      .refine(
        (file) => ACCEPTED_IMAGE_TYPES.includes(file.type),
        'Only .jpg, .jpeg, .png and .webp formats are supported.'
      )
      .optional(),
  })
  .refine((data) => data.isRecurring || !!data.eventDate, {
    message: 'Event date is required for non-recurring events.',
    path: ['eventDate'],
  })
  .refine((data) => data.isRecurring || (!!data.eventTime && data.eventTime.trim() !== ''), {
    message: 'Event time is required for non-recurring events.',
    path: ['eventTime'],
  });

type GroupFormValues = z.infer<typeof groupFormSchema>;
type MemberDisplay = Pick<LibUser, 'id' | 'name' | 'avatarUrl' | 'photoURL'>;

export default function EditGroupPageClient({ groupId }: { groupId: string }) {
  const router = useRouter();
  const { currentUser } = useAuth();

  const [group, setGroup] = useState<Group | null>(null);
  const [wallCategories, setWallCategories] = useState<WallCategory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  const [currentMembers, setCurrentMembers] = useState<MemberDisplay[]>([]);
  const [memberCountDisplay, setMemberCountDisplay] = useState(0);
  const [newMemberInput, setNewMemberInput] = useState('');
  const [selectedNewHost, setSelectedNewHost] = useState<string | null>(null);
  const [isTransferring, setIsTransferring] = useState(false);

  const form = useForm<GroupFormValues>({
    resolver: zodResolver(groupFormSchema),
    defaultValues: {
      name: '',
      description: '',
      activityType: '',
      associatedWall: undefined,
      location: '',
      maxParticipants: undefined,
      isRecurring: false,
      eventDate: undefined,
      eventTime: '',
      imageFile: undefined,
    },
  });

  const selectedFile = form.watch('imageFile');
  const maxParticipantsValue = form.watch('maxParticipants');

  useEffect(() => {
    const fetchData = async () => {
      if (groupId) {
        setIsLoading(true);

        // Fetch group data
        const groupRes = await fetch(`/api/squads/${groupId}`);
        const groupData: Group | null = groupRes.ok ? await groupRes.json() : null;

        // Fetch categories data
        const categoriesRes = await fetch('/api/walls/categories');
        const categoriesData: WallCategory[] = categoriesRes.ok ? await categoriesRes.json() : [];

        if (groupData) {
          setGroup(groupData);
          setWallCategories(categoriesData);

          // Fetch member profiles
          const memberProfiles = await Promise.all(
            (groupData.members ?? []).map(async (id) => {
              const userRes = await fetch(`/api/users/${id}`);
              return userRes.ok ? await userRes.json() : null;
            })
          );
          setCurrentMembers(
            memberProfiles.filter((p): p is LibUser => p !== null) as MemberDisplay[]
          );

          // Coerce Firestore Timestamp | Date | string → Date | undefined
          const rawDate: any = (groupData as any).eventDate ?? undefined;
          const eventDateValue: Date | undefined = rawDate
            ? rawDate instanceof Date
              ? rawDate
              : typeof rawDate?.toDate === 'function'
                ? rawDate.toDate()
                : typeof rawDate === 'string'
                  ? new Date(rawDate)
                  : undefined
            : undefined;

          form.reset({
            name: groupData.name,
            description: groupData.description,
            activityType: groupData.activityType || '',
            associatedWall: groupData.associatedWall || '',
            city: groupData.city || '',
            state: groupData.state || '',
            maxParticipants: groupData.maxParticipants,
            isRecurring: groupData.isRecurring,
            eventDate: eventDateValue,
            eventTime: groupData.eventTime || '',
            imageFile: undefined,
          });

          if (groupData.imageUrl) {
            setImagePreview(groupData.imageUrl);
          }
          setMemberCountDisplay((groupData.members ?? []).length);
        } else {
          toast({
            variant: 'destructive',
            title: 'Error',
            description: 'Group not found.',
          });
          router.push('/manage');
        }
        setIsLoading(false);
      }
    };
    fetchData();
  }, [groupId, form, router, toast]);

  useEffect(() => {
    let objectUrl: string | null = null;
    if (selectedFile) {
      objectUrl = URL.createObjectURL(selectedFile);
      setImagePreview(objectUrl);
    } else if (group?.imageUrl && !selectedFile) {
      setImagePreview(group.imageUrl);
    } else {
      setImagePreview(null);
    }

    return () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [selectedFile, group?.imageUrl]);

  const handleAddMember = async () => {
    const memberIdToAdd = newMemberInput.trim().replace(/^@/, '');
    if (!memberIdToAdd || !group) return;

    if (maxParticipantsValue && memberCountDisplay >= maxParticipantsValue) {
      toast({ variant: 'destructive', title: 'Group Full' });
      return;
    }

    if (
      currentMembers.find(
        (member) => member.id.toLowerCase() === memberIdToAdd.toLowerCase()
      )
    ) {
      toast({ variant: 'destructive', title: 'Member Already Exists' });
      return;
    }

    const addMemberRes = await fetch(`/api/squads/${group.id}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'add', memberId: memberIdToAdd }),
    });
    const result = await addMemberRes.json();

    if (result.success) {
      const userRes = await fetch(`/api/users/${memberIdToAdd}`);
      const newMemberProfile: LibUser | null = userRes.ok ? await userRes.json() : null;

      if (newMemberProfile) {
        setCurrentMembers((prev) => [...prev, newMemberProfile as MemberDisplay]);
        setMemberCountDisplay((prev) => prev + 1);
        setNewMemberInput('');
        toast({
          title: 'Member Added',
          description: `${newMemberProfile.name} has been added.`,
        });
      }
    } else {
      toast({ variant: 'destructive', title: 'Error', description: result.message });
    }
  };

  const handleRemoveMember = async (memberIdToRemove: string) => {
    if (!group || group.organizerId === memberIdToRemove) {
      toast({ variant: 'destructive', title: 'Cannot Remove Organizer' });
      return;
    }
    const removeMemberRes = await fetch(`/api/squads/${group.id}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'remove', memberId: memberIdToRemove }),
    });
    const result = await removeMemberRes.json();

    if (result.success) {
      const memberBeingRemoved = currentMembers.find((m) => m.id === memberIdToRemove);
      setCurrentMembers((prev) => prev.filter((member) => member.id !== memberIdToRemove));
      setMemberCountDisplay((prev) => Math.max(0, prev - 1));
      toast({
        title: 'Member Removed',
        description: `${memberBeingRemoved?.name || 'The member'} has been removed.`,
      });
    } else {
      toast({ variant: 'destructive', title: 'Error', description: result.message });
    }
  };

  const handleTransferOwnership = async () => {
    if (!selectedNewHost || !group || !currentUser) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'No new host selected.',
      });
      return;
    }
    setIsTransferring(true);
    const transferRes = await fetch(`/api/squads/${group.id}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'transfer_host', memberId: selectedNewHost }),
    });
    const result = await transferRes.json();

    if (result.success) {
      toast({ title: 'Ownership Transferred', description: result.message });
      router.push('/manage');
    } else {
      toast({
        variant: 'destructive',
        title: 'Transfer Failed',
        description: result.message,
      });
    }
    setIsTransferring(false);
  };

  const onSubmit: SubmitHandler<GroupFormValues> = async (data) => {
    if (!group) return;
    setIsSubmitting(true);

    const response = await fetch(`/api/squads/${group.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...data,
        eventDate: data.eventDate ? data.eventDate.toISOString() : undefined,
      }),
    });

    const result = await response.json();

    if (result.success) {
      toast({
        title: `${group.isRecurring ? 'Squad' : 'Venture'} Updated!`,
        description: `"${data.name}" has been updated.`,
      });
      router.push('/manage');
    } else {
      toast({
        variant: 'destructive',
        title: 'Update Failed',
        description: result.message,
      });
    }
    setIsSubmitting(false);
  };

  if (isLoading) {
    return (
      <AppLayout>
        <div className="container mx-auto px-4 py-8 text-center">
          <Loader2 className="mx-auto mb-2 size-8 animate-spin text-primary" />
          <p>Loading group details...</p>
        </div>
      </AppLayout>
    );
  }

  if (!group) {
    return (
      <AppLayout>
        <div className="container mx-auto px-4 py-8 text-center">
          <AlertTriangle className="mx-auto mb-2 size-6 text-destructive" />
          <p>Could not load group details.</p>
          <Button onClick={() => router.push('/manage')} className="mt-4">
            Back to Manage
          </Button>
        </div>
      </AppLayout>
    );
  }

  const formType = group.isRecurring ? 'Squad' : 'Venture';
  const otherMembers = currentMembers.filter(
    (m) => m.id !== ((currentUser as any)?.id ?? currentUser?.uid)
  );

  return (
    <AppLayout>
      <div className="container mx-auto max-w-2xl px-4 py-8">
        <Card className="rounded-xl shadow-lg">
          <CardHeader>
            <CardTitle className="flex items-center text-xl font-headline">
              <Edit className="mr-2 size-6 text-primary" /> Edit {formType}: {group.name}
            </CardTitle>
          </CardHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)}>
              <CardContent className="space-y-6">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Name</FormLabel>
                      <FormControl>
                        <Input placeholder="My Awesome Squad/Venture" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Description</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder="Tell us about your squad or venture..."
                          className="min-h-[120px]"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="activityType"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Activity Type</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select an activity type" />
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

                <FormField
                  control={form.control}
                  name="associatedWall"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Associated Wall Category</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger>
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

                <FormField
                  control={form.control}
                  name="location"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Location</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g., Downtown, Calgary" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="maxParticipants"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Max Participants (0 for unlimited)</FormLabel>
                      <FormControl>
                        <Input
                          type="number"
                          placeholder="e.g., 10"
                          {...field}
                          onChange={(e: ChangeEvent<HTMLInputElement>) =>
                            field.onChange(parseInt(e.target.value) || 0)
                          }
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {!group?.isRecurring && (
                  <>
                    <FormField
                      control={form.control}
                      name="eventDate"
                      render={({ field }) => (
                        <FormItem className="flex flex-col">
                          <FormLabel>Event Date</FormLabel>
                          <Popover>
                            <PopoverTrigger asChild>
                              <FormControl>
                                <Button
                                  variant="outline"
                                  className={cn(
                                    'w-full pl-3 text-left font-normal',
                                    !field.value && 'text-muted-foreground'
                                  )}
                                >
                                  {field.value instanceof Date &&
                                  !Number.isNaN(field.value.getTime()) ? (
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
                                initialFocus
                              />
                            </PopoverContent>
                          </Popover>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="eventTime"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Event Time (HH:MM AM/PM)</FormLabel>
                          <FormControl>
                            <Input placeholder="e.g., 07:00 PM" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </>
                )}

                <FormItem>
                  <FormLabel>Group Image</FormLabel>
                  <FormControl>
                    <button
                      type="button"
                      className="relative flex h-48 w-full items-center justify-center rounded-lg border-2 border-dashed cursor-pointer transition-colors hover:border-primary"
                      onClick={() => fileInputRef.current?.click()}
                      aria-label="Upload group image"
                    >
                      {imagePreview ? (
                        <Image
                          src={imagePreview}
                          alt="Group Preview"
                          fill
                          sizes="(max-width: 768px) 100vw, 600px"
                          style={{ objectFit: 'cover' }}
                          className="rounded-lg"
                        />
                      ) : (
                        <div className="flex flex-col items-center text-muted-foreground">
                          <ImageIconLucide className="size-12" />
                          <p>Upload Image</p>
                        </div>
                      )}
                      <Input
                        type="file"
                        accept={ACCEPTED_IMAGE_TYPES.join(',')}
                        ref={fileInputRef}
                        onChange={(e: ChangeEvent<HTMLInputElement>) =>
                          form.setValue('imageFile', e.target.files?.[0])
                        }
                        className="hidden"
                      />
                    </button>
                  </FormControl>
                  <FormMessage>
                    {form.formState.errors.imageFile?.message as string}
                  </FormMessage>
                </FormItem>
              </CardContent>
              <CardFooter className="flex items-center justify-between border-t pt-4">
                <Button type="button" variant="outline" onClick={() => router.back()}>
                  Cancel
                </Button>
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? (
                    <>
                      <Loader2 className="mr-2 size-4 animate-spin" />
                      Updating...
                    </>
                  ) : (
                    <>
                      <Send className="mr-2 size-4" />
                      Update {formType}
                    </>
                  )}
                </Button>
              </CardFooter>
            </form>
          </Form>
        </Card>

        {group.isRecurring && <JoinRequestsPanel group={group} />}

        <Card className="mt-8 rounded-xl shadow-lg">
          <CardHeader>
            <CardTitle className="flex items-center text-xl font-headline">
              <Users className="mr-2 size-6 text-primary" /> Manage Members (
              {memberCountDisplay} / {maxParticipantsValue || 'Unlimited'})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div>
                <Label htmlFor="add-member-input">Add Member by User ID</Label>
                <div className="mt-1 flex items-center space-x-2">
                  <Input
                    id="add-member-input"
                    placeholder="@username"
                    value={newMemberInput}
                    onChange={(e: ChangeEvent<HTMLInputElement>) =>
                      setNewMemberInput(e.target.value)
                    }
                  />
                  <Button onClick={handleAddMember}>
                    <UserPlus className="mr-2 size-4" /> Add
                  </Button>
                </div>
              </div>

              <Separator />

              <div className="space-y-2">
                <h4 className="font-semibold">Current Members</h4>
                {currentMembers.map((member) => (
                  <div
                    key={member.id}
                    className="flex items-center justify-between rounded-md p-2 hover:bg-muted"
                  >
                    <div className="flex items-center">
                      <UserAvatar user={member} size="md" className="mr-3" />
                      <div>
                        <p className="font-semibold">{member.name}</p>
                        <p className="text-xs text-muted-foreground">@{member.id}</p>
                      </div>
                    </div>
                    {group.organizerId === member.id ? (
                      <span className="rounded-full bg-amber-100 px-2 py-1 text-xs font-bold text-amber-600">
                        HOST
                      </span>
                    ) : (
                      <Button
                        variant="ghost"
                        size="xs"
                        className="size-8 rounded-full p-0"
                        onClick={() => handleRemoveMember(member.id)}
                        aria-label="Remove member"
                      >
                        <UserX className="size-4 text-destructive" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="mt-8 rounded-xl border-destructive shadow-lg">
          <CardHeader>
            <CardTitle className="flex items-center text-xl font-headline text-destructive">
              <AlertTriangle className="mr-2 size-6" /> Danger Zone
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label htmlFor="transfer-ownership-select" className="font-semibold">
                Transfer Ownership
              </Label>
              <p className="mb-2 text-sm text-muted-foreground">
                Appoint another member as the new host. This action is irreversible.
              </p>
              <div className="flex items-center space-x-2">
                <Select onValueChange={setSelectedNewHost} value={selectedNewHost ?? ''}>
                  <SelectTrigger
                    id="transfer-ownership-select"
                    disabled={otherMembers.length === 0}
                  >
                    <SelectValue placeholder="Select a new host..." />
                  </SelectTrigger>
                  <SelectContent>
                    {otherMembers.map((member) => (
                      <SelectItem key={member.id} value={member.id}>
                        <div className="flex items-center">
                          <UserAvatar user={member} size="sm" className="mr-2" />
                          {member.name}
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="destructive" disabled={!selectedNewHost || isTransferring}>
                      <Crown className="mr-2 size-4" /> Transfer
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This will transfer ownership of the {formType.toLowerCase()} to{' '}
                        {currentMembers.find((m) => m.id === selectedNewHost)?.name ||
                          'the selected member'}
                        . You will lose all host privileges. This action cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={handleTransferOwnership}
                        disabled={isTransferring}
                      >
                        {isTransferring ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          'Confirm Transfer'
                        )}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>

            <Separator />

            <div>
              <h4 className="font-semibold">Delete {formType}</h4>
              <p className="mb-2 text-sm text-muted-foreground">
                Permanently delete this {formType.toLowerCase()} and all of its data. This action is
                irreversible.
              </p>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="destructive" className="w-full">
                    <Trash2 className="mr-2 size-4" /> Delete this {formType}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Confirm Deletion</AlertDialogTitle>
                    <AlertDialogDescription>
                      Are you sure you want to permanently delete &quot;{group.name}&quot;? All
                      associated data, including chat history, will be removed. This cannot be
                      undone.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={async () => {
                        try {
                          const auth = getAuth();
                          const u = auth.currentUser;
                          if (!u) {
                            toast({
                              variant: 'destructive',
                              title: 'Not signed in',
                              description: 'Please sign in again and retry.',
                            });
                            return;
                          }
                          const idToken = await u.getIdToken();

                          const res = await fetch(`/api/squads/${group.id}`, {
                            method: 'DELETE',
                            headers: {
                              Authorization: `Bearer ${idToken}`,
                            },
                          });

                          const result = await res.json();

                          if (!res.ok || !result.success) {
                            toast({
                              title: 'Delete Failed',
                              description:
                                result.message || 'Unable to delete this group.',
                              variant: 'destructive',
                            });
                            return;
                          }

                          toast({
                            title: 'Group Deleted',
                            description: `"${group.name}" has been removed.`,
                          });

                          router.push('/manage');
                        } catch (error) {
                          console.error('Failed to delete group:', error);
                          toast({
                            variant: 'destructive',
                            title: 'Error',
                            description: 'Could not delete the group.',
                          });
                        }
                      }}
                    >
                      Yes, Delete Permanently
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </CardContent>
        </Card>
      </div>
    </AppLayout>
  );
}
