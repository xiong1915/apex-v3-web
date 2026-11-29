'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatBeijingDisplay } from '@/lib/f1/time';
import type { AIChatLogRecord } from '@/lib/admin/ai-chat-logs';

const outcomes = { success: '完成', error: '异常', timeout: '超时', cancelled: '已取消' };
const pageSize = 20;

export interface AdminAIChatLogsProps {
  users?: Array<{ id: string; email: string; displayName?: string }>;
  initialUserId?: string;
  onUnauthorized?: (status: number) => void;
}

export function AdminAIChatLogs({ users = [], initialUserId, onUnauthorized }: AdminAIChatLogsProps) {
  const [selectedUserId, setSelectedUserId] = useState(initialUserId || '');
  const [page, setPage] = useState(1);
  const [logs, setLogs] = useState<AIChatLogRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const request = useRef<AbortController | null>(null);
  const denied = useRef(onUnauthorized);
  denied.current = onUnauthorized;

  useEffect(() => {
    if (initialUserId) {
      setSelectedUserId(initialUserId);
      setPage(1);
    }
  }, [initialUserId]);

  const load = useCallback(async (userId: string, number: number) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ limit: String(pageSize), offset: String((number - 1) * pageSize) });
    if (userId) params.set('userId', userId);
    try {
      const response = await fetch('/api/admin/ai/logs?' + params, { cache: 'no-store', signal: controller.signal });
      if (controller.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        setLogs([]);
        denied.current?.(response.status);
        return;
      }
      const data = await response.json().catch(() => ({}));
      if (controller.signal.aborted) return;
      if (!response.ok) throw Error(data.error || '请求记录暂不可用');
      setLogs(Array.isArray(data.logs) ? data.logs : []);
      setTotal(typeof data.total === 'number' ? data.total : 0);
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : '请求记录暂不可用');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLogs([]);
    void load(selectedUserId, page);
    return () => request.current?.abort();
  }, [selectedUserId, page, load]);

  const options = useMemo(() => {
    const items = new Map(users.map(user => [user.id, user.displayName || user.email]));
    for (const item of logs) items.set(item.userId, item.userDisplayName || item.userEmail);
    if (selectedUserId && !items.has(selectedUserId)) items.set(selectedUserId, '所选用户');
    return [...items];
  }, [users, logs, selectedUserId]);

  const query = search.trim().toLowerCase();
  const visible = logs.filter(log => !query || [log.userEmail, log.userDisplayName, log.model, outcomes[log.outcome]]
    .some(value => value?.toLowerCase().includes(query)));
  const pages = Math.max(1, Math.ceil(total / pageSize));

  return <section className="admin-panel admin-users admin-audit">
    <div className="admin-panel-heading">
      <div><h2>AI 请求记录</h2><p>按账号和时间查看请求结果、耗时和模型。</p></div>
      <button type="button" className="admin-button" disabled={loading} onClick={() => void load(selectedUserId, page)}>刷新记录</button>
    </div>
    <div className="admin-filter-bar">
      <label>目标用户<select value={selectedUserId} onChange={event => { setSelectedUserId(event.target.value); setPage(1); }}>
        <option value="">全部用户</option>
        {options.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      <label>筛选本页<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="邮箱、模型或结果"/></label>
    </div>
    {error && <p className="admin-notice error" role="alert">{error}</p>}
    <div className="admin-table-scroll" role="region" aria-label="请求记录列表" tabIndex={0}>
      <table>
        <thead><tr><th scope="col">用户</th><th scope="col">结果</th><th scope="col">模型</th><th scope="col">耗时</th><th scope="col">估算用量</th><th scope="col">时间</th></tr></thead>
        <tbody>
          {visible.map(log => <tr key={log.id}>
            <th scope="row"><strong>{log.userDisplayName || log.userEmail}</strong>{log.userDisplayName && <span>{log.userEmail}</span>}</th>
            <td data-label="结果">{outcomes[log.outcome] || '待核实'}</td><td data-label="模型">{log.model}</td>
            <td data-label="耗时">{log.durationMs} ms</td><td data-label="估算用量">{log.tokensEstimated}</td>
            <td data-label="时间">{formatBeijingDisplay(log.createdAt)}</td>
          </tr>)}
          {!visible.length && <tr><td colSpan={6} className="admin-empty">{loading?'正在读取记录…':'当前没有匹配记录'}</td></tr>}
        </tbody>
      </table>
    </div>
    <div className="admin-pagination"><span>第 {page} / {pages} 页 · {total} 条请求</span><div>
      <button type="button" className="admin-button" disabled={loading || page<=1} onClick={() => setPage(page-1)}>上一页</button>
      <button type="button" className="admin-button" disabled={loading || page>=pages} onClick={() => setPage(page+1)}>下一页</button>
    </div></div>
  </section>;
}
