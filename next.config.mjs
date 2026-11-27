import { execFileSync } from 'node:child_process';
let buildSha=process.env.NEXT_PUBLIC_GIT_SHA || process.env.VERCEL_GIT_COMMIT_SHA || '';
let buildSubject=process.env.NEXT_PUBLIC_RELEASE_SUBJECT || process.env.VERCEL_GIT_COMMIT_MESSAGE || '';
try {if(!buildSha)buildSha=execFileSync('git',['-c',`safe.directory=${process.cwd().replaceAll('\\','/')}`,'rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();} catch {}
try {if(!buildSubject)buildSubject=execFileSync('git',['-c',`safe.directory=${process.cwd().replaceAll('\\','/')}`,'log','-1','--format=%s'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();} catch {}
buildSubject=buildSubject.split(/\r?\n/,1)[0].trim();
/** @type {import('next').NextConfig} */
const securityHeaders = [
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    key: 'X-Frame-Options',
    value: 'DENY',
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=()',
  },
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "font-src 'self' data:",
      "connect-src 'self' https://cloudflareinsights.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'"
    ].join('; '),
  },
];

const nextConfig = {
  reactStrictMode: true,
  env: { NEXT_PUBLIC_GIT_SHA: buildSha, NEXT_PUBLIC_BUILD_TIME: new Date().toISOString(), NEXT_PUBLIC_REPOSITORY:'xiong1915/apex-v3-web', NEXT_PUBLIC_RELEASE_SUBJECT:buildSubject },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
      {
        // 首页为动态渲染（数据层含 no-store fetch，无法 ISR），由边缘 CDN 缓存 60 秒。
        // 首页不含用户专属数据，个性化在客户端经 /api 拉取，不会串扰。
        source: '/',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, s-maxage=60, stale-while-revalidate=300',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
