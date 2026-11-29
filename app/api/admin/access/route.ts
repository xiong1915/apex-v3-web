import { NextRequest } from 'next/server';
import { adminAccess, adminJson } from '../_security';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const access = await adminAccess(req);
    if (!access.ok) return adminJson({ error: access.message }, access.status);
    return adminJson({ user: { id: access.user.id, email: access.user.email } });
  } catch {
    return adminJson({ error: '管理员身份校验暂不可用' }, 503);
  }
}
