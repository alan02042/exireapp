// src/services/chat-service.client.ts
// This file contains client-side chat utilities, like Firestore listeners.
'use client';

import { db } from '@/lib/firebase';
import {
  collection,
  query,
  orderBy,
  onSnapshot,
  Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import type { GroupMessage } from './chat-service';

/**
 * Sets up a real-time listener for messages in a specific group chat.
 * THIS IS A CLIENT-SIDE FUNCTION.
 * @param groupId The ID of the group.
 * @param callback Function to call with new messages.
 * @returns An unsubscribe function to stop listening.
 */
export function getGroupMessagesListener(
  groupId: string,
  callback: (messages: GroupMessage[]) => void
): Unsubscribe {
  const groupMessagesRef = collection(db, 'groups', groupId, 'messages');
  const q = query(groupMessagesRef, orderBy('createdAt', 'asc'));

  const unsubscribe = onSnapshot(q, (querySnapshot) => {
    const messages = querySnapshot.docs.map(docSnap => {
      const data = docSnap.data();
      // Ensure createdAt is a Firestore Timestamp; handle cases where it might be pending server-side
      const createdAt = data.createdAt instanceof Timestamp ? data.createdAt : Timestamp.now();
      return {
        id: docSnap.id,
        senderId: data.senderId,
        senderName: data.senderName,
        senderAvatarUrl: data.senderAvatarUrl,
        text: data.text,
        imageUrl: data.imageUrl,
        createdAt: createdAt,
      } as GroupMessage;
    });
    callback(messages);
  }, (error) => {
    console.error("Error fetching group messages in real-time: ", error);
    // Optionally, call callback with an empty array or an error indicator
    callback([]);
  });

  return unsubscribe;
}
