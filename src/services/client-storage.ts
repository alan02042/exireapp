'use client';

import { getAuth } from 'firebase/auth';

/**
 * Upload an image via the server route (Admin SDK does the write).
 * Returns a stable download URL.
 */
export async function uploadImageToStorage(file: File, destinationPath: string): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.');
  if (file.size > 7 * 1024 * 1024) throw new Error('Image must be 7MB or smaller.');

  const auth = getAuth();
  const idToken = await auth.currentUser?.getIdToken();

  const form = new FormData();
  form.set('file', file);
  form.set('destinationPath', destinationPath);

  const res = await fetch('/api/upload-image', {
    method: 'POST',
    headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined,
    body: form,
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.message || 'Failed to upload image');

  return json.url as string;
}
