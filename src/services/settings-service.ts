// src/services/settings-service.ts
'use server';

import { getFirebaseAdmin } from '@/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { revalidatePath } from 'next/cache';

export interface NotificationSettings {
  newJoinRequest: boolean;
  requestAccepted: boolean;
  interestExpressed: boolean;
}

/**
 * Updates a user's profile data.
 */
export async function updateProfileSettings(
  userId: string,
  data: {
    bio?: string;
    interests?: string[];
    location?: string;
    socialLinks?: {
      instagram?: string;
      facebook?: string;
      twitter?: string;
      linkedin?: string;
    };
    notificationSettings?: NotificationSettings;
  }
): Promise<{ success: boolean; message: string }> {
  try {
    const { adminDb } = getFirebaseAdmin();

    const userRef = adminDb.collection('users').doc(String(userId));
    await userRef.update(data);

    // Ensure a string path for revalidatePath to avoid “[object Object]” issues
    revalidatePath(`/profile/${String(userId)}`);
    revalidatePath('/settings');

    return { success: true, message: 'Profile updated successfully.' };
  } catch (error) {
    console.error('Error updating profile:', error);
    return { success: false, message: 'Failed to update profile.' };
  }
}

export async function changeEmail(userId: string, newEmail: string) {
  if (!newEmail || !newEmail.includes('@')) {
    return { success: false, message: 'Please provide a valid email.' };
  }

  try {
    const { adminAuth } = getFirebaseAdmin();
    await adminAuth.updateUser(String(userId), { email: newEmail });

    return {
      success: true,
      message: 'Email updated. A verification email may be sent to the new address.',
    };
  } catch (error) {
    console.error('Error updating email:', error);
    return { success: false, message: 'Failed to update email.' };
  }
}

export async function changePassword(userId: string, newPassword: string) {
  if (!newPassword) {
    return { success: false, message: 'New password is required.' };
  }

  try {
    const { adminAuth } = getFirebaseAdmin();
    await adminAuth.updateUser(String(userId), { password: newPassword });

    return { success: true, message: 'Password updated successfully.' };
  } catch (error) {
    console.error('Error updating password:', error);
    return { success: false, message: 'Failed to update password.' };
  }
}

export async function deleteAccount(userId: string) {
  try {
    const { adminDb, adminAuth } = getFirebaseAdmin();

    await adminDb.collection('users').doc(String(userId)).delete();
    await adminAuth.deleteUser(String(userId));

    return { success: true, message: 'Account deleted successfully.' };
  } catch (error) {
    console.error('Error deleting account:', error);
    return { success: false, message: 'An error occurred during account deletion.' };
  }
}

/**
 * Unblocks a user.
 */
export async function unblockUserProfile(
  currentUserId: string,
  targetUserId: string
): Promise<{ success: boolean; message: string }> {
  if (!currentUserId || !targetUserId) {
    return { success: false, message: 'Invalid user IDs provided.' };
  }

  try {
    const { adminDb } = getFirebaseAdmin();

    const currentUserRef = adminDb.collection('users').doc(String(currentUserId));
    await currentUserRef.update({
      blockedUserIds: FieldValue.arrayRemove(String(targetUserId)),
    });

    revalidatePath('/settings', 'page');

    return { success: true, message: 'User has been unblocked.' };
  } catch (error) {
    console.error('Error unblocking user:', error);
    return { success: false, message: 'Failed to unblock user.' };
  }
}
