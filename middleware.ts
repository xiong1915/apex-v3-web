// middleware.ts
import { NextRequest, NextResponse } from 'next/server';

// 首页内容不含任何用户专属数据（个性化全部在客户端经 /api 拉取），且数据层
// 经 Upstash REST 的 no-store fetch 读取，Next 无法静态预渲染首页。
// 因此由边缘 CDN 按 60 秒缓存动态渲染结果：倒计时在客户端按真实时间走，
// 页面内置 AutoRefresher 每 60 秒刷新，赛后刷新入口更新数据层后一分钟内生效。
// 403 校验失败响应不经过这里，避免拒绝响应被边缘缓存。
function pass(pathname: string) {
  const res = NextResponse.next();
  if (pathname === '/') {
    res.headers.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
  }
  return res;
}

export function middleware(req: NextRequest) {
  // 本地开发环境跳过源站校验
  if (process.env.NODE_ENV !== 'production' || process.env.VERCEL !== '1') {
    return pass(req.nextUrl.pathname);
  }
  // 内部健康检查与 CRON 接口可由特定令牌放行
  if (req.nextUrl.pathname.startsWith('/api/cron/')) {
    return pass(req.nextUrl.pathname);
  }
  const expectedSecret = process.env.ORIGIN_VERIFY_SECRET;
  if (!expectedSecret) {
    return pass(req.nextUrl.pathname);
  }
  const incomingSecret = req.headers.get('x-origin-verify-secret');
  if (incomingSecret !== expectedSecret) {
    return new NextResponse('Access Denied: Direct origin access is prohibited.', { status: 403 });
  }
  return pass(req.nextUrl.pathname);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'],
};
