//src/app/api/ventures/[groupId]/route.ts
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

export { GET } from '@/app/api/squads/[groupId]/join-requests/route';
