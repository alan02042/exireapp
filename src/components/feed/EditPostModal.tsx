// src/components/feed/EditPostModal.tsx
'use client';

import React, { useState, useEffect, useRef, ChangeEvent } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { getAuth } from 'firebase/auth';
import { Edit, Save, Image as ImageIcon, X } from 'lucide-react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogClose
} from '@/components/ui/dialog';
import { Form, FormField, FormItem, FormControl, FormMessage } from '@/components/ui/form';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { useOptimisticUpdate } from '@/hooks/use-optimistic-update';
import { editPostSchema, type EditPostFormValues } from '@/features/posts/schemas/edit-post-schema';
import { uploadImage } from '@/services/storage-service';
import { moderateText } from '@/services/content-service';
import type { Post } from '@/types/post';
import Image from 'next/image';

interface EditPostModalProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  post: Post;
  onPostUpdated: (updatedPost: Post) => void;
}

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

export function EditPostModal({ isOpen, onOpenChange, post, onPostUpdated }: EditPostModalProps) {
  const { toast } = useToast();
  const imageInputRef = useRef<HTMLInputElement>(null);
  const prevBlobUrlRef = useRef<string | null>(null);

  const [imageFile, setImageFile] = useState<File | null>(null);
  const [currentImageUrl, setCurrentImageUrl] = useState<string | null>(post.imageUrl ?? null);
  const [isUploading, setIsUploading] = useState(false);
  const { optimisticUpdate } = useOptimisticUpdate();

  const titleId = React.useId();

  const form = useForm<EditPostFormValues>({
    resolver: zodResolver(editPostSchema),
    defaultValues: {
      content: post.content,
      location: post.location ?? '',
    },
  });

  // Reset when opened with a new post / toggled open
  useEffect(() => {
    if (isOpen) {
      form.reset({ content: post.content, location: post.location ?? '' });
      setImageFile(null);
      setCurrentImageUrl(post.imageUrl ?? null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, post.id]);

  // Revoke previous blob URL when we swap previews or unmount
  useEffect(() => {
    return () => {
      if (prevBlobUrlRef.current) {
        URL.revokeObjectURL(prevBlobUrlRef.current);
        prevBlobUrlRef.current = null;
      }
    };
  }, []);

  const handleImageFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_FILE_SIZE) {
      toast({ variant: 'destructive', title: 'Image too large', description: 'Max 5MB.' });
      return;
    }
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      toast({ variant: 'destructive', title: 'Unsupported file type' });
      return;
    }

    const blobUrl = URL.createObjectURL(file);
    if (prevBlobUrlRef.current) URL.revokeObjectURL(prevBlobUrlRef.current);
    prevBlobUrlRef.current = blobUrl;

    setImageFile(file);
    setCurrentImageUrl(blobUrl);
  };

  const removeImage = () => {
    setImageFile(null);
    // if preview was a blob, revoke it
    if (currentImageUrl?.startsWith('blob:')) URL.revokeObjectURL(currentImageUrl);
    setCurrentImageUrl(null);
    if (imageInputRef.current) imageInputRef.current.value = '';
  };

  const handleSubmit = form.handleSubmit(async (data) => {
    await optimisticUpdate(
      () => {}, // no separate optimistic mutate; we finalize after server confirms
      async () => {
        // Client-side moderation for UX; server must also enforce
        if (data.content !== post.content) {
          const moderation = await moderateText(data.content);
          if (!moderation.isSafe) throw new Error('Inappropriate content');
        }

        let imageUrl = currentImageUrl;

        if (imageFile) {
          setIsUploading(true);
          try {
            const arrayBuffer = await imageFile.arrayBuffer();
            const fileData = Array.from(new Uint8Array(arrayBuffer));

            const uploadedUrl = await uploadImage({
              fileData: arrayBuffer,                                      // ✅ pass ArrayBuffer
              fileName: imageFile.name,
              contentType: imageFile.type,
              destinationPath: `posts/${post.id}`,
            });

            imageUrl = uploadedUrl;
          } finally {
            setIsUploading(false);
          }
        }

        const auth = getAuth();
        const idToken = await auth.currentUser?.getIdToken();
        if (!idToken) throw new Error('Not authenticated');

        const res = await fetch(`/api/posts/${post.id}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            content: data.content,
            location: data.location,
            imageUrl: imageUrl ?? null, // allow clearing image
          }),
        });

        if (!res.ok) {
          let message = 'Failed to update post.';
          try {
            const j = await res.json();
            if (typeof j?.message === 'string') message = j.message;
          } catch {}
          throw new Error(message);
        }

        const updatedPost: Post = {
          ...post,
          content: data.content,
          location: data.location,
          imageUrl: imageUrl ?? null,
        };

        onPostUpdated(updatedPost);
        onOpenChange(false);
        return updatedPost;
      },
      () => {}, // rollback
      { successMessage: 'Post updated!', errorMessage: 'Failed to update post.' }
    );
  });

  // Disable save if nothing changed
  const watched = form.watch();
  const contentDirty = watched.content !== post.content;
  const locationDirty = (watched.location ?? '') !== (post.location ?? '');
  const imageDirty = (currentImageUrl ?? null) !== (post.imageUrl ?? null);
  const isSubmitting = form.formState.isSubmitting || isUploading;
  const disableSave = isSubmitting || !(contentDirty || locationDirty || imageDirty);

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} aria-labelledby={titleId}>
        <DialogHeader>
          <DialogTitle id={titleId} className="flex items-center">
            <Edit className="mr-2 size-5 text-primary" />
            Edit Your Adventure
          </DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={handleSubmit} className="space-y-4">
            <FormField
              name="content"
              control={form.control}
              render={({ field }) => (
                <FormItem>
                  <FormControl>
                    <Textarea
                      disabled={isSubmitting}
                      placeholder="Edit your post..."
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              name="location"
              control={form.control}
              render={({ field }) => (
                <FormItem>
                  <FormControl>
                    <Textarea
                      disabled={isSubmitting}
                      placeholder="Add a location..."
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {currentImageUrl && (
              <div className="relative w-full max-h-60 overflow-hidden rounded-md border">
                {/* Use plain img for blob previews to avoid Next/Image domain issues */}
                <Image src={currentImageUrl} alt="Post" className="object-cover w-full" />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="absolute top-2 right-2"
                  onClick={removeImage}
                  disabled={isSubmitting}
                  title="Remove image"
                >
                  <X className="size-4 mr-1" />
                  Remove
                </Button>
              </div>
            )}

            <div className="flex gap-2">
              <input
                ref={imageInputRef}
                type="file"
                accept={ACCEPTED_IMAGE_TYPES.join(',')}
                onChange={handleImageFileChange}
                className="hidden"
              />
              <Button
                type="button"
                variant="secondary"
                onClick={() => imageInputRef.current?.click()}
                disabled={isSubmitting}
              >
                <ImageIcon className="size-4 mr-2" />
                {currentImageUrl ? 'Replace Image' : 'Add Image'}
              </Button>
            </div>

            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={isSubmitting}>
                  Cancel
                </Button>
              </DialogClose>
              <Button type="submit" disabled={disableSave}>
                <Save className="size-4 mr-2" />
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
