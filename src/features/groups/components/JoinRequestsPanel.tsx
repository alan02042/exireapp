//src/features/groups/components/joinrequests.tsx
'use client';

import { useState, useEffect } from 'react';
import { type Group } from '@/types/group';
import { respondToJoinRequest } from '@/services/group-service';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { Check, X, Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface JoinRequestsPanelProps {
  group: Group;
}

interface JoinRequest {
  id: string;
  userId: string;
  userName: string;
  userAvatarUrl: string;
  photoURL: string;
}

export function JoinRequestsPanel({ group }: JoinRequestsPanelProps) {
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState<Record<string, boolean>>({});
  const { toast } = useToast();

  useEffect(() => {
    const fetchRequests = async () => {
      setIsLoading(true);
      try {
        // ✅ Call the correct API route based on group type
        const basePath = group.isRecurring ? 'squads' : 'ventures';
        const response = await fetch(`/api/${basePath}/${group.id}/join-requests`);
        if (!response.ok) {
          throw new Error('Failed to fetch join requests');
        }
        const data = await response.json();
        setRequests(data.requests || []); // Assuming the API returns { requests: [] }
      } catch (error) {
        console.error('Error fetching join requests:', error);
        toast({ title: 'Error', description: 'Failed to load join requests.', variant: 'destructive' });
      } finally {
        setIsLoading(false);
      }
    };

    fetchRequests();
  }, [group.id, group.isRecurring, toast]);

  const handleResponse = async (requestId: string, userId: string, action: 'accept' | 'decline') => {
    setIsSubmitting(prev => ({ ...prev, [requestId]: true }));
    // Assuming respondToJoinRequest is either a server action or calls an API route itself
    const result = await respondToJoinRequest(group.id, requestId, userId, action === 'accept');
    if (result.success) {
      toast({
        title: `Request ${action === 'accept' ? 'Accepted' : 'Declined'}`,
        description: `The user's request has been ${action === 'accept' ? 'accepted' : 'declined'}.`,
      });
      setRequests(prev => prev.filter(req => req.id !== requestId));
    } else {
      toast({
        title: 'Error',
        description: result.message,
        variant: 'destructive',
      });
    }
    setIsSubmitting(prev => ({ ...prev, [requestId]: false }));
  };

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Join Requests</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-center p-4">
            <Loader2 className="size-8 animate-spin text-primary" />
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Join Requests</CardTitle>
      </CardHeader>
      <CardContent>
        {requests.length === 0 ? (
          <p className="text-muted-foreground">No pending join requests.</p>
        ) : (
          <ul className="space-y-4">
            {requests.map(request => (
              <li key={request.id} className="flex items-center justify-between">
                <div className="flex items-center space-x-4">
                  <UserAvatar user={{ name: request.userName, avatarUrl: request.userAvatarUrl, photoURL: request.photoURL }} />
                  <div>
                    <p className="font-semibold">{request.userName}</p>
                    <p className="text-sm text-muted-foreground">Wants to join</p>
                  </div>
                </div>
                <div className="flex space-x-2">
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => handleResponse(request.id, request.userId, 'accept')}
                    disabled={isSubmitting[request.id]}
                  >
                    {isSubmitting[request.id] ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4 text-green-500" />}
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => handleResponse(request.id, request.userId, 'decline')}
                    disabled={isSubmitting[request.id]}
                  >
                    {isSubmitting[request.id] ? <Loader2 className="size-4 animate-spin" /> : <X className="size-4 text-red-500" />}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
