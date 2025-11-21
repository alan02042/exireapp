//src/app/squads/[groupId]/page.tsx
import type { NextPage } from 'next';
import AppLayout from '@/components/layout/AppLayout';
import { GroupChatInterface } from '@/components/squads/GroupChatInterface';

interface GroupChatPageProps {
  params: {
    groupId: string;
  };
}

const GroupChatPage: NextPage<GroupChatPageProps> = ({ params }) => {
  const { groupId } = params;

  return (
    <AppLayout>
      <div className="h-full py-4">
        <GroupChatInterface groupId={groupId} />
      </div>
    </AppLayout>
  );
};

export default GroupChatPage;
