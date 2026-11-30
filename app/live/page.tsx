import {Suspense} from 'react';
import type {Metadata} from 'next';
import {LiveTimingCenter} from '@/components/live/live-timing-center';
import {getPublicLiveService,parseLiveQuery} from '@/lib/f1/live/service';
import type {PublicLiveResponse} from '@/lib/f1/live/public-types';
import LiveLoading from './loading';

export const metadata: Metadata={title:'tikeai LIVE TIMING · 实时赛事中心',description:'F1 赛程倒计时、已确认成绩与赛事数据状态。比赛实际状态以可信计时来源为准。',alternates:{canonical:'https://f1.tike69.cc.cd/live'}};

interface PageProps {
 searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

async function LiveSnapshot({searchParams}: PageProps){
 let initialData: PublicLiveResponse | null = null;
 try {
  const resolved = searchParams ? await searchParams : {};
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(resolved)) {
   if (typeof value === 'string') params.set(key, value);
  }
  const query = parseLiveQuery(params);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
   initialData = await Promise.race([
    getPublicLiveService().getSnapshot(query),
    new Promise<null>(resolve => {timeout = setTimeout(() => resolve(null), 2500);})
   ]);
  } finally { clearTimeout(timeout); }
 } catch {}

 return <LiveTimingCenter initialData={initialData}/>;
}

export default function LivePage(props: PageProps){
 return <Suspense fallback={<LiveLoading/>}><LiveSnapshot {...props}/></Suspense>;
}
