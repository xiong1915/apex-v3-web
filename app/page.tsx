import { Paddock } from '@/components/paddock';
import { RaceCockpit } from '@/components/race-cockpit';
import { cache, Suspense } from 'react';
import Link from 'next/link';
import { defaultF1Service } from '@/providers/f1/service';
import { RaceCover, type SeasonChampionsSummary } from '@/components/race-cover';
import { ChampionshipBattle } from '@/components/championship-battle';
import { CircuitTrace } from '@/components/circuit-trace';
import { AISearchBox, AIAccountHint } from '@/components/ai_search_box';
import { AutoRefresher } from '@/components/auto_refresher';
import { formatBeijingDisplay } from '@/lib/f1/time';
import { RaceStateService } from '@/lib/f1/race-state';
import { getOffseasonPreview } from '@/lib/f1/offseason';

export const revalidate = 60;
const loadCover = cache(() => defaultF1Service.getRaceCover());
const loadDrivers = cache((season: string) => defaultF1Service.getDriverStandingsResult(season));
const loadTeams = cache((season: string) => defaultF1Service.getConstructorStandingsResult(season));
const loadLastRace = cache((season: string) => defaultF1Service.getLastRaceResultResult(season));
const loadRaceResult = cache((season: string, round: number) => defaultF1Service.getRaceResult(season, round));

function isCoverSeasonEnded(overview: Awaited<ReturnType<typeof loadCover>>, nowMs: number): boolean {
 if (overview.totalRounds <= 0) return false;
 const historical = Number(overview.season) < new Date(nowMs).getUTCFullYear();
 return historical || (
  overview.currentMeeting.round === overview.totalRounds &&
  RaceStateService.evaluateMeeting(overview.currentMeeting, nowMs).state === 'WEEKEND_FINISHED'
 );
}

async function loadActiveStandings(preferredSeason: string) {
 let season = preferredSeason;
 let [drivers, teams] = await Promise.all([loadDrivers(season), loadTeams(season)]);
 if (!drivers.data.length && Number(season) > 1950) {
  const prevSeason = String(Number(season) - 1);
  const [prevDrivers, prevTeams] = await Promise.all([loadDrivers(prevSeason), loadTeams(prevSeason)]);
  if (prevDrivers.data.length) {
   season = prevSeason;
   drivers = prevDrivers;
   teams = prevTeams;
  }
 }
 return { season, drivers, teams };
}

async function MyPaddock() {
 const cover = await loadCover();
 const [{ drivers, teams }, last] = await Promise.all([loadActiveStandings(cover.season), loadLastRace(cover.season)]);
 const recent = last.data ? await loadRaceResult(last.data.season, last.data.round) : [];
 const source = (value: string) => ({live:'上游数据',cache:'缓存快照',lkg:'上次可用快照',unavailable:'暂不可用'}[value]||'来源待核实');
 const note = `车队积分：${source(teams.source)}${teams.fetchedAt?` · ${formatBeijingDisplay(teams.fetchedAt)}`:''}；车手积分：${source(drivers.source)}${drivers.fetchedAt?` · ${formatBeijingDisplay(drivers.fetchedAt)}`:''}。最近正赛：${source(last.source)}。`;
 return <Paddock teams={teams.data.map(t=>({teamId:t.teamId,rank:t.rank,points:t.points,name:t.name,officialRound:t.officialRound,snapshotSession:t.snapshotSession}))} drivers={drivers.data.map(d=>({driverId:d.driverId,teamId:d.teamId,name:d.name,rank:d.rank,points:d.points,officialRound:d.officialRound,snapshotSession:d.snapshotSession}))} recent={recent.map(r=>({driverId:r.driverId,driverName:r.driverName,constructorId:r.constructorId,position:r.position,points:r.points,status:r.status}))} recentRound={last.data?.round} note={note}/>;
}

async function Cockpit() {
 const cover = await loadCover();
 const { currentMeeting: meeting } = cover;
 const now = Date.now();
 const seasonEnded = isCoverSeasonEnded(cover, now);
 const offseason = seasonEnded ? getOffseasonPreview(cover.season, now) : null;
 const due = (type: string) => meeting.sessions.some(session => session.type === type && Date.parse(session.startTimeUTC) <= now);
 const [race, qualifying, sprint] = await Promise.all([
  due('race') ? loadRaceResult(meeting.season, meeting.round) : [],
  due('qualifying') ? defaultF1Service.getQualifyingResult(meeting.season, meeting.round) : [],
  due('sprint') ? defaultF1Service.getSprintResult(meeting.season, meeting.round) : []
 ]);
 return <RaceCockpit meeting={meeting} seasonEnded={seasonEnded} offseason={offseason} race={race.map(r=>({position:r.position,driverId:r.driverId,driverName:r.driverName,points:r.points}))} qualifying={qualifying.map(r=>({position:r.position,driverId:r.driverId,driverName:r.driverName}))} sprint={sprint.map(r=>({position:r.position,driverId:r.driverId,driverName:r.driverName,points:r.points}))}/>;
}

async function Cover() {
 const overview = await loadCover();
 const nowMs = Date.now();
 const seasonEnded = isCoverSeasonEnded(overview, nowMs);
 const offseason = seasonEnded ? getOffseasonPreview(overview.season, nowMs) : null;
 let champions: SeasonChampionsSummary | null = null;
 if (seasonEnded) {
  const [driversRes, teamsRes, lastRes] = await Promise.all([
   loadDrivers(overview.season),
   loadTeams(overview.season),
   loadLastRace(overview.season)
  ]);
  const topDriver = driversRes.data[0];
  const topTeam = teamsRes.data[0];
  const lastRace = lastRes.data;
  if (topDriver || topTeam || lastRace?.winner) {
   const summary: SeasonChampionsSummary = {};
   if (topDriver) {
    summary.driver = {
     name: topDriver.name,
     team: topDriver.team,
     points: topDriver.points,
     wins: topDriver.wins,
     href: `/drivers/${topDriver.driverId || topDriver.code.toLowerCase()}`
    };
   }
   if (topTeam) {
    summary.team = {
     name: topTeam.name,
     points: topTeam.points,
     wins: topTeam.wins,
     href: `/teams/${topTeam.teamId}`
    };
   }
   if (lastRace?.winner) {
    summary.finaleWinner = {
     raceName: lastRace.nameZh || lastRace.name,
     name: lastRace.winner.name,
     team: lastRace.winner.team,
     href: `/races/${lastRace.round}?season=${lastRace.season}`
    };
   }
   champions = summary;
  }
 }
 return <RaceCover overview={overview} serverTimeMs={nowMs} seasonEnded={seasonEnded} offseason={offseason} champions={champions}/>;
}

async function Championship() {
 const cover = await loadCover();
 const nowMs = Date.now();
 const seasonEnded = isCoverSeasonEnded(cover, nowMs);
 const { season, drivers, teams } = await loadActiveStandings(cover.season);
 const driverStandings = drivers.data;
 const constructorStandings = teams.data;
 return <>  <section className="editorial-section paper-section"><div className="container championship-spread"><div className="championship-context"><span className="eyebrow">{seasonEnded ? `${season} 赛季收官 · 最终积分榜` : `锦标赛 · ${season}`}</span><h2>{seasonEnded ? `${season} 年度总冠军与终榜` : '积分背后的较量'}</h2><p>{seasonEnded ? `${season} 赛季 ${cover.totalRounds || ''} 站已全部收官，以下为年度车手与车队最终积分格局。所有排名依据当前可用官方数据。` : '车手与车队积分，呈现每一站之后的争冠格局。所有排名依据当前可用数据，不推测未公布的结果。'}</p><Link href={`/standings?season=${season}`} className="text-link">完整积分榜 ↗</Link><p className="data-note">{driverStandings[0]?.officialRound ? `${seasonEnded ? `收官第 ${driverStandings[0].officialRound} 站最终积分快照` : `第 ${driverStandings[0].officialRound} 站积分快照`}；场次范围请查看完整积分榜` : '积分统计范围待核实'}</p></div><ChampionshipBattle drivers={driverStandings.slice(0,5).map(d=>({id:d.driverId||d.code,rank:d.rank,name:d.name,detail:d.team,points:d.points,href:`/drivers/${d.driverId||d.code.toLowerCase()}`}))} teams={constructorStandings.slice(0,5).map(t=>({id:t.teamId,rank:t.rank,name:t.name,detail:t.nameEn,points:t.points,href:`/teams/${t.teamId}`}))}/></div></section></>;
}

async function CalendarAndTools() {
 const cover = await loadCover();
 const { currentMeeting: meeting, season, calendar } = cover;
 const nowMs = Date.now();
 const seasonEnded = isCoverSeasonEnded(cover, nowMs);
 const offseason = seasonEnded ? getOffseasonPreview(season, nowMs) : null;
 const upcoming = calendar.filter(r => r.round > meeting.round).slice(0, 3);
 return <>
  <section className="editorial-section"><div className="container"><div className="glass-surface content-group upcoming-group">
   {seasonEnded && !upcoming.length && offseason ? <>
    <div className="section-head">
     <div>
      <span className="eyebrow">{offseason.nextSeason} 赛季前瞻 · FIA 官方公布日程</span>
      <h2>{offseason.nextSeason} 新赛季赛历预览</h2>
      <p>共 {offseason.totalRounds} 站大奖赛，含 {offseason.sprintCount} 站冲刺周末（{offseason.returningCircuitsZh}）。具体发车时刻待 FIA 公布。</p>
     </div>
     <div className="section-head-links">
      <Link className="text-link" href={`/races?season=${season}`}>回顾 {season} 全部 {calendar.length} 站 ↗</Link>
      <a className="text-link" href={offseason.officialCalendarUrl} target="_blank" rel="noopener noreferrer">F1 {offseason.nextSeason} 官方赛历 ↗</a>
     </div>
    </div>
    <div className="season-preview">
     {offseason.upcomingPreviews.map(item => (
      <div className="season-preview-item" key={item.id}>
       <span className="race-round">{item.tag}</span>
       <div>
        <h3>{item.title}{item.isSprintWeekend ? <span className="session-label">冲刺周末</span> : null}</h3>
        <p>{item.circuit} · {item.location}</p>
        <time>{item.dateRangeZh}</time>
       </div>
      </div>
     ))}
    </div>
   </> : <>
    <div className="section-head"><div><span className="eyebrow">{season} 赛季日历</span><h2>接下来的比赛</h2><p>开赛时间统一为北京时间。</p></div><Link className="text-link" href="/races">全部 {calendar.length} 站 ↗</Link></div>
    <div className="season-preview">{upcoming.map(race=><Link key={race.round} href={`/races/${race.round}`}><span className="race-round">{String(race.round).padStart(2,'0')}</span><div><h3>{race.nameZh||race.name}</h3><p>{race.circuitName}</p><time>{race.raceStartUTC?formatBeijingDisplay(race.raceStartUTC):'正赛时间待定'}</time></div></Link>)}{!upcoming.length&&<p className="data-note">{calendar.length?'本分站之后暂无后续赛程，历史比赛请查看完整赛历。':'赛历暂不可用，请稍后重试。'}</p>}</div>
   </>}
  </div></div></section>
  <section className="editorial-section" style={{paddingTop:0}}><div className="container"><div className="profiles-spread glass-surface content-group archive-group"><Link className="profile-feature" href="/drivers"><div><span className="eyebrow">{season} 车手档案</span><h3>了解每一位竞争者</h3><p>赛季积分、车手表现与所属车队 ↗</p></div></Link><Link className="profile-feature" href="/teams"><div><span className="eyebrow">{season} 车队档案</span><h3>从制造商到领奖台</h3><p>车队阵容、总积分与分站胜绩 ↗</p></div></Link></div></div></section>
  <section className="editorial-section" style={{paddingTop:0}}><div className="container"><div className="tools-spread glass-surface"><div className="tool-ai"><span className="eyebrow">tikeai · 赛事分析</span><h2>把问题交给你的赛事助手</h2><p>{seasonEnded ? '回顾 2026 赛季战绩、探讨 2027 新赛季规则与赛历，在可追溯的数据中理解比赛。' : '赛程、积分、车手与比赛规则。在可追溯的数据中理解比赛。'}</p><AISearchBox/><AIAccountHint/></div><div className="tool-live"><span className="eyebrow">{seasonEnded ? 'tikeai · 休赛期归档与互动' : 'tikeai LIVE TIMING · 实时数据'}</span><h2>{seasonEnded ? '成绩归档与引擎声浪' : '跟随每一节比赛'}</h2><p>{seasonEnded ? '休赛期可在赛事中心翻阅 2026 全季 23 站已收录成绩，或前往 Acoustic Rev 体验 V10/V8/V6 引擎声浪与直线加速赛。' : '赛程、北京时间倒计时与已收录成绩。完整实时计时的可用范围会明确标注。'}</p><div className="tool-live-links"><Link prefetch={false} href="/live" className="text-link">进入实时赛事中心 ↗</Link>{seasonEnded && <Link href="/rev" className="text-link">进入声浪室 ↗</Link>}</div><div className="live-circuit-preview" aria-hidden="true"><CircuitTrace circuitId={meeting.circuitId} season={season} meetingName={meeting.name}/></div></div></div></div></section>
 </>;
}

async function PreviousRace() {
 const cover = await loadCover();
 const previousRace = (await loadLastRace(cover.season)).data;
 const seasonEnded = isCoverSeasonEnded(cover, Date.now());
 return <>  {previousRace&&<section className="editorial-section section-secondary"><div className="container"><div className="home-recap glass-surface"><div className="section-head"><div><span className="eyebrow">{seasonEnded ? `${cover.season} 收官站回顾` : '上一站回顾'}</span><h2>{previousRace.nameZh||previousRace.name}</h2></div></div><div className="home-history"><div><small>正赛冠军</small><strong>{previousRace.winner?.name||'暂无数据'}</strong><span>{previousRace.winner?.team}</span></div><div><small>{previousRace.pole?'杆位得主':previousRace.startingGridP1?'正赛发车首位（非杆位确认）':'排位首位（杆位待核实）'}</small><strong>{previousRace.pole?.name||previousRace.startingGridP1?.name||previousRace.qualifyingP1?.name||'暂无数据'}</strong><span>{previousRace.pole?.team||previousRace.startingGridP1?.team||previousRace.qualifyingP1?.team}</span></div><div><small>本场最快圈速</small><strong>{previousRace.fastestLap?.name||'暂无数据'}</strong><span>{previousRace.fastestLap?.lapTime}{previousRace.fastestLap?.lap?<> · 第 {previousRace.fastestLap.lap} 圈</>:null}</span></div></div><div className="source-links">{previousRace.sourceUrls?.raceResult&&<a target="_blank" rel="noopener noreferrer" href={previousRace.sourceUrls.raceResult}>官方正赛赛果 ↗</a>}{previousRace.sourceUrls?.qualifying&&<a target="_blank" rel="noopener noreferrer" href={previousRace.sourceUrls.qualifying}>官方排位成绩 ↗</a>}{previousRace.sourceUrls?.fastestLaps&&<a target="_blank" rel="noopener noreferrer" href={previousRace.sourceUrls.fastestLaps}>官方最快圈成绩 ↗</a>}</div></div></div></section>}</>;
}

function CoverPending(){return <div className="home-loading" role="status"><div className="race-cover"><div className="race-cover-copy"><p className="race-cover-series"><i aria-hidden="true"/>世界一级方程式锦标赛</p><div className="race-status">分站数据同步中</div><h1>下一站大奖赛</h1><p className="race-cover-subtitle">正在读取真实赛程与赛道信息…</p><div className="cover-countdown"><p className="data-note">开赛时间以实际公布的赛程为准。</p></div><div className="cover-actions"><Link href="/races" className="btn-primary">查看赛历 ↗</Link></div></div><div className="race-cover-visual" style={{minHeight:380,display:'grid',placeItems:'center'}}><span className="data-note" style={{color:'#62656b'}}>赛道档案加载中</span></div></div></div>}
export default function HomePage(){return <div className="editorial-home"><div className="container"><Suspense fallback={<CoverPending/>}><Cover/></Suspense></div><Suspense fallback={<div className="container home-pending-sections" role="status">正在准备我的围场…</div>}><MyPaddock/></Suspense><Suspense fallback={null}><Cockpit/></Suspense><Suspense fallback={<div className="home-pending-sections" role="status">正在同步赛季积分…</div>}><Championship/></Suspense><Suspense fallback={null}><CalendarAndTools/></Suspense><Suspense fallback={null}><PreviousRace/></Suspense><AutoRefresher/></div>}
