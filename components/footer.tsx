import Link from 'next/link';
import {AILink} from './ai-link';
import {releaseHistory} from '@/lib/release-history';
import {BUILD_ID,BUILD_SHA,BUILD_TIMESTAMP,BUILD_SUBJECT} from '@/lib/build-info';
import { FooterHistory } from './footer-history';

const currentVersion = { id: BUILD_ID, sha: BUILD_SHA, timestamp: BUILD_TIMESTAMP, subject: BUILD_SUBJECT };

export function Footer(){return <footer className="site-footer"><div className="container"><div className="footer-top"><div><h2>tikeai<span style={{color:'var(--accent-red)'}}> /</span></h2><p>一级方程式赛事、数据与赛事分析。<br/>保持好奇，读懂比赛。</p></div><nav aria-label="页脚赛事导航"><span>赛事与档案</span><Link href="/races">赛季日历</Link><Link href="/standings">锦标赛积分</Link><Link href="/drivers">车手档案</Link><Link href="/teams">车队档案</Link></nav><nav aria-label="页脚工具导航"><span>工具与账户</span><AILink>tikeai</AILink><Link prefetch={false} href="/live">实时数据</Link><Link href="/system">数据状态</Link><Link href="/login">账户登录</Link><a href="https://tike1099.cc.cd" target="_blank" rel="noopener noreferrer">tike日报</a></nav></div><div className="footer-bottom"><span>非官方 F1 数据项目，与 FIA、Formula 1 及各参赛车队无商业隶属关系。赛道资产沿用项目既有 MIT 许可。</span><span className="mono">tikeai · 北京时间 UTC+8</span></div><FooterHistory count={releaseHistory.length + 1} current={currentVersion}/></div></footer>}
