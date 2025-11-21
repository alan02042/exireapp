//src/features/groups/components/SurrenderHostDialog.tsx
'use client';

import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Loader2, ShieldAlert } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import type { UserProfile } from '@/types/user';
import { transferHostRole } from '@/services/group-service';

interface SurrenderHostDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  group: { id: string; name: string; organizerId: string };
  members: Pick<UserProfile, 'id' | 'name'>[];
  onHostTransferred: () => void;
}

export function SurrenderHostDialog({
  isOpen,
  onOpenChange,
  group,
  members,
  onHostTransferred,
}: SurrenderHostDialogProps) {
  const [selectedNewHostId, setSelectedNewHostId] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { toast } = useToast();

  const handleSurrender = async () => {
    if (!selectedNewHostId) {
      toast({
        variant: 'destructive',
        title: 'No new host selected',
        description: 'You must select a member to transfer ownership to.',
      });
      return;
    }

    if (!group.organizerId) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Organizer ID is missing. Cannot transfer ownership.',
      });
      return;
    }

    setIsSubmitting(true);

    const result = await transferHostRole(group.id, group.organizerId, selectedNewHostId);

    if (result.success) {
      toast({
        title: 'Ownership Transferred',
        description: `You are no longer the host of "${group.name}".`,
      });
      onHostTransferred();
    } else {
      toast({
        variant: 'destructive',
        title: 'Transfer Failed',
        description: result.message || 'Unknown error occurred.',
      });
    }

    setIsSubmitting(false);
    onOpenChange(false);
  };

  const potentialNewHosts = members.filter((m) => m.id !== group.organizerId);
  const noEligibleRecipients = potentialNewHosts.length === 0;

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Transfer Group Ownership</DialogTitle>
          <DialogDescription>
            Select a new host for &quot;{group.name}&quot;. This action cannot be undone.
          </DialogDescription>
        </DialogHeader>

        <Alert variant="destructive">
          <ShieldAlert className="size-4" />
          <AlertTitle>Warning</AlertTitle>
          <AlertDescription>
            You will lose all administrative privileges for this group. You will remain a member
            unless you choose to leave.
          </AlertDescription>
        </Alert>

        <div className="py-4">
          <Select
            onValueChange={setSelectedNewHostId}
            value={selectedNewHostId}
            disabled={noEligibleRecipients}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select a new host..." />
            </SelectTrigger>
            <SelectContent>
              {noEligibleRecipients ? (
                <div className="p-4 text-sm text-muted-foreground">
                  No other members to transfer to.
                </div>
              ) : (
                potentialNewHosts.map((member) => (
                  <SelectItem key={member.id} value={member.id}>
                    {member.name}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost" disabled={isSubmitting}>
              Cancel
            </Button>
          </DialogClose>
          <Button
            onClick={handleSurrender}
            disabled={noEligibleRecipients || !selectedNewHostId || isSubmitting}
            variant="destructive"
          >
            {isSubmitting && <Loader2 className="mr-2 size-4 animate-spin" />}
            Transfer Ownership
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
