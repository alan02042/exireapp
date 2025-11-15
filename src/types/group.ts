// src/types/group.ts

export type DayOfWeek =
  | 'monday' | 'tuesday' | 'wednesday'
  | 'thursday' | 'friday' | 'saturday' | 'sunday';

type TimestampLike = FirebaseFirestore.Timestamp | Date | FirebaseFirestore.FieldValue;

export interface Group {
  id: string;
  name: string;
  description: string;
  imageUrl?: string;
  organizerId: string;
  organizerName: string;

  groupType: 'squad' | 'venture';
  category: string;
  isPrivate: boolean;

  activityType: string;
  associatedWall: string;

  location: string;
  city: string;
  state: string;
  country?: string | null;

  members: string[];
  participantIds: string[];
  pendingRequests: string[];
  interestedUserIds?: string[];
  memberCount: number;
  maxParticipants?: number;

  isRecurring?: boolean;
  frequency?: 'daily' | 'weekly' | 'monthly';
  dayOfWeek?: DayOfWeek;
  /** "HH:mm" 24h, e.g. "07:00" or "19:30" */
  suggestedTime?: string;

  eventDate?: Date | FirebaseFirestore.Timestamp;
  /** "HH:mm" 24h, e.g. "07:00" or "19:30" */
  eventTime?: string;

  approved?: boolean; // typically for squads
  fromEvent?: string;

  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
}
