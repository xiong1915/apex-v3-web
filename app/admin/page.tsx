// app/admin/page.tsx
'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { GlassCard, GlassButton } from '@/components/glass';
import { formatBeijingDisplay } from '@/lib/f1/time';
import { AdminAIMonitor } from '@/components/admin-ai-monitor';
import type { AdminSyncResult, AdminUserItem } from '@/lib/admin/service';

const syncLabels: Record<string, string> = { calendar: '赛历', drivers: '车手积分', constructors: '车队积分', lastResult: '最近正赛成绩' };
const sourceLabels: Record<string, string> = { live: '上游数据', cache: '缓存数据', lkg: '可用快照', unavailable: '暂不可用' };
const formatTime = (value?: string) => value ? formatBeijingDisplay(value) : '暂无记录';

type AdminTab = 'overview' | 'users' | 'ai' | 'f1';
const adminTabs = [{id:'overview',label:'网站概览',short:'概览',description:'服务状态、发布版本与数据更新时间。'}, {id:'users',label:'用户管理',short:'用户',description:'查询账号、验证状态和关联的 AI 记录。'}, {id:'ai',label:'AI 监控与用量',short:'AI 监控',description:'查看运行指标和请求记录。'}, {id:'f1',label:'F1 数据调度',short:'F1 调度',description:'核对数据状态，按需重新同步。'}] as const;
function tabFromLocation():AdminTab {const value=new URLSearchParams(window.location.search).get('tab');return adminTabs.some(tab=>tab.id===value)?value as AdminTab:'overview';}

function AdminNavIcon({tab}:{tab:AdminTab}) {
  const paths:Record<AdminTab,React.ReactNode>={
    overview:<><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></>,
    users:<><circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 4v3"/></>,
    ai:<><path d="M3 12h4l3-7 4 14 3-7h4"/></>,
    f1:<><path d="M4 20V4m0 1c5-4 11 4 16 0v10c-5 4-11-4-16 0"/></>
  };
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[tab]}</svg>;
}

export default function AdminPage() {
  const router = useRouter();

  const [authError, setAuthError] = useState<string | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminUser, setAdminUser] = useState<any>(null);

  // Tab State
  const [currentTab, setCurrentTab] = useState<AdminTab>('overview');
  const [selectedAuditUserId, setSelectedAuditUserId] = useState<string | undefined>(undefined);
  const [userSearch,setUserSearch]=useState('');
  const [userVerification,setUserVerification]=useState('all');
  const [userPage,setUserPage]=useState(1);
  const [updatedAt,setUpdatedAt]=useState<Partial<Record<AdminTab,string>>>({});

  // Data States (全部读取真实数据)
  const [overviewData, setOverviewData] = useState<any>(null);
  const [usersData, setUsersData] = useState<any>(null);
  const [loadedUsersQuery, setLoadedUsersQuery] = useState('');
  const [aiData, setAiData] = useState<any>(null);
  const [autoRefreshAI, setAutoRefreshAI] = useState(false);
  const [f1Data, setF1Data] = useState<any>(null);

  const [dataErrors, setDataErrors] = useState<Partial<Record<AdminTab, string>>>({});
  const permissionGeneration = useRef(0);
  const clearPrivateData = useCallback(() => {
    permissionGeneration.current++;
    setOverviewData(null); setUsersData(null); setAiData(null); setF1Data(null);
    setAutoRefreshAI(false);
    setUpdatedAt({});setSelectedAuditUserId('');setDataErrors({});
  }, []);

  const syncInFlight = useRef(false);
  // F1 Manual Sync
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<AdminSyncResult | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  const denyAccess = useCallback((status: number) => {
    clearPrivateData();
    setIsAdmin(false);
    setAdminUser(null);
    if (status === 401) router.replace('/login?returnUrl=/admin');
  }, [clearPrivateData, router]);

  useEffect(() => {
    const controller = new AbortController();
    async function checkAccess() {
      try {
        const response = await fetch('/api/admin/access', { cache: 'no-store', signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          denyAccess(response.status);
          return;
        }
        const data = await response.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (!response.ok || !data.user?.id) {
          setAuthError(data.error || '管理员身份服务暂不可用');
          return;
        }
        setCurrentTab(tabFromLocation());
        setAdminUser(data.user);
        setIsAdmin(true);
      } catch {
        if (!controller.signal.aborted) setAuthError('身份服务连接失败，请重试');
      } finally {
        if (!controller.signal.aborted) setCheckingAuth(false);
      }
    }
    void checkAccess();
    return () => controller.abort();
  }, [denyAccess]);

  const loadedTabs = useRef(new Set<AdminTab>());
  const pendingTabs = useRef(new Map<AdminTab, AbortController>());
  const [loadingTabs, setLoadingTabs] = useState<Partial<Record<AdminTab, boolean>>>({});

  const loadData = useCallback(async (tab: AdminTab, query?: URLSearchParams | null, replacePending = false) => {
    if (!isAdmin || (tab !== 'users' && !replacePending && pendingTabs.current.has(tab))) return;
    pendingTabs.current.get(tab)?.abort();
    const generation = permissionGeneration.current;
    const controller = new AbortController();
    pendingTabs.current.set(tab, controller);
    loadedTabs.current.add(tab);
    setLoadingTabs(previous => ({ ...previous, [tab]: true }));
    const assign = { overview: setOverviewData, users: setUsersData, ai: setAiData, f1: setF1Data };
    try {
      const response = await fetch('/api/admin/' + tab + (query ? '?' + query : ''), { cache: 'no-store', signal: controller.signal });
      if (generation !== permissionGeneration.current || controller.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        denyAccess(response.status);
        return;
      }
      const data = await response.json().catch(() => ({}));
      if (generation !== permissionGeneration.current || controller.signal.aborted) return;
      if (!response.ok) throw Error(data.error || '后台数据读取失败');
      assign[tab](data);
      if (tab === 'users' && query) setLoadedUsersQuery(query.toString());
      setUpdatedAt(previous => ({ ...previous, [tab]: new Date().toISOString() }));
      setDataErrors(previous => {
        const next = { ...previous };
        delete next[tab];
        return next;
      });
    } catch (error) {
      if (generation === permissionGeneration.current && !controller.signal.aborted) {
        setDataErrors(previous => ({ ...previous, [tab]: error instanceof Error ? error.message : '读取失败，请重试' }));
      }
    } finally {
      if (pendingTabs.current.get(tab) === controller) {
        pendingTabs.current.delete(tab);
        setLoadingTabs(previous => ({ ...previous, [tab]: false }));
      }
    }
  }, [isAdmin, denyAccess]);

  useEffect(() => {
    if (isAdmin && currentTab !== 'users' && !loadedTabs.current.has(currentTab)) void loadData(currentTab);
  }, [isAdmin, currentTab, loadData]);

  useEffect(() => {
    const requests = pendingTabs.current;
    return () => { requests.forEach(controller => controller.abort()); requests.clear(); };
  }, []);

  useEffect(() => {
    if (!autoRefreshAI || currentTab !== 'ai' || !isAdmin) return;
    const timer = setInterval(() => { if (!document.hidden) void loadData('ai'); }, 30000);
    return () => clearInterval(timer);
  }, [autoRefreshAI, currentTab, isAdmin, loadData]);

  const usersQuery = new URLSearchParams({ page: String(userPage), q: userSearch, verification: userVerification }).toString();
  const readUsers = useCallback(() => {
    void loadData('users', new URLSearchParams(usersQuery));
  }, [usersQuery, loadData]);

  useEffect(() => {
    if (!isAdmin || currentTab !== 'users') return;
    const delay = setTimeout(readUsers, 250);
    return () => {
      clearTimeout(delay);
      pendingTabs.current.get('users')?.abort();
      pendingTabs.current.delete('users');
    };
  }, [isAdmin, currentTab, readUsers]);

  const refreshTab = () => {
    if (currentTab === 'users') readUsers();
    else void loadData(currentTab);
  };
  const loading = Boolean(loadingTabs[currentTab]);

  // 4. 手动同步 F1 数据
  const handleTriggerF1Sync = async () => {
    if(syncInFlight.current)return;
    if (!isAdmin) return;

    const generation = permissionGeneration.current;
    syncInFlight.current=true;setSyncing(true);
    setSyncResult(null);

    try {
      const res = await fetch('/api/admin/f1', { method: 'POST' });
      if (generation !== permissionGeneration.current) return;
      if (res.status === 401 || res.status === 403) {
        denyAccess(res.status);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (generation !== permissionGeneration.current) return;
      setSyncResult({
        success: res.ok,
        outcome: data.outcome || (res.ok ? 'success' : 'failure'),
        message: data.message || data.error || '同步结果未返回',
        details: data.details
      });
      const cooldown = data.cooldownRemaining || (data.details?.summary ? 30 : 0);
      if (cooldown > 0) setCooldownSeconds(cooldown);
      if (data.details?.summary) {
        void loadData('f1', null, true);
        if (loadedTabs.current.has('overview')) void loadData('overview', null, true);
      }
    } catch {
      if (generation !== permissionGeneration.current) return;
      setSyncResult({ success: false, outcome: 'failure', message: '无法联系服务器，请稍后重试' });
    } finally {
      syncInFlight.current=false;setSyncing(false);
    }
  };

  // 倒计时计时器
  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const t = setInterval(() => {
      setCooldownSeconds(prev => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldownSeconds]);

  const selectTab=useCallback((tab:AdminTab,auditUserId?:string)=>{
    setCurrentTab(tab);setSelectedAuditUserId(auditUserId);
    window.scrollTo({top:0,behavior:'instant'});
    const url=new URL(window.location.href);
    if(url.searchParams.get('tab')!==tab){url.searchParams.set('tab',tab);history.pushState(null,'',url.pathname+url.search);}
  },[]);
  useEffect(()=>{
    const restore=()=>{setCurrentTab(tabFromLocation());setSelectedAuditUserId('');};
    window.addEventListener('popstate',restore);return()=>window.removeEventListener('popstate',restore);
  },[]);
  const usersQueryPending = usersQuery !== loadedUsersQuery;
  const shownUsers: AdminUserItem[] = usersQueryPending ? [] : usersData?.users || [];
  const userPages = Math.max(userPage, Math.ceil((usersData?.total || 0) / 20));
  const canNextUserPage = usersData?.hasNext ?? userPage < userPages;
  const activeTab=adminTabs.find(tab=>tab.id===currentTab)!;
  const hasCurrentData={overview:overviewData,users:usersData,ai:aiData,f1:f1Data}[currentTab];
  const onNavKey=(event:React.KeyboardEvent<HTMLElement>)=>{
    const buttons=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
    const index=buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:['ArrowRight','ArrowDown'].includes(event.key)?(index+1)%buttons.length:['ArrowLeft','ArrowUp'].includes(event.key)?(index+buttons.length-1)%buttons.length:-1;
    if(next>=0){event.preventDefault();buttons[next].focus();buttons[next].click();}
  };
  if (authError) return <div className="page-shell container" role="alert"><p>{authError}</p><button className="btn-primary" onClick={() => window.location.reload()}>重试连接</button></div>;

  if (checkingAuth) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div role="status" style={{ color: 'var(--text-muted)', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--accent-red)' }}></span>
          正在校验 tikeai Control 管理员权限...
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
        <GlassCard style={{ padding: '36px', maxWidth: '420px', textAlign: 'center', borderRadius: '20px' }}>
          <div style={{ fontSize: '32px', marginBottom: '12px' }}>🔒</div>
          <h2 style={{ fontSize: '20px', fontWeight: 800, marginBottom: '8px' }}>访问被拒绝 (403 Forbidden)</h2>
          <p style={{ fontSize: '13px', color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: '24px' }}>
            tikeai Control 为单人私人网站管理中枢，当前登录账号无权访问此页面。
          </p>
          <Link href="/">
            <GlassButton variant="primary" style={{ width: '100%' }}>返回首页</GlassButton>
          </Link>
        </GlassCard>
      </div>
    );
  }

  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'flex',
        flexDirection: 'column'
      }}
      className="admin-page-container"
    >
      <header className="admin-header">
        <Link href="/" className="admin-brand">tikeai <span>管理后台</span></Link>
        <div className="admin-header-actions"><span className="admin-access" data-verified={true}>管理员已登录</span>
          <Link href="/">返回网站 ↗</Link>
        </div>
      </header>
      <div className="admin-layout">
        <aside className="admin-sidebar"><p>工作区</p><nav className="admin-tabs" aria-label="后台栏目" onKeyDown={onNavKey}>
          {adminTabs.map(tab=><button key={tab.id} onClick={()=>selectTab(tab.id)} aria-pressed={currentTab===tab.id}><AdminNavIcon tab={tab.id}/>{tab.label}</button>)}
        </nav><div className="admin-account"><small>当前账号</small><span>{adminUser?.email||'管理员'}</span><Link href="/system">系统诊断 ↗</Link></div></aside>
        <div className="admin-workspace" aria-label={activeTab.label}>
          <div className="admin-page-heading"><div><span className="admin-breadcrumb">管理后台 / {activeTab.short}</span><h1>{activeTab.label}</h1><p>{activeTab.description}</p></div>
            {currentTab!=='ai'&&<div className="admin-refresh"><small aria-live="polite">{updatedAt[currentTab]?`最近读取 ${formatBeijingDisplay(updatedAt[currentTab]!)}`:'尚未读取数据'}</small><button className="admin-button" onClick={refreshTab} disabled={loading}>{loading?'正在读取…':'刷新当前栏目'}</button></div>}
          </div>
          {dataErrors[currentTab]&&currentTab!=='ai'&&<div role="alert" className="admin-notice error"><strong>{dataErrors[currentTab]}</strong>{hasCurrentData&&<p>保留上次成功读取的数据，以下内容可能不是最新状态。</p>}<button className="admin-button" onClick={refreshTab} disabled={loading}>重试读取</button></div>}
          {loading&&!hasCurrentData&&currentTab!=='ai'&&<div className="admin-panel admin-empty" role="status">正在读取{activeTab.short}数据…</div>}
          {currentTab==='overview'&&overviewData&&<section className="admin-panel admin-system-panel">
            <div className="admin-panel-heading">
              <h2>运行检查</h2>
              <span className="admin-status" data-state={overviewData.health?.status||'unknown'}>
                {overviewData.health?.status==='healthy'?'数据与存储检查通过':overviewData.health?.status==='offline'?'赛事数据不可用':'运行状态需核对'}
              </span>
            </div>
            {overviewData.f1?.errorMessage&&<p className="admin-notice error" role="alert">{overviewData.f1.errorMessage}</p>}
            <dl className="admin-facts">
              <div><dt>存储读取</dt><dd>{overviewData.health?.storageConnected===true?'成功':overviewData.health?.storageConnected===false?'失败':'未报告'}</dd></div>
              <div><dt>赛事数据来源</dt><dd>{sourceLabels[overviewData.f1?.source]||'未报告'}</dd></div>
              <div><dt>快照更新时间</dt><dd>{formatTime(overviewData.f1?.lastSyncTime)}</dd></div>
              <div><dt>最近同步尝试</dt><dd>{formatTime(overviewData.f1?.lastAttemptAt)}</dd></div>
              <div><dt>最近运行检查</dt><dd>{formatTime(overviewData.health?.checkedAt)}</dd></div>
            </dl>
            <div className="admin-system-actions">
              <button type="button" className="admin-button" onClick={()=>selectTab('f1')}>查看赛事同步</button>
              <Link className="admin-button" href="/system">公开系统状态</Link>
            </div>
            <details className="admin-system-details">
              <summary>版本与运行环境</summary>
              <dl className="admin-facts">
                <div><dt>发布版本</dt><dd className="admin-mono">{overviewData.deployment?.buildId||'未报告'}</dd></div>
                <div><dt>运行环境</dt><dd>{overviewData.deployment?.vercelEnv||overviewData.deployment?.environment||'未报告'}</dd></div>
                <div><dt>构建时间</dt><dd>{formatTime(overviewData.deployment?.deployedAt)}</dd></div>
                <div><dt>存储引擎</dt><dd>{overviewData.health?.storageProvider||'未报告'}</dd></div>
              </dl>
            </details>
          </section>}
          {currentTab==='users'&&usersData&&<section className="admin-panel admin-users">
            <div className="admin-panel-heading"><h2>注册用户 <span className="admin-count">{usersData.total??'—'}</span></h2><span>{usersQueryPending ? '正在更新列表' : '当前载入 ' + shownUsers.length + ' 位'}</span></div>
            <div className="admin-filter-bar"><label>搜索用户<input type="search" aria-label="搜索用户" value={userSearch} onChange={e=>{setUserSearch(e.target.value);setUserPage(1);}} placeholder="邮箱、名称或用户 ID"/></label><label>邮箱验证状态<select value={userVerification} onChange={e=>{setUserVerification(e.target.value);setUserPage(1);}}><option value="all">全部状态</option><option value="verified">已验证</option><option value="pending">待验证</option></select></label>{(userSearch||userVerification!=='all')&&<button className="admin-button" onClick={()=>{setUserSearch('');setUserVerification('all');setUserPage(1);}}>清除筛选</button>}</div>
            <div className="admin-table-scroll" role="region" aria-label="用户列表" tabIndex={0}><table role="table"><caption className="sr-only">注册用户及账号状态</caption><thead role="rowgroup"><tr role="row">{['用户','角色','邮箱验证','登录来源','注册时间','操作'].map(label=><th role="columnheader" scope="col" key={label}>{label}</th>)}</tr></thead><tbody role="rowgroup">{shownUsers.map(user=><tr role="row" key={user.id}><th role="rowheader" scope="row"><strong>{user.displayName||user.email}</strong>{user.displayName&&<span>{user.email}</span>}<small className="admin-mono">{user.id}</small></th><td role="cell" data-label="角色">{user.role||'未报告'}</td><td role="cell" data-label="邮箱验证"><span className="admin-status" data-state={user.isVerified?'healthy':'pending'}>{user.isVerified?'已验证':'待激活'}</span></td><td role="cell" data-label="登录来源">{user.provider||'未报告'}</td><td role="cell" data-label="注册时间" className="admin-date">{formatBeijingDisplay(user.createdAt)}</td><td role="cell" className="admin-user-action"><button className="admin-button" onClick={()=>selectTab('ai',user.id)} aria-label={`查看 ${user.email} 的 AI 请求`}>查看请求 <span aria-hidden="true">↗</span></button></td></tr>)}{!shownUsers.length&&<tr role="row"><td role="cell" colSpan={6} className="admin-empty">{usersQueryPending ? (dataErrors.users ? '筛选结果暂不可用' : '正在读取用户…') : userSearch.trim() || userVerification!=='all' ? '没有符合筛选条件的用户' : '暂无注册用户'}</td></tr>}</tbody></table></div>
            <div className="admin-pagination"><span>{!usersQueryPending && '匹配 ' + usersData.total + ' 位 · '}第 {userPage} 页</span><div><button className="admin-button" disabled={loading||userPage<=1} onClick={()=>setUserPage(userPage-1)}>上一页</button><button className="admin-button" disabled={loading||usersQueryPending||!canNextUserPage} onClick={()=>setUserPage(userPage+1)}>下一页</button></div></div>
          </section>}
          {currentTab==='ai'&&<AdminAIMonitor data={aiData} loading={loading} error={dataErrors.ai||null} refresh={()=>void loadData('ai')} automatic={autoRefreshAI} setAutomatic={setAutoRefreshAI} users={usersData?.users} initialUserId={selectedAuditUserId} onUnauthorized={denyAccess}/>}
          {currentTab==='f1'&&f1Data&&<section className="admin-panel admin-system-panel">
            <div className="admin-panel-heading"><h2>赛事同步 <small>{f1Data.season} 赛季</small></h2><span className="admin-status" data-state={f1Data.upstreamSyncSuccess===false?'offline':f1Data.upstreamSyncSuccess===true?'healthy':'pending'}>{f1Data.upstreamSyncSuccess===false?'最近同步失败':f1Data.upstreamSyncSuccess===true?'最近同步成功':'同步状态待核实'}</span></div>
            <dl className="admin-facts">
              <div><dt>当前来源</dt><dd>{sourceLabels[f1Data.source]||'未报告'}</dd></div>
              <div><dt>快照更新时间</dt><dd>{formatTime(f1Data.updatedAt)}</dd></div>
              <div><dt>最近同步尝试</dt><dd>{formatTime(f1Data.lastAttemptAt)}</dd></div>
              <div><dt>积分统计范围</dt><dd>{f1Data.cutoffDesc||'待核实'}{f1Data.cutoffVerified?' · 已核实':''}</dd></div>
            </dl>
            <div className="admin-sync-action">
              <div><strong>手动同步</strong><p>重新获取赛历、积分和最近赛果。</p></div>
              <button className="admin-button primary" onClick={handleTriggerF1Sync} disabled={syncing||cooldownSeconds>0}>
                {syncing?'正在同步…':cooldownSeconds>0?'冷却中（'+cooldownSeconds+' 秒）':'立即手动同步'}
              </button>
            </div>
            {syncResult&&<div className="admin-sync-result">
              <p role={syncResult.outcome==='success'?'status':'alert'} className={'admin-notice '+(syncResult.outcome==='success'?'':'error')}>{syncResult.message}</p>
              {syncResult.details?.summary&&<dl className="admin-facts">
                {Object.entries(syncResult.details.summary).map(([key,row])=><div key={key}>
                  <dt>{syncLabels[key]||key}</dt>
                  <dd>{row.success?'已同步':sourceLabels[row.source||'']||'未成功'}{row.updatedAt?' · '+formatTime(row.updatedAt):''}</dd>
                </div>)}
              </dl>}
            </div>}
          </section>}
        </div>
      </div>

      <nav className="mobile-admin-bottom-nav" aria-label="后台移动导航" onKeyDown={onNavKey}>{adminTabs.map(tab=><button key={tab.id} onClick={()=>selectTab(tab.id)} aria-pressed={currentTab===tab.id}><AdminNavIcon tab={tab.id}/><span>{tab.short}</span></button>)}</nav>
    </div>
  );
}
