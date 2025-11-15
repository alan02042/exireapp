// src/components/squads/GroupChatInterface.tsx
"use client";

import { useState, useEffect, useRef, useTransition, type ChangeEvent } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { type UserProfile as LibUser } from '@/types/user';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ScrollArea } from '@/components/ui/scroll-area';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  Send,
  Paperclip,
  AlertTriangle,
  Image as ImageIconLucide,
  Users,
  Info,
  Repeat,
  CalendarDays,
  Clock,
  Tag,
  LogOut,
  Edit,
  Loader2,
  XCircle,
} from 'lucide-react';
import { format, formatDistanceToNow } from 'date-fns';
import { useToast } from "@/hooks/use-toast";
import { sendGroupMessage, type GroupMessage } from '@/services/chat-service';
import { getGroupMessagesListener } from '@/services/chat-service.client';
import { uploadGroupChatImage } from '@/services/storage-service';
import { ImageLightbox } from '../ui/ImageLightbox';
import { getGroupById } from '@/services/group-service.client';
import { type Group } from '@/types/group';
import { useAuth } from '@/lib/auth';
import { leaveGroup } from '@/services/group-service.client';
import { useRouter } from 'next/navigation';

interface GroupChatInterfaceProps {
  groupId: string;
}

/** Coerce Firestore Timestamp | Date | string into a Date (or null). */
function toJSDate(v: any): Date | null {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (typeof v?.toDate === 'function') return v.toDate();
  if (typeof v === 'string' || typeof v === 'number') {
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function GroupChatInterface({ groupId }: GroupChatInterfaceProps) {
  const { currentUser } = useAuth();
  const router = useRouter();
  const [group, setGroup] = useState<Group | null>(null);
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [isLoadingGroupDetails, setIsLoadingGroupDetails] = useState(true);
  const [isLoadingMessages, setIsLoadingMessages] = useState(true);
  const [isSending, startSendingTransition] = useTransition();
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();

  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);

  useEffect(() => {
    let unsubscribe: null | (() => void) = null;
    let cancelled = false;

    (async () => {
      setIsLoadingGroupDetails(true);
      const fetchedGroup = await getGroupById(groupId);
      if (cancelled) return;
      setGroup(fetchedGroup);
      setIsLoadingGroupDetails(false);

      if (fetchedGroup) {
        setIsLoadingMessages(true);
        unsubscribe = getGroupMessagesListener(groupId, (fetchedMessages) => {
          if (cancelled) return;
          setMessages(fetchedMessages);
          setIsLoadingMessages(false);
        });
      } else {
        setIsLoadingMessages(false);
      }
    })();

    return () => {
      cancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }, [groupId]);

  useEffect(() => {
    if (scrollAreaRef.current) {
      const scrollViewport = scrollAreaRef.current.querySelector('div[data-radix-scroll-area-viewport]');
      if (scrollViewport) {
        scrollViewport.scrollTop = scrollViewport.scrollHeight;
      }
    }
  }, [messages]);

  const handleImageFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      setSelectedImageFile(file);
      setImagePreviewUrl(URL.createObjectURL(file));
    }
  };

  const clearSelectedImage = () => {
    setSelectedImageFile(null);
    if (imagePreviewUrl) {
      URL.revokeObjectURL(imagePreviewUrl);
      setImagePreviewUrl(null);
    }
    if (imageInputRef.current) {
      imageInputRef.current.value = "";
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if ((!newMessage.trim() && !selectedImageFile) || !group || !currentUser) return;

    startSendingTransition(async () => {
      let uploadedImageUrl: string | undefined = undefined;
      if (selectedImageFile) {
        try {
          uploadedImageUrl = await uploadGroupChatImage(selectedImageFile, group.id);
        } catch (error) {
          console.error("Failed to upload image:", error);
          toast({ variant: "destructive", title: "Error", description: "Could not upload image." });
          return;
        }
      }

      try {
        const uid = (currentUser as any)?.uid ?? (currentUser as any)?.id;
        const name = (currentUser as any)?.name ?? (currentUser as any)?.displayName ?? 'You';
        const avatarUrl = (currentUser as any)?.avatarUrl ?? (currentUser as any)?.photoURL ?? '';

        // sendGroupMessage expects Pick<UserProfile, 'id' | 'name' | 'avatarUrl'>
        await sendGroupMessage(
          group.id,
          { id: uid, name, avatarUrl },
          newMessage.trim() || undefined,
          uploadedImageUrl
        );
        setNewMessage('');
        clearSelectedImage();
      } catch (error) {
        console.error("Failed to send message:", error);
        toast({ variant: "destructive", title: "Error", description: "Could not send message." });
      }
    });
  };

  if (isLoadingGroupDetails) {
    return (
      <div className="flex justify-center items-center h-full">
        <Loader2 className="h-8 w-8 animate-pulse text-primary" />
        <span className="ml-2">Loading group details...</span>
      </div>
    );
  }

  if (!group) {
    return (
      <div className="text-center py-12">
        <AlertTriangle className="mx-auto h-12 w-12 text-destructive mb-4" />
        <h2 className="text-2xl font-semibold font-headline mb-2">Group Not Found</h2>
        <p className="text-muted-foreground">The group chat for ID "{groupId}" could not be found.</p>
        <Button asChild className="mt-4">
          <Link href="/squads">View All Groups</Link>
        </Button>
      </div>
    );
  }

  const authId = (currentUser as any)?.uid ?? (currentUser as any)?.id;
  const isMember = !!authId && !!group.members?.includes(authId);

  if (!isMember) {
    return (
      <div className="text-center py-12">
        <AlertTriangle className="mx-auto h-12 w-12 text-destructive mb-4" />
        <h2 className="text-2xl font-semibold font-headline mb-2">Access Denied</h2>
        <p className="text-muted-foreground">You are not a member of this group.</p>
        <Button asChild className="mt-4">
          <Link href="/groups">View All Groups</Link>
        </Button>
      </div>
    );
  }

  const organizerForAvatar: Pick<LibUser, 'name' | 'avatarUrl' | 'id' | 'photoURL'> = {
    id: group.organizerId,
    name: group.organizerName,
    avatarUrl: '',
    photoURL: '',
  };

  const eventDateJS = toJSDate((group as any).eventDate);

  return (
    <>
      <div className="flex flex-row h-[calc(100vh-var(--header-height,4rem)-var(--footer-height,4rem)-2rem)] md:h-[calc(100vh-var(--header-height,4rem)-var(--footer-height,4rem)-4rem)] rounded-xl border shadow-lg bg-card overflow-hidden">
        {/* Details Column */}
        <div className="hidden md:flex md:w-80 lg:w-96 p-4 flex-col space-y-3 bg-background/50 overflow-y-auto border-r">
          {group.imageUrl ? (
            <div className="relative w-full h-40 rounded-md overflow-hidden shadow">
              <Image
                src={group.imageUrl}
                alt={group.name}
                fill
                style={{ objectFit: 'cover' }}
                sizes="(max-width: 768px) 100vw, 24rem"
                data-ai-hint="group event image"
              />
            </div>
          ) : (
            <div className="w-full h-40 rounded-md bg-muted flex items-center justify-center shadow">
              <Users className="w-16 h-16 text-muted-foreground" />
            </div>
          )}

          <div className="space-y-1">
            <h3 className="text-xl font-semibold font-headline">{group.name}</h3>
            <div className="flex flex-wrap gap-2">
              <Badge variant={group.isRecurring ? "secondary" : "outline"}>
                {group.isRecurring ? <Repeat className="mr-1.5 h-3 w-3" /> : <CalendarDays className="mr-1.5 h-3 w-3" />}
                {group.isRecurring ? 'Squad' : 'Venture'}
              </Badge>
              {group.activityType && (
                <Badge variant="outline">
                  <Tag className="mr-1.5 h-3 w-3" />
                  {group.activityType}
                </Badge>
              )}
            </div>
          </div>

          <Separator />

          {group.description && (
            <div className="space-y-1">
              <h4 className="text-sm font-medium text-muted-foreground flex items-center">
                <Info className="mr-2 h-4 w-4 text-primary" />
                About
              </h4>
              <p className="text-sm text-foreground leading-relaxed">{group.description}</p>
            </div>
          )}

          <div className="space-y-1">
            <h4 className="text-sm font-medium text-muted-foreground flex items-center">
              <UserAvatar user={organizerForAvatar} size="sm" className="mr-1.5" />
              Organized by
            </h4>
            <p className="text-sm text-foreground">{group.organizerName}</p>
          </div>

          <div className="space-y-1">
            <h4 className="text-sm font-medium text-muted-foreground flex items-center">
              <Users className="mr-2 h-4 w-4 text-primary" />
              Members
            </h4>
            <p className="text-sm text-foreground">
              {group.memberCount}
              {group.maxParticipants && ` / ${group.maxParticipants}`}
              {group.maxParticipants && group.memberCount >= group.maxParticipants && (
                <span className="text-destructive ml-1">(Full)</span>
              )}
            </p>
          </div>

          {!group.isRecurring && eventDateJS && (
            <>
              <Separator />
              <div className="space-y-1">
                <h4 className="text-sm font-medium text-muted-foreground flex items-center">
                  <CalendarDays className="mr-2 h-4 w-4 text-primary" />
                  Date
                </h4>
                <p className="text-sm text-foreground">
                  {format(eventDateJS, 'EEEE, MMMM d, yyyy')}
                </p>
              </div>
              {group.eventTime && (
                <div className="space-y-1">
                  <h4 className="text-sm font-medium text-muted-foreground flex items-center">
                    <Clock className="mr-2 h-4 w-4 text-primary" />
                    Time
                  </h4>
                  <p className="text-sm text-foreground">{group.eventTime}</p>
                </div>
              )}
            </>
          )}

          <Separator className="mt-auto" />

          <div className="pt-2 space-y-2">
            {group.organizerId === authId ? (
              <Button variant="outline" className="w-full" asChild>
                <Link href={`/manage/${group.id}/edit`}>
                  <Edit className="mr-2 h-4 w-4" /> Edit {group.isRecurring ? 'Squad' : 'Venture'}
                </Link>
              </Button>
            ) : (
              <Button
                variant="outline"
                className="w-full"
                onClick={async () => {
                  if (!authId) return;
                  try {
                    setGroup(prev => {
                      if (!prev) return prev;
                      const updatedMembers = prev.members?.filter(id => id !== authId) || [];
                      return {
                        ...prev,
                        members: updatedMembers,
                        memberCount: Math.max(0, (prev.memberCount || 1) - 1),
                      };
                    });

                    await leaveGroup(group.id, authId);

                    toast({
                      title: `You left ${group.name}`,
                      description: "You will no longer receive updates.",
                    });

                    router.push('/groups');
                  } catch (error) {
                    console.error("Error leaving group:", error);
                    toast({
                      variant: "destructive",
                      title: "Error",
                      description: "Could not leave the group.",
                    });
                  }
                }}
              >
                <LogOut className="mr-2 h-4 w-4" /> Leave {group.isRecurring ? 'Squad' : 'Venture'}
              </Button>
            )}
            {group.isPrivate && (
              <p className="text-xs text-muted-foreground text-center">
                This is a private {group.isRecurring ? 'squad' : 'venture'}.
              </p>
            )}
          </div>
        </div>

        {/* Chat Column */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <header className="p-4 border-b flex items-center justify-between shrink-0">
            <div>
              <h2 className="text-xl font-semibold font-headline">{group.name}</h2>
              <p className="text-xs text-muted-foreground">{group.memberCount} members</p>
            </div>
          </header>

          <ScrollArea className="flex-1 p-4" ref={scrollAreaRef}>
            {isLoadingMessages ? (
              <div className="flex justify-center items-center h-full">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
                <span className="ml-2">Loading messages...</span>
              </div>
            ) : messages.length === 0 ? (
              <div className="text-center text-muted-foreground py-10">
                No messages yet. Start the conversation!
              </div>
            ) : (
              <div className="space-y-4">
                {messages.map((message) => {
                  const fromMe = message.senderId === authId;
                  return (
                    <div key={message.id} className={`flex ${fromMe ? 'justify-end' : 'justify-start'}`}>
                      <div className={`flex items-end space-x-2 max-w-[75%] ${fromMe ? 'flex-row-reverse space-x-reverse' : ''}`}>
                        <UserAvatar
                          user={{
                            name: message.senderName,
                            avatarUrl: message.senderAvatarUrl || '',
                            // GroupMessage doesn't expose senderPhotoURL; mirror into photoURL if you need it
                            photoURL: message.senderAvatarUrl || '',
                          }}
                          size="sm"
                        />
                        <div className={`p-3 rounded-lg ${fromMe ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>
                          {!fromMe && <p className="text-xs font-semibold mb-0.5">{message.senderName}</p>}
                          {message.text && <p className="text-sm">{message.text}</p>}
                          {message.imageUrl && (
                            <div
                              className="mt-2 rounded-md max-w-xs h-auto aspect-video relative overflow-hidden cursor-pointer"
                              onClick={() => setLightboxImageUrl(message.imageUrl!)}
                            >
                              <Image
                                src={message.imageUrl}
                                alt="Shared media"
                                fill
                                sizes="(max-width: 400px) 100vw, 400px"
                                style={{ objectFit: 'cover' }}
                                data-ai-hint="shared media"
                              />
                            </div>
                          )}
                          <p className={`text-xs mt-1 ${fromMe ? 'text-primary-foreground/70' : 'text-muted-foreground/70'}`}>
                            {message.createdAt && 'toDate' in message.createdAt
                              ? formatDistanceToNow(message.createdAt.toDate(), { addSuffix: true })
                              : 'sending...'}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </ScrollArea>

          {imagePreviewUrl && (
            <div className="p-2 border-t flex items-center space-x-2 bg-muted/50">
              <div className="relative w-16 h-16 rounded-md overflow-hidden border">
                <Image src={imagePreviewUrl} alt="Selected image preview" fill style={{ objectFit: 'cover' }} />
              </div>
              <p className="text-sm text-muted-foreground truncate flex-1">{selectedImageFile?.name}</p>
              <Button variant="ghost" size="xs" onClick={clearSelectedImage} className="text-destructive hover:text-destructive/80">
                <XCircle className="h-5 w-5" />
                <span className="sr-only">Remove selected image</span>
              </Button>
            </div>
          )}

          <footer className="p-4 border-t shrink-0">
            <form onSubmit={handleSendMessage} className="flex items-center space-x-2">
              <Button variant="ghost" size="xs" type="button" disabled={isSending}>
                <Paperclip className="h-5 w-5" />
              </Button>
              <Input
                type="file"
                accept="image/*"
                ref={imageInputRef}
                onChange={handleImageFileChange}
                className="hidden"
                id="group-image-upload"
              />
              <Button
                variant="ghost"
                size="xs"
                type="button"
                disabled={isSending}
                onClick={() => imageInputRef.current?.click()}
              >
                <ImageIconLucide className="h-5 w-5" />
                <span className="sr-only">Upload Image</span>
              </Button>
              <Textarea
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                placeholder="Type a message..."
                className="flex-1 resize-none h-10 min-h-[2.5rem]"
                disabled={isSending}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
              />
              <Button type="submit" size="xs" disabled={isSending || (!newMessage.trim() && !selectedImageFile)}>
                {isSending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
                <span className="sr-only">Send message</span>
              </Button>
            </form>
          </footer>
        </div>
      </div>

      {lightboxImageUrl && (
        <ImageLightbox imageUrl={lightboxImageUrl} onClose={() => setLightboxImageUrl(null)} />
      )}
    </>
  );
}
