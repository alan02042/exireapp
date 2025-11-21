// src/app/settings/page.tsx
/* eslint-disable tailwindcss/classnames-order */
'use client';

import type { ChangeEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import AppLayout from '@/components/layout/AppLayout';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { UserX as UserXIcon, Shield, Bell } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/lib/auth';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { EditProfileForm } from '@/components/profile/EditProfileForm';
import {
  updateProfileSettings,
  changePassword,
  changeEmail,
  deleteAccount,
  unblockUserProfile,
  type NotificationSettings,
} from '@/services/settings-service';
import { getUserProfile } from '@/services/user-service';
import type { UserProfile } from '@/types/user';
import { getAuth } from 'firebase/auth';

// Local helper to refresh custom claims if backend bumped claimsVersion
async function refreshClaimsIfNeeded(remoteClaimsVersion?: number) {
  const auth = getAuth();
  const u = auth.currentUser;
  if (!u) return;

  const idTokenResult = await u.getIdTokenResult();
  const localVersion = (idTokenResult.claims as any)?.claimsVersion ?? 0;

  if ((remoteClaimsVersion ?? 0) > localVersion) {
    await u.getIdToken(true); // force refresh
  }
}

export default function SettingsPage() {
  const { currentUser, loading } = useAuth();
  const router = useRouter();
  const { toast } = useToast();

  const [newEmail, setNewEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [notificationSettings, setNotificationSettings] =
    useState<NotificationSettings>({
      newJoinRequest: true,
      requestAccepted: true,
      interestExpressed: true,
    });
  const [blockedUsers, setBlockedUsers] = useState<UserProfile[]>([]);

  // Canonical "id" (Firestore doc id == Firebase uid)
  const myId = useMemo(() => currentUser?.uid ?? null, [currentUser]);

  // Redirect if we're done loading and there's no user
  useEffect(() => {
    if (!loading && !myId) {
      router.push('/auth/login');
    }
  }, [loading, myId, router]);

  // Load profile-derived settings once we know myId
  useEffect(() => {
    if (!myId) return;

    (async () => {
      const userData = (await getUserProfile(myId)) as
        | (UserProfile & {
            notificationSettings?: NotificationSettings;
            blockedUserIds?: string[];
            claimsVersion?: number;
          })
        | null;

      if (!userData) return;

      // ensure the client picks up newly-approved claims
      try {
        await refreshClaimsIfNeeded(userData.claimsVersion as any);
      } catch {
        // non-fatal
      }

      setNewEmail(userData.email || '');

      if (userData.notificationSettings) {
        setNotificationSettings(userData.notificationSettings);
      }

      if (Array.isArray(userData.blockedUserIds) && userData.blockedUserIds.length) {
        const blockedProfiles = await Promise.all(
          userData.blockedUserIds
            .filter(Boolean)
            .map((id) => getUserProfile(id as string)),
        );
        setBlockedUsers(blockedProfiles.filter(Boolean) as UserProfile[]);
      }
    })();
  }, [myId]);

  // While auth is resolving (or redirect about to happen), render nothing
  if (loading || !myId) return null;

  const handleSaveAll = async () => {
    const result = await updateProfileSettings(myId, { notificationSettings });
    toast({
      title: result.success ? 'Settings Saved' : 'Update Failed',
      description: result.message,
      variant: result.success ? 'default' : 'destructive',
    });
  };

  const handleChangePassword = async () => {
    if (newPassword !== confirmNewPassword) {
      toast({ variant: 'destructive', title: 'Passwords do not match' });
      return;
    }
    const result = await changePassword(currentPassword, newPassword);
    toast({
      title: result.success ? 'Password Changed' : 'Failed',
      description: result.message,
      variant: result.success ? 'default' : 'destructive',
    });
    if (result.success) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
    }
  };

  const handleChangeEmail = async () => {
    const result = await changeEmail(myId, newEmail);
    toast({
      title: result.success ? 'Email Change Initiated' : 'Failed',
      description: result.message,
      variant: result.success ? 'default' : 'destructive',
    });
  };

  const handleDeleteAccount = async () => {
    const result = await deleteAccount(myId);
    toast({
      title: result.success ? 'Account Deleted' : 'Failed',
      description: result.message,
      variant: result.success ? 'default' : 'destructive',
    });
    // Optionally: router.push('/goodbye');
  };

  const handleUnblockUser = async (blockedId: string) => {
    const result = await unblockUserProfile(myId, blockedId);
    if (result.success) {
      toast({ title: 'User Unblocked' });
      setBlockedUsers((prev) => prev.filter((u) => u.id !== blockedId));
    } else {
      toast({
        title: 'Failed',
        variant: 'destructive',
        description: result.message,
      });
    }
  };

  return (
    <AppLayout>
      <div className="container mx-auto max-w-3xl px-4 py-8">
        <header className="mb-8">
          <h1 className="text-2xl font-bold font-headline md:text-3xl">
            Settings
          </h1>
          <p className="text-muted-foreground">
            Manage your account and preferences.
          </p>
        </header>

        <div className="space-y-8">
          <EditProfileForm />

          {/* Account Security */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center text-xl font-headline">
                <Shield className="mr-2 size-5 text-primary" /> Account Security
              </CardTitle>
              <CardDescription>
                Manage your password, blocked users, and account status.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Change Email */}
              <div className="space-y-4 rounded-lg border p-4">
                <h3 className="font-semibold">Change Email Address</h3>
                <Label htmlFor="email">Email Address</Label>
                <div className="flex space-x-2">
                  <Input
                    id="email"
                    type="email"
                    value={newEmail}
                    onChange={(e: ChangeEvent<HTMLInputElement>) =>
                      setNewEmail(e.target.value)
                    }
                  />
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="outline">Change Email</Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>
                          Change Email Address?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                          A verification link will be sent to your new email
                          address.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={handleChangeEmail}>
                          Continue
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>

              {/* Change Password */}
              <div className="space-y-4 rounded-lg border p-4">
                <h3 className="font-semibold">Change Password</h3>
                <Label htmlFor="current-password">Current Password</Label>
                <Input
                  id="current-password"
                  type="password"
                  value={currentPassword}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setCurrentPassword(e.target.value)
                  }
                />
                <Label htmlFor="new-password">New Password</Label>
                <Input
                  id="new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setNewPassword(e.target.value)
                  }
                />
                <Label htmlFor="confirm-new-password">
                  Confirm New Password
                </Label>
                <Input
                  id="confirm-new-password"
                  type="password"
                  value={confirmNewPassword}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setConfirmNewPassword(e.target.value)
                  }
                />
                <Button onClick={handleChangePassword}>
                  Change Password
                </Button>
              </div>

              <Separator />

              {/* Blocked Users */}
              <div className="space-y-4 rounded-lg border p-4">
                <h3 className="font-semibold">Blocked Users</h3>
                {blockedUsers.length > 0 ? (
                  <ul className="space-y-2">
                    {blockedUsers.map((u) => (
                      <li
                        key={u.id}
                        className="flex items-center justify-between"
                      >
                        <div className="flex items-center space-x-2">
                          <UserAvatar user={u} size="sm" />
                          <span>{u.name}</span>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            const targetId = (u as any).uid ?? u.id; // canonical
                            if (targetId) handleUnblockUser(targetId);
                          }}
                          disabled={!((u as any).uid ?? u.id)}
                        >
                          <UserXIcon className="mr-2 size-4" /> Unblock
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    You haven’t blocked any users.
                  </p>
                )}
              </div>

              <Separator />

              {/* Delete Account */}
              <div className="space-y-4 rounded-lg border border-destructive bg-destructive/10 p-4">
                <h3 className="font-semibold text-destructive">Delete Account</h3>
                <p className="text-sm text-destructive/80">
                  Permanently delete your account and all your content.
                </p>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="destructive">Delete Account</Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={handleDeleteAccount}
                        className="bg-destructive hover:bg-destructive/90"
                      >
                        Yes, Delete My Account
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </CardContent>
          </Card>

          {/* Notification Settings */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center text-xl font-headline">
                <Bell className="mr-2 size-5 text-primary" /> Notification
                Settings
              </CardTitle>
              <CardDescription>
                Configure how you receive notifications.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between">
                <Label htmlFor="new-join-request-notifications">
                  New Join Requests
                </Label>
                <Switch
                  id="new-join-request-notifications"
                  checked={notificationSettings.newJoinRequest}
                  onCheckedChange={(val) =>
                    setNotificationSettings((p) => ({
                      ...p,
                      newJoinRequest: val,
                    }))
                  }
                />
              </div>

              <div className="flex items-center justify-between">
                <Label htmlFor="request-accepted-notifications">
                  Request Accepted/Declined
                </Label>
                <Switch
                  id="request-accepted-notifications"
                  checked={notificationSettings.requestAccepted}
                  onCheckedChange={(val) =>
                    setNotificationSettings((p) => ({
                      ...p,
                      requestAccepted: val,
                    }))
                  }
                />
              </div>

              <div className="flex items-center justify-between">
                <Label htmlFor="interest-expressed-notifications">
                  Interest Expressed
                </Label>
                <Switch
                  id="interest-expressed-notifications"
                  checked={notificationSettings.interestExpressed}
                  onCheckedChange={(val) =>
                    setNotificationSettings((p) => ({
                      ...p,
                      interestExpressed: val,
                    }))
                  }
                />
              </div>
            </CardContent>
          </Card>

          <Button className="w-full" onClick={handleSaveAll}>
            Save All Changes
          </Button>
        </div>
      </div>
    </AppLayout>
  );
}
