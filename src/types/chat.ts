// src/types/chat.ts

// Cross-environment Firestore timestamp type (works with Admin SDK and Web SDK)
export type FirestoreTimestamp =
  | FirebaseFirestore.Timestamp
  | import('firebase/firestore').Timestamp;

/** Optional helper if you sometimes hydrate timestamps to JS Dates */
export type TimestampLike = FirestoreTimestamp | Date;

export interface ChatAttachment {
  type: 'image' | 'file';
  url: string;
  name?: string;
}

export interface ChatMessage {
  id: string;            // Firestore doc ID
  chatId: string;        // The conversation this belongs to
  senderId: string;      // UID of the sender
  text: string;          // Message text content
  createdAt: TimestampLike;          // Firestore server timestamp or hydrated Date
  updatedAt?: TimestampLike;         // For edited messages
  readBy?: string[];                 // UIDs of users who have read this message
  attachments?: ChatAttachment[];    // Optional attachments
}

export interface DirectMessageChat {
  id: string;                      // Conversation ID
  participantIds: string[];        // UIDs of the two participants
  createdAt: TimestampLike;
  updatedAt?: TimestampLike;
  lastMessage?: ChatMessage;       // Optional: store for quick display
}
