
// src/config/nav.ts
import { HousePlug, Layers2, UsersRound, Compass, type LucideIcon, Backpack } from 'lucide-react';

export interface NavLinkInfo {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const navLinks: NavLinkInfo[] = [
  { href: '/feed', label: 'Feed', icon: HousePlug },
  { href: '/walls', label: 'Walls', icon: Layers2 },
  { href: '/explore', label: 'Explore', icon: Compass },
  { href: '/ventures', label: 'Ventures', icon: Backpack },
  { href: '/squads', label: 'Squads', icon: UsersRound },
];
