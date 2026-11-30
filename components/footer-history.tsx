'use client';

import { useEffect, useRef, useState, type ComponentType } from 'react';
import type { FooterHistoryVersion } from './footer-history-table';

export function FooterHistory({ count, current }: { count: number; current: FooterHistoryVersion }) {
  const details = useRef<HTMLDetailsElement>(null);
  const requested = useRef(false);
  const [Table, setTable] = useState<ComponentType<{ current: FooterHistoryVersion }> | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');

  async function loadHistory() {
    if (requested.current) return;
    requested.current = true;
    setState('loading');
    try {
      const { FooterHistoryTable } = await import('./footer-history-table');
      setTable(() => FooterHistoryTable);
    } catch {
      requested.current = false;
      setState('failed');
    }
  }

  useEffect(() => {
    if (details.current?.open) void loadHistory();
  }, []);

  return (
    <details
      className="footer-history"
      id="upgrade-history"
      ref={details}
      onToggle={event => { if (event.currentTarget.open) void loadHistory(); }}
    >
      <summary><span>升级历史</span><small>从首次建仓开始 · {count} 次更新 · 当前 {current.id}</small></summary>
      {Table && <Table current={current} />}
      {!Table && state === 'loading' && <p role="status" className="history-caption">正在读取升级历史…</p>}
      {!Table && state === 'failed' && <div className="history-caption">
        <p role="alert">升级历史暂时无法加载。</p>
        <button type="button" className="btn-secondary" onClick={() => void loadHistory()}>重试</button>
      </div>}
      <a className="history-github" href="https://github.com/xiong1915/apex-v3-web/commits/main/" target="_blank" rel="noopener noreferrer">查看 GitHub 完整提交记录 ↗</a>
    </details>
  );
}
