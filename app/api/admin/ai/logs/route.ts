// app/api/admin/ai/logs/route.ts
// APEX Control AI 请求运维记录

import { NextRequest } from 'next/server';
import { adminAccess, adminJson } from '../../_security';
import { getAdminAIChatLogs } from '@/lib/admin/ai-chat-logs';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await adminAccess(req);
    if (!auth.ok) return adminJson({ error: auth.message }, auth.status);

    const searchParams = req.nextUrl.searchParams;
    const userId = searchParams.get('userId')?.trim() || undefined;
    const limit = parseInt(searchParams.get('limit') || '50', 10);
    const offset = parseInt(searchParams.get('offset') || '0', 10);

    const data = await getAdminAIChatLogs({ userId, limit, offset });
    return adminJson(data);
  } catch {
    return adminJson({ error: 'AI 请求记录读取失败，请稍后重试' }, 503);
  }
}
