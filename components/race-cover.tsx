import Link from 'next/link';
import { RaceInteraction } from './race-interaction';
import { LiquidGlass } from '@/components/ui/liquid-glass';
import type { F1Overview } from '@/lib/f1/types';
import type { OffseasonPreview } from '@/lib/f1/offseason';
import { CircuitRegistry } from '@/lib/circuits/registry';
import { CircuitTrace } from './circuit-trace';
import { Countdown } from './countdown';
import { formatBeijingDisplay } from '@/lib/f1/time';

export interface SeasonChampionsSummary {
  driver?: { name: string; team: string; points: number; wins: number; href: string };
  team?: { name: string; points: number; wins: number; href: string };
  finaleWinner?: { raceName: string; name: string; team: string; href: string };
}

export function RaceCover({
  overview,
  seasonEnded,
  serverTimeMs,
  offseason,
  champions
}: {
  overview: Pick<F1Overview, 'season'|'currentMeeting'|'nextSession'|'dataSource'|'updatedAt'|'isStale'|'upstreamSyncSuccess'> & { totalRounds?: number };
  seasonEnded: boolean;
  serverTimeMs?: number;
  offseason?: OffseasonPreview | null;
  champions?: SeasonChampionsSummary | null;
}) {
 const { currentMeeting: meeting, nextSession, season } = overview;
 const circuit = CircuitRegistry.getCircuit(meeting.circuitId, season, {meetingName:meeting.name});
 const target = nextSession?.targetUtcMs;
 const hasTime = target != null && Number.isFinite(target);
 const hasChampions = Boolean(seasonEnded && champions && (champions.driver || champions.team));
 const displayDate = seasonEnded
  ? (meeting.raceStartUTC || nextSession?.session?.startTimeUTC)
  : nextSession?.session?.startTimeUTC;

 return <>
  <LiquidGlass className="race-cover" id="race">
   <div className="race-cover-copy">
    <div className="race-status"><i className="status-dot" aria-hidden="true"/><span>{nextSession?.status === 'IN_PROGRESS' ? '赛程计划时段' : seasonEnded ? '休赛期 · 赛季回顾' : '下一站大奖赛'}</span><span className="race-status-meta">{seasonEnded && overview.totalRounds ? `全季 ${overview.totalRounds} 站收官` : `第 ${meeting.round || '—'} 站 · ${season}`}</span></div>
    <h1>{meeting.nameZh || meeting.name || '分站信息待同步'}</h1>
    <p className="race-cover-subtitle">{meeting.locality}{meeting.country ? ` / ${meeting.country}` : ''}{displayDate ? ` · ${formatBeijingDisplay(displayDate)}` : ''}</p>
    <div className="cover-countdown">
     {!seasonEnded && <div className="cover-countdown-label">
      <span>{nextSession?.session?.name || '赛程状态'}</span>
      <span>{nextSession?.status === 'IN_PROGRESS' ? '计划时段剩余时间' : '距离开赛'}</span>
     </div>}
     {hasTime ? (
      <Countdown targetUtcMs={target} serverTimeMs={serverTimeMs} isInProgress={nextSession?.status === 'IN_PROGRESS'}/>
     ) : seasonEnded && offseason ? (
      <div className="offseason-countdown">
       <p className="offseason-kicker">本赛季赛程已结束 · {offseason.nextSeason} 赛季 {offseason.totalRounds} 站（{offseason.sprintCount} 冲刺）</p>
       <div className="offseason-milestones">
        <div className="offseason-milestone">
         <span className="offseason-milestone-tag">{offseason.testing.tag}</span>
         <div>
          <strong>{offseason.testing.title}</strong>
          <small>{offseason.testing.dateRangeZh}</small>
         </div>
         <span className="offseason-days tabular-nums">
          {offseason.testingFinished ? '已完赛' : offseason.testingActive ? '进行中' : <><b>{offseason.daysToTesting}</b><small>天</small></>}
         </span>
        </div>
        <div className="offseason-milestone">
         <span className="offseason-milestone-tag">{offseason.opener.tag}</span>
         <div>
          <strong>{offseason.opener.title}</strong>
          <small>{offseason.opener.dateRangeZh}</small>
         </div>
         <span className="offseason-days tabular-nums">
          {offseason.daysToOpener > 0 ? <><b>{offseason.daysToOpener}</b><small>天</small></> : '已开赛'}
         </span>
        </div>
       </div>
      </div>
     ) : (
      <p className="data-note">{seasonEnded ? '本赛季赛程已结束' : '开赛时间暂不可用，请稍后重试。'}</p>
     )}
    </div>
    <div className="cover-actions">
     {seasonEnded ? <>
      <Link className="btn-primary" href={`/standings?season=${season}`}>{season} 最终积分榜 <span aria-hidden="true">↗</span></Link>
      <Link className="text-link" href={meeting.round ? `/races/${meeting.round}?season=${season}` : `/races?season=${season}`}>收官站赛果 ↗</Link>
      <Link className="text-link" href="/rev">声浪室 ↗</Link>
     </> : <>
      <Link className="btn-primary" href={meeting.round ? `/races/${meeting.round}` : '/races'}>分站详情 <span aria-hidden="true">↗</span></Link>
      <a className="text-link" href="#weekend">周末赛程 ↓</a>
      <Link className="text-link" href="/live">实时数据 ↗</Link>
     </>}
    </div>
   </div>
   <figure className="race-cover-visual"><div className="map-topline" style={{alignItems:"center"}}><div style={{display:"grid",gap:6}}><span>赛道档案</span><span>{circuit?.direction === 'anti-clockwise' ? '逆时针' : circuit?.direction === 'clockwise' ? '顺时针' : '方向待确认'}</span></div><RaceInteraction/></div><div className="cover-circuit"><CircuitTrace circuitId={meeting.circuitId} season={season} meetingName={meeting.name}/></div><figcaption className="map-caption"><div><strong>{meeting.circuitName}</strong><small>{circuit?.type === 'street' ? '市街赛道' : circuit?.type === 'hybrid' ? '混合赛道' : circuit ? '永久赛道' : '构型待同步'}</small></div>{circuit && <div className="map-specs"><div><strong>{circuit.lengthKm}</strong><small>公里</small></div><div><strong>{circuit.turns}</strong><small>弯角</small></div></div>}</figcaption></figure>
  <div className="race-cover-footer">
   {hasChampions ? (
    <div className="offseason-champions" id="weekend" aria-label={`${season} 赛季年度荣誉`}>
     {champions?.driver && <Link href={champions.driver.href} className="champion-cell"><span className="champion-label">车手总冠军</span><strong>{champions.driver.name}</strong><small>{champions.driver.points} 分 · {champions.driver.wins} 胜</small></Link>}
     {champions?.team && <Link href={champions.team.href} className="champion-cell"><span className="champion-label">车队总冠军</span><strong>{champions.team.name.replace(/\s*[（(][^）)]*[）)]\s*$/, '')}</strong><small>{champions.team.points} 分 · {champions.team.wins} 胜</small></Link>}
     {champions?.finaleWinner && <Link href={champions.finaleWinner.href} className="champion-cell"><span className="champion-label">收官站冠军</span><strong>{champions.finaleWinner.name}</strong><small>{champions.finaleWinner.team.replace(/\s*[（(][^）)]*[）)]\s*$/, '')}</small></Link>}
    </div>
   ) : (
    <div className="session-rail" id="weekend" aria-label="本分站完整周末赛程">{(meeting.sessions || []).map((session,i) => <div key={session.id || i} className={session.type === 'race' ? 'session-race' : ''}><strong>{session.name}{session.type==='race'&&<span className="session-label">正赛</span>}</strong><time dateTime={session.startTimeUTC}>{session.startTimeUTC ? formatBeijingDisplay(session.startTimeUTC) : '时间待定'}</time></div>)}{!meeting.sessions?.length && <div role="status">各节赛程暂不可用。</div>}</div>
   )}
   <div className="home-data-note"><p className="data-note">{overview.dataSource === 'live' ? '实时数据' : overview.dataSource === 'cache' ? '缓存' : overview.dataSource === 'lkg' ? '快照' : '暂不可用'} · {formatBeijingDisplay(overview.updatedAt)}{overview.upstreamSyncSuccess === false ? ' · 同步失败' : overview.isStale ? ' · 待更新' : ''}</p><Link href="/system" className="data-note">数据状态 ↗</Link></div>
  </div>
  </LiquidGlass>
 </>;
}
