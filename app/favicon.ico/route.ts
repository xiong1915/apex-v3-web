export const dynamic = 'force-static';

export function GET() {
  return new Response(null, {
    status: 307,
    headers: { Location: '/icon.svg?v=track-1', 'Cache-Control': 'no-cache' }
  });
}
