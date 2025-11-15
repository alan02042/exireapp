import AppLayout from '@/components/layout/AppLayout';

export default function WallsLayout({ children }: { children: React.ReactNode }) {
  // IMPORTANT: no FeedWallsTabs here (it already renders once inside AppLayout)
  return <AppLayout>{children}</AppLayout>;
}
