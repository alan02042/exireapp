// src/types/profile.ts
export type ProfileViewMode = 'self' | 'other';
export type ProfileType = 'business' | 'personal';

export interface ProfileStats {
  // business
  events?: number;
  reach?: number;
  community?: number;
  memories?: number;

  // personal
  squads?: number;
  ventures?: number;
}
