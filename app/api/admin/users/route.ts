import { NextRequest } from 'next/server';
import { getAdminUsers } from '@/lib/admin/service';
import { adminAccess, adminJson } from '../_security';

export const dynamic = 'force-dynamic';

// All branches are private and no-store, including authorization and storage outages.
export async function GET(req: NextRequest) {
  try {
    const auth = await adminAccess(req);
    if (!auth.ok) return adminJson({ error: auth.message }, auth.status);
    const query = req.nextUrl.searchParams;
    const page = Number(query.get('page') || 1);
    const verification = query.get('verification') || 'all';
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000 ||
        (verification !== 'verified' && verification !== 'pending' && verification !== 'all')) {
      return adminJson({ error: '用户查询参数无效' }, 400);
    }
    return adminJson(await getAdminUsers({ page, search: (query.get('q') || '').slice(0, 120), verification }));
  } catch {
    return adminJson({ error: '用户目录暂不可用，请稍后重试' }, 503);
  }
}
