//src/app/api/ventures/[groupId]/members/route.ts
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

export { POST } from '@/app/api/squads/[groupId]/members/route';