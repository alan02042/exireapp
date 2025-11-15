// src/components/layout/Header.tsx
'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { User, Settings, LogOut, LayoutDashboard } from 'lucide-react';
import { Croissant_One } from 'next/font/google';
import { navLinks } from '@/config/nav';
import { cn } from '@/lib/utils';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { useAuth } from '@/lib/auth';
import { NotificationBell } from '@/components/layout/NotificationBell';
import { Logo } from '@/components/Logo';
import SearchButton from '@/components/search/SearchButton';

const croissant = Croissant_One({ weight: '400', subsets: ['latin'], preload: false });

export function Header() {
  const { user: firebaseUser, currentUser, loading, signOut } = useAuth();
  const pathname = usePathname();

  if (loading) {
    return (
      <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="container flex h-16 items-center justify-between px-4">
          <Logo href="/" />
          {/* Add a tiny text node so the font is actually used */}
          <span className="text-sm text-muted-foreground">Exire</span>
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-full bg-muted animate-pulse" />
          </div>
        </div>
      </header>
    );
  }

  const isAuthed = !!firebaseUser;
  const avatarUser =
    currentUser ||
    (firebaseUser
      ? ({
        id: firebaseUser.uid,
        uid: firebaseUser.uid,
        name: firebaseUser.displayName ?? 'You',
        email: firebaseUser.email ?? '',
        avatarUrl: firebaseUser.photoURL ?? null,
      } as any)
      : null);

  return (
    <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="container max-w-7xl mx-auto px-6 flex h-16 items-center justify-between">
        {/* Left: desktop nav */}
        <div className="mr-4 hidden md:flex">
          <Logo href="/" className="mr-6 flex items-center space-x-2" />
          <nav className="flex items-center space-x-6 text-sm font-medium">
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={cn(
                  'flex items-center transition-colors hover:text-foreground/80',
                  pathname === link.href ? 'text-foreground' : 'text-foreground/60'
                )}
              >
                <link.icon className="mr-2 h-4 w-4" />
                {link.label}
              </Link>
            ))}
          </nav>
        </div>

        {/* Mobile brand: replaces burger */}
        <div className="md:hidden">
          <Link href="/" className={cn('text-3xl text-primary', croissant.className)}>
            Exire
          </Link>
        </div>

        {/* Right cluster */}
        <div className="flex flex-1 items-center justify-end gap-2 md:gap-3">
          {isAuthed ? (
            <>
              {/* Tighter pair: Search + Bell */}
              <div className="flex items-center gap-1">
                <SearchButton />
                <NotificationBell />
              </div>

              {/* Manage (desktop only) */}
              <Link
                href="/manage"
                aria-label="Manage Squads or Ventures"
                className="hidden md:inline-flex"
              >
                <LayoutDashboard className="w-5 h-5 text-muted-foreground hover:text-primary transition-colors" />
              </Link>

              {/* Avatar dropdown */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    className="relative h-8 w-8 p-0 rounded-full focus:outline-none focus:ring-0"
                  >
                    <UserAvatar user={avatarUser as any} size="sm" className="shrink-0" />
                  </Button>
                </DropdownMenuTrigger>

                {/* Ensure it's on top */}
                <DropdownMenuContent className="w-56 z-50" align="end" forceMount>
                  <DropdownMenuLabel className="font-normal">
                    <div className="flex flex-col space-y-1">
                      <p className="text-sm font-medium leading-none">
                        {currentUser?.name ?? firebaseUser?.displayName ?? 'You'}
                      </p>
                      <p className="text-xs leading-none text-muted-foreground">
                        {currentUser?.email ?? firebaseUser?.email ?? ''}
                      </p>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link href={`/profile/${(currentUser?.id ?? firebaseUser?.uid) || ''}`}>
                      <User className="mr-2 h-4 w-4" />
                      <span>Profile</span>
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/settings">
                      <Settings className="mr-2 h-4 w-4" />
                      <span>Settings</span>
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => signOut()}>
                    <LogOut className="mr-2 h-4 w-4" />
                    <span>Log out</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : (
            <nav>
              <Link href="/auth/login" passHref>
                <Button>Sign In</Button>
              </Link>
            </nav>
          )}
        </div>
      </div>
    </header>
  );
}
