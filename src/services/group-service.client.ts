"use client";

import { Group } from "@/types/group";
import { doc, updateDoc, arrayRemove, increment } from 'firebase/firestore';
import { db } from '@/lib/firebase';

export async function leaveGroup(groupId: string, userId: string): Promise<void> {
  const groupRef = doc(db, 'groups', groupId);
  await updateDoc(groupRef, {
    members: arrayRemove(userId),
    memberCount: increment(-1),
  });

  const userRef = doc(db, 'users', userId);
  await updateDoc(userRef, {
    joinedGroupIds: arrayRemove(groupId),
  });
}

export async function getGroupById(groupId: string): Promise<Group | null> {
  try {
    const response = await fetch(`/api/groups?id=${groupId}`);
    if (!response.ok) {
      if (response.status === 404) {
        return null;
      }
      throw new Error(`Error fetching group: ${response.statusText}`);
    }
    const data = await response.json();
    return data;
  } catch (error) {
    console.error(`Error in getGroupById (client):`, error);
    return null;
  }
}
