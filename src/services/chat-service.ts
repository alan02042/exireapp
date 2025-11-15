// src/services/chat-service.ts
'use server';

import { ensureAdminReady, getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import type { UserProfile } from '@/types/user';
import type { ChatMessage, DirectMessageChat } from '@/types/chat';

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────
export interface GroupMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl?: string | null;
  text?: string;
  imageUrl?: string;
  createdAt: Timestamp | FieldValue;
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────
function dmChatIdFor(u1: string, u2: string) {
  return [u1, u2].sort().join('-');
}

// ─────────────────────────────────────────────
// Direct (one-to-one) chat
// ─────────────────────────────────────────────

/** Ensures a DM chat exists for two users and returns its chatId. */
export async function createDirectMessageChat(userId1: string, userId2: string): Promise<string> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const chatId = dmChatIdFor(userId1, userId2);
  const chatRef = adminDb.collection('chats').doc(chatId);
  const snap = await chatRef.get();

  if (!snap.exists) {
    await chatRef.set(
      {
        participantIds: [userId1, userId2],
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        lastMessage: null,
        lastMessageAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }

  return chatId;
}

/** Sends a message to an existing DM chat by chatId. */
export async function sendDirectMessage(
  chatId: string,
  senderId: string,
  text: string,
): Promise<ChatMessage> {
  if (!text.trim()) throw new Error('Cannot send empty message.');

  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const msgRef = adminDb.collection('chats').doc(chatId).collection('messages').doc();
  const messageData = {
    chatId,
    senderId,
    text,
    createdAt: FieldValue.serverTimestamp(),
  };

  await msgRef.set(messageData);

  // Update chat metadata
  const chatRef = adminDb.collection('chats').doc(chatId);
  await chatRef.set(
    {
      updatedAt: FieldValue.serverTimestamp(),
      lastMessageAt: FieldValue.serverTimestamp(),
      lastMessage: {
        id: msgRef.id,
        ...messageData,
      },
    },
    { merge: true },
  );

  // Note: this returns a placeholder Timestamp; consumers should rely on reads for exact server time.
  return {
    id: msgRef.id,
    chatId,
    senderId,
    text,
    createdAt: Timestamp.now(),
  } as unknown as ChatMessage;
}

/** Fetches all messages for a chat in ascending order. */
export async function getMessages(chatId: string): Promise<ChatMessage[]> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const messagesRef = adminDb.collection('chats').doc(chatId).collection('messages');
  const q = messagesRef.orderBy('createdAt', 'asc');
  const snapshot = await q.get();

  return snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      chatId: data.chatId ?? chatId,
      senderId: data.senderId,
      text: data.text,
      createdAt: data.createdAt as Timestamp,
      updatedAt: data.updatedAt as Timestamp | undefined,
      readBy: (data.readBy as string[] | undefined) ?? undefined,
      attachments: data.attachments ?? undefined,
    } as ChatMessage;
  });
}

/** Convenience: get all messages between two users (derives chatId). */
export async function getMessagesBetweenUsers(
  userA: string,
  userB: string,
): Promise<ChatMessage[]> {
  const chatId = dmChatIdFor(userA, userB);
  return getMessages(chatId);
}

// ─────────────────────────────────────────────
// Group chat
// ─────────────────────────────────────────────

export async function sendGroupMessage(
  groupId: string,
  sender: Pick<UserProfile, 'id' | 'name' | 'avatarUrl'>,
  text?: string,
  imageUrl?: string,
): Promise<GroupMessage | null> {
  try {
    if (!text && !imageUrl) return null;

    await ensureAdminReady();
    const { adminDb } = getFirebaseAdmin();

    const groupMessagesRef = adminDb.collection('groups').doc(groupId).collection('messages');

    const messageData: Omit<GroupMessage, 'id'> = {
      senderId: sender.id,
      senderName: sender.name,
      senderAvatarUrl: sender.avatarUrl ?? null,
      text,
      imageUrl,
      createdAt: FieldValue.serverTimestamp(),
    };

    const docRef = await groupMessagesRef.add(messageData);
    return { id: docRef.id, ...messageData };
  } catch (error) {
    console.error('Error sending group message:', error);
    return null;
  }
}

/** Lists DM chats for a user (metadata only). */
export async function getDirectChatsForUser(
  userId: string,
): Promise<Array<Pick<DirectMessageChat, 'id' | 'participantIds' | 'createdAt' | 'updatedAt'>>> {
  await ensureAdminReady();
  const { adminDb } = getFirebaseAdmin();

  const chatsRef = adminDb.collection('chats');
  const q = chatsRef
    .where('participantIds', 'array-contains', userId)
    .orderBy('lastMessageAt', 'desc');
  const snapshot = await q.get();

  return snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      participantIds: (data.participantIds as string[]) ?? [],
      createdAt: (data.createdAt as Timestamp) ?? Timestamp.now(),
      updatedAt: (data.updatedAt as Timestamp) ?? undefined,
    };
  });
}
