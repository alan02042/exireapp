// src/services/storage-service.ts
'use server';

import { adminStorage } from '@/lib/firebase-admin';
import { Buffer } from 'node:buffer';

export interface UploadImagePayload {
  fileData: Buffer | ArrayBuffer | Uint8Array; // accept browser/server types
  fileName: string;
  contentType: string;
  destinationPath: string;
}

const MAX_FILE_SIZE_MB = 5;
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** Narrow unions to a Buffer in a TS-friendly way */
function toBuffer(data: Buffer | ArrayBuffer | Uint8Array): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof ArrayBuffer) return Buffer.from(new Uint8Array(data));
  return Buffer.from(data); // Uint8Array (and friends)
}

/**
 * Uploads an image to Firebase Storage using the Admin SDK and returns a signed URL.
 * Server-only.
 */
export async function uploadImage({
  fileData,
  fileName,
  contentType,
  destinationPath,
}: UploadImagePayload): Promise<string> {
  if (!adminStorage) throw new Error('Firebase Admin Storage not initialized. This function must run server-side.');

  if (!ALLOWED_MIME_TYPES.includes(contentType)) {
    console.error(`[Upload Error] Invalid file type: ${fileName}, type: ${contentType}`);
    throw new Error('Only JPEG, PNG, and WEBP images are allowed.');
  }

  const fileBuffer = toBuffer(fileData);

  const maxBytes = MAX_FILE_SIZE_MB * 1024 * 1024;
  if (fileBuffer.byteLength > maxBytes) {
    console.error(`[Upload Error] File too large: ${fileName}, size: ${fileBuffer.byteLength} bytes`);
    throw new Error(`Image exceeds maximum size of ${MAX_FILE_SIZE_MB}MB.`);
  }

  const filePath = `${destinationPath}/${Date.now()}_${fileName}`;
  const storageRef = adminStorage.bucket().file(filePath);

  await storageRef.save(fileBuffer, {
    metadata: { contentType, cacheControl: 'public,max-age=3600' },
  });

  const [signedUrl] = await storageRef.getSignedUrl({
    action: 'read',
    expires: '03-09-2491',
  });

  return signedUrl;
}

export async function uploadGroupChatImage(file: File, groupId: string): Promise<string> {
  const arrayBuffer = await file.arrayBuffer();
  return uploadImage({
    fileData: arrayBuffer, // ArrayBuffer is fine; uploadImage() will normalize
    fileName: file.name || `chat-${Date.now()}`,
    contentType: file.type || 'application/octet-stream',
    destinationPath: `group_chat_images/${groupId}`,
  });
}
