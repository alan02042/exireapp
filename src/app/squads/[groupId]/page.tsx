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
      <div className="py-4 h-full">
        <GroupChatInterface groupId={groupId} />
      </div>
    </AppLayout>
  );
};

export default GroupChatPage;
