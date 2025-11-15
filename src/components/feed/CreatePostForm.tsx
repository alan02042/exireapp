// src/components/feed/CreatePostForm.tsx
'use client';

import React, {
  useState, useTransition, forwardRef, useImperativeHandle,
  useRef, useEffect,
  type ChangeEvent, type KeyboardEvent,
} from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { getAuth } from 'firebase/auth';
import { uploadImageToStorage } from '@/services/client-storage';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import {
  Form, FormControl, FormField, FormItem, FormMessage,
} from '@/components/ui/form';
import { Feather, Loader2, Image as ImageIcon, Tags, MapPin } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import type { UserProfile } from '@/types/user';
import type { Post } from '@/types/post';
import { postSchema, type PostInput } from '@/features/posts/schemas/post-schema';
import { parseMentions } from '@/lib/parseMentions';

const nowToTimestamp = () => {
  const ms = Date.now();
  return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1_000_000 };
};

// local normalization helpers
const safeString = (v?: string | null) => (typeof v === 'string' ? v : '');
const normalizeHandle = (h?: string | null) => safeString(h).replace(/^@+/, '').trim();

interface CreatePostFormProps {
  currentUser: UserProfile;
  defaultTags?: string[];
  onCreated?: (p: Post) => void;
  variant?: 'card' | 'modal';
  autoFocus?: boolean;
  associatedWall?: string;
}

export interface CreatePostFormHandles { submit: () => void; }

export const CreatePostForm = forwardRef<CreatePostFormHandles, CreatePostFormProps>(
  ({ currentUser, defaultTags, onCreated, variant = 'card', autoFocus = false, associatedWall }, ref) => {
    const { toast } = useToast();
    const [isPending, startTransition] = useTransition();
    const [imageFile, setImageFile] = useState<File | null>(null);
    const [tags, setTags] = useState<string[]>([]);
    const [tagInput, setTagInput] = useState('');
    const [showTagInputArea, setShowTagInputArea] = useState(false);
    const imageInputRef = useRef<HTMLInputElement>(null);
    const tagTextInputRef = useRef<HTMLInputElement>(null);
    const [isClientRender, setIsClientRender] = useState(false);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);

    useEffect(() => {
      setIsClientRender(true);
      if (defaultTags?.length) setTags(defaultTags);
    }, [defaultTags]);

    useEffect(() => {
      if (autoFocus && textareaRef.current) {
        const id = requestAnimationFrame(() => textareaRef.current?.focus());
        return () => cancelAnimationFrame(id);
      }
    }, [autoFocus]);

    // IMPORTANT: defaultValues must match PostInput (from postSchema)
    const form = useForm<PostInput>({
      resolver: zodResolver(postSchema),
      defaultValues: {
        content: '',
        tags: [],
        author: {
          name: currentUser?.name || '',
          uid: (currentUser as any)?.uid || (currentUser as any)?.id || '',
          avatarUrl: currentUser?.avatarUrl || null,
        },
        imageUrl: null,
        location: '',
        postToSpecificWall: false,
        selectedWallForPost: undefined,
      },
    });

    // Prefill wall when provided
    useEffect(() => {
      if (!associatedWall) return;
      if (!form.getValues('selectedWallForPost')) {
        form.setValue('postToSpecificWall', true, { shouldDirty: true });
        form.setValue('selectedWallForPost', associatedWall, { shouldDirty: true });
      }
      setTags((prev) => (prev.includes(associatedWall) ? prev : [...prev, associatedWall]));
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [associatedWall]);

    const trulyDisabled = isPending || !isClientRender;

    const handleMapPinClick = () => {
      toast({ title: 'Location Feature', description: 'Location functionality coming soon.' });
    };
    const handleImageUploadClick = () => imageInputRef.current?.click();
    const handleTagsIconClick = () => {
      setShowTagInputArea((v) => !v);
      if (!showTagInputArea) setTimeout(() => tagTextInputRef.current?.focus(), 0);
    };

    const onSubmit = (data: PostInput) => {
      startTransition(async () => {
        if (!currentUser) {
          toast({ variant: 'destructive', title: 'You must be logged in to post.' });
          return;
        }

        const trimmed = data.content.trim();
        if (!trimmed) return;

        let imageUrlFromUpload: string | undefined;
        if (imageFile) {
          try {
            imageUrlFromUpload = await uploadImageToStorage(imageFile, 'post-images');
          } catch {
            toast({ variant: 'destructive', title: 'Image upload failed' });
            return;
          }
        }

        // Normalize tags
        const finalTags = new Set(tags);
        if (data.postToSpecificWall && data.selectedWallForPost) {
          finalTags.add(data.selectedWallForPost);
        }
        const normalizedTags = Array.from(finalTags)
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean);
        const uniqueTags = Array.from(new Set(normalizedTags));

        try {
          // Include an ID token so the API can verify the caller
          const auth = getAuth();
          const idToken = await auth.currentUser?.getIdToken();

          // New API body: server derives authorId from token and hydrates author
          const res = await fetch('/api/posts/create', {
            method: 'POST',
            cache: 'no-store',
            headers: {
              'Content-Type': 'application/json',
              ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
            },
            body: JSON.stringify({
              content: trimmed,
              tags: uniqueTags,
              imageUrl: imageUrlFromUpload ?? null,
              location: data.location || null,
              wallSlug: data.postToSpecificWall ? data.selectedWallForPost ?? null : null,
            }),
          });

          const result = await res.json();

          if (res.ok && (result?.id || result?.success)) {
            const newId =
              (result.id as string | undefined) ??
              (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                ? crypto.randomUUID()
                : `p-${Date.now()}`);

            const viewerUid = (currentUser as any)?.uid ?? (currentUser as any)?.id ?? '';

            // Construct a Post aligned with the canonical client shape
            const newPost: Post = {
              id: newId,
              userId: viewerUid,
              content: trimmed,
              imageUrl: imageUrlFromUpload ?? null,
              videoUrl: null,
              linkUrl: null,
              tags: uniqueTags,
              location: data.location || null,
              wallSlug: data.postToSpecificWall ? data.selectedWallForPost ?? null : null,

              authorId: viewerUid,
              author: {
                uid: viewerUid,
                name: safeString(currentUser.name) || 'User',
                handle: normalizeHandle((currentUser as any).handle),
                avatarUrl: currentUser.avatarUrl ?? (currentUser as any).photoURL ?? null,
                photoURL: (currentUser as any).photoURL ?? null,
              },

              createdAt: nowToTimestamp(),
              updatedAt: nowToTimestamp(),

              likesCount: 0,
              commentsCount: 0,

              // Optional client-only conveniences you may support elsewhere:
              // viewerHasLiked: false,
              // comments: [],
            } as Post;

            onCreated?.(newPost);
            window.dispatchEvent(new CustomEvent('exire:post-created', { detail: newPost }));
            toast({ title: 'Post Created!' });

            // reset local state — keep wall prefill if provided
            form.reset({
              content: '',
              tags: [],
              author: {
                name: currentUser?.name || '',
                uid: (currentUser as any)?.uid || (currentUser as any)?.id || '',
                avatarUrl: currentUser?.avatarUrl || null,
              },
              imageUrl: null,
              location: '',
              postToSpecificWall: Boolean(associatedWall),
              selectedWallForPost: associatedWall ?? undefined,
            });
            setImageFile(null);
            setTags(associatedWall ? [associatedWall] : []);
            setTagInput('');
            setShowTagInputArea(false);
            if (imageInputRef.current) imageInputRef.current.value = '';
          } else {
            toast({
              variant: 'destructive',
              title: 'Failed to create post',
              description: result?.message || 'Something went wrong.',
            });
          }
        } catch {
          toast({
            variant: 'destructive',
            title: 'Failed to create post',
            description: 'Network error or server issue.',
          });
        }
      });
    };

    useImperativeHandle(ref, () => ({
      submit: () => form.handleSubmit(onSubmit as any)(),
    }));

    const content = form.watch('content');
    const preview = React.useMemo(() => (content ? parseMentions(content) : null), [content]);

    return (
      <Form {...(form as any)}>
        <form
          onSubmit={form.handleSubmit(onSubmit as any)}
          className={variant === 'modal' ? 'space-y-3' : 'space-y-1'}
        >
          {variant === 'card' && (
            <CardHeader>
              <CardTitle className="font-headline text-xl flex items-center">
                <Feather className="w-5 h-5 mr-2 text-primary" />
                <span>Share Your Adventure</span>
              </CardTitle>
            </CardHeader>
          )}

          <CardContent className={variant === 'modal' ? 'p-0' : ''}>
            <div className="space-y-2">
              <FormField
                control={form.control as any}
                name="content"
                render={({ field }) => (
                  <FormItem>
                    <FormControl>
                      <>
                        <Textarea
                          {...field}
                          ref={(el) => {
                            textareaRef.current = el;
                            field.ref(el);
                          }}
                          placeholder="What's on your mind?"
                          className="
                            resize-none
                            focus:outline-none
                            focus-visible:outline-none
                            focus-visible:ring-2
                            focus-visible:ring-primary
                            focus-visible:ring-offset-0
                          "
                          rows={variant === 'modal' ? 5 : 3}
                          disabled={trulyDisabled}
                        />
                        {preview && (
                          <div className="mt-1 text-sm text-muted-foreground">
                            <p className="font-semibold mb-1">Preview with Mentions:</p>
                            <div className="bg-muted rounded-md p-2 text-foreground whitespace-pre-wrap">
                              {preview}
                            </div>
                          </div>
                        )}
                      </>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={handleImageUploadClick}
                    disabled={trulyDisabled}
                    aria-label="Add image"
                  >
                    <ImageIcon className="h-5 w-5" />
                  </Button>
                  <Input
                    type="file"
                    accept="image/*"
                    ref={imageInputRef}
                    onChange={(e: ChangeEvent<HTMLInputElement>) =>
                      setImageFile(e.target.files?.[0] || null)
                    }
                    className="hidden"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={handleTagsIconClick}
                    disabled={trulyDisabled}
                    aria-label="Add tags"
                  >
                    <Tags className="h-5 w-5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={handleMapPinClick}
                    disabled={trulyDisabled}
                    aria-label="Add location"
                  >
                    <MapPin className="h-5 w-5" />
                  </Button>
                </div>

                <Button type="submit" disabled={trulyDisabled || !content?.trim()}>
                  {isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : 'Post'}
                </Button>
              </div>

              {showTagInputArea && (
                <div className="flex items-center gap-2">
                  <Input
                    ref={tagTextInputRef}
                    value={tagInput}
                    onChange={(e: ChangeEvent<HTMLInputElement>) => setTagInput(e.target.value)}
                    placeholder="Add a tag and press Enter"
                    className="h-9"
                    onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const v = tagInput.trim();
                        if (v && !tags.includes(v)) setTags((prev) => [...prev, v]);
                        setTagInput('');
                      }
                    }}
                  />
                  <div className="flex flex-wrap gap-2">
                    {tags.map((t) => (
                      <span
                        key={t}
                        className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"
                      >
                        #{t}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </form>
      </Form>
    );
  }
);

CreatePostForm.displayName = 'CreatePostForm';
