// app/ai/page.tsx
'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AIMessage, AISource, AIFactCard } from '@/lib/ai/types';
import { GlassComposer, GlassButton } from '@/components/glass';
import { MarkdownRenderer } from '@/components/markdown_renderer';
import { fetchCurrentSession } from '@/lib/auth/client';
import { consumeAIStream } from '@/lib/ai/client-stream';
import type { ChatTurn } from '@/lib/ai/conversation-types';
import { useConversationHistory } from '@/lib/ai/use-conversation-history';
import { buildChatContext } from '@/lib/ai/chat-context';
import { ConversationSidebar } from '@/components/conversation-sidebar';

export type AIStatus =
  | 'idle'
  | 'composing'
  | 'submitting'
  | 'streaming'
  | 'completed'
  | 'error'
  | 'aborted'
  | 'rate_limited'
  | 'offline';

const PROMPT_SUGGESTIONS = [
  '2026 赛季当前车手积分榜前五名是谁？',
  '新加坡大奖赛正赛几点开赛？包含冲刺赛吗？',
  '解释一下什么是 Undercut 战术以及它的成功前提',
  '谁是上一场大奖赛的分站冠军？'
];

export default function AIPage() {
  return <React.Suspense fallback={<div className="loading-state" role="status"><h2>正在打开 AI…</h2><p>正在准备对话界面，请稍候。</p></div>}><AIWorkspace/></React.Suspense>;
}

function AIWorkspace() {
  const searchParams = useSearchParams();
  const draftQuestion = (searchParams.get('draft') || '').trim().slice(0, 2000);
  const queryQuestion = searchParams.get('q') || searchParams.get('prompt') || '';
  const draftHandledRef = useRef('');
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [status, setStatus] = useState<AIStatus>('idle');
  const [streamingContent, setStreamingContent] = useState('');
  const [streamingSources, setStreamingSources] = useState<AISource[]>([]);
  const [streamingFactCard, setStreamingFactCard] = useState<AIFactCard | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastFailedInput, setLastFailedInput] = useState<string | null>(null);
  const [isFocused, setIsFocused] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [accountId, setAccountId] = useState('');
  const accountRef = useRef('');
  const recoveryRef = useRef({messages: [] as ChatTurn[], input: ''});
  recoveryRef.current = {messages, input};
  const accountDrafts = useRef(new Map<string, {messages: ChatTurn[]; input: string}>());
  const [historyOpen, setHistoryOpen] = useState(false);
  const [responseMode, setResponseMode] = useState('自动选择事实快答或深度分析');
  const [streamingStage, setStreamingStage] = useState('正在核对资料并准备回答…');
  const [retrievalTimeMs, setRetrievalTimeMs] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeHistory = useCallback(() => setHistoryOpen(false), []);
  const isGenerating = status === 'submitting' || status === 'streaming';

  const router = useRouter();
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const userScrolledUpRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const submissionLockRef = useRef(false);
  const initialPromptHandledRef = useRef(false);
  const isComposingRef = useRef(false); // 中文输入法组合保护
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const replaceConversationMessages = useCallback((turns: ChatTurn[]) => {
    setMessages(turns);
    setErrorMessage(null);
    setLastFailedInput(null);
    setStreamingContent('');
    setStreamingSources([]);
    setStreamingFactCard(null);
    setStatus('idle');
    setResponseMode('自动选择事实快答或深度分析');
    setStreamingStage('正在核对资料并准备回答…');
    setRetrievalTimeMs(null);
    userScrolledUpRef.current = false;
  }, []);
  const history = useConversationHistory(!authChecking, messages, replaceConversationMessages, isGenerating, submissionLockRef, accountId);

  // 校验登录状态：未登录访问自动跳转登录页，并保留提问输入
  useEffect(() => {
    let mounted = true;
    let revision = 0;
    const verify = () => {
      const current = ++revision;
      setAuthChecking(true);
      fetchCurrentSession().then(({ user, error }) => {
        if (!mounted || current !== revision) return;
        if (error) { const pending = abortControllerRef.current; abortControllerRef.current = null; pending?.abort(); submissionLockRef.current = false; setAuthError(error); return; }
        setAuthError(null);
        if (accountRef.current !== (user?.id || '')) {
          const pending = abortControllerRef.current;
          abortControllerRef.current = null;
          pending?.abort();
          submissionLockRef.current = false;
          const oldOwner = accountRef.current;
          if (oldOwner && (recoveryRef.current.messages.length || recoveryRef.current.input)) {
            accountDrafts.current.set(oldOwner, recoveryRef.current);
          }
          const recovered = user?.id ? accountDrafts.current.get(user.id) : undefined;
          replaceConversationMessages(recovered?.messages || []);
          setInput(recovered?.input || '');
          accountRef.current = user?.id || '';
        }
        setAccountId(user?.id || '');
        if (!user) router.replace('/login?returnUrl=' + encodeURIComponent('/ai' + window.location.search));
        else setAuthChecking(false);
      });
    };
    verify();
    window.addEventListener('apex:identity-changed', verify);
    return () => { mounted = false; window.removeEventListener('apex:identity-changed', verify); };
  }, [router]);

  useEffect(() => () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  // 隐藏全局 footer，使 AI 控制台独占视口高度并防止窗口滚动切除顶部
  useEffect(() => {
    const footer = document.querySelector('footer');
    if (footer) {
      footer.style.display = 'none';
      return () => {
        footer.style.display = '';
      };
    }
  }, []);

  // 监听容器内滚动事件，判断用户是否正在上滑查看历史内容
  const handleContainerScroll = () => {
    if (!messagesContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = messagesContainerRef.current;
    const isNearBottom = scrollHeight - scrollTop - clientHeight < 120;
    userScrolledUpRef.current = !isNearBottom;
  };

  // 仅在消息容器内部滚动，绝不触发外部窗口全局滚动
  const scrollToBottom = (smooth = true) => {
    if (!messagesContainerRef.current) return;
    if (!userScrolledUpRef.current) {
      messagesContainerRef.current.scrollTo({
        top: messagesContainerRef.current.scrollHeight,
        behavior: smooth ? 'smooth' : 'auto'
      });
    }
  };

  // 当产生新消息或流式内容推进时，在内部容器向下平滑跟随
  useEffect(() => {
    if (messages.length > 0 || streamingContent) {
      scrollToBottom(true);
    }
  }, [messages, streamingContent]);

  // 输入框高度随输入内容自适应（支持 1 至多行平滑过渡，最高 160px）
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, 160);
    el.style.height = `${Math.max(nextHeight, 26)}px`;
  }, [input]);

  const handleCopy = useCallback(async (id: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedId(prev => (prev === id ? null : prev)), 2000);
    } catch {}
  }, []);

  // 中断当前流式请求
  const handleStop = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setStatus('aborted');
    if (streamingContent || streamingFactCard) {
      setMessages(prev => [
        ...prev,
        {
          id: `msg-${Date.now()}`,
          role: 'assistant',
          content: (streamingContent || '') + ' [已中断生成]',
          sources: streamingSources,
          factCard: streamingFactCard || undefined,
          status: 'aborted'
        }
      ]);
      setStreamingContent('');
      setStreamingSources([]);
      setStreamingFactCard(null);
    }
  }, [streamingContent, streamingSources, streamingFactCard]);

  // 发送消息
  const sendMessage = useCallback(async (textToSend?: string, retry = false) => {
    const q = (textToSend !== undefined ? textToSend : input).trim();
    if (!q || submissionLockRef.current || history.isBusy() || status === 'submitting' || status === 'streaming' || history.saving || history.loading) return;
    if (q.length > 1000) { setErrorMessage('每次提问最多 1000 字，请缩短后发送'); return; }
    if (messages.length >= 98) { setErrorMessage('这段对话已达到 100 条消息上限，请新建对话继续'); return; }

    submissionLockRef.current = true;
    // 清除上一次中断
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const userMsg: ChatTurn = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: q,
      status: 'completed'
    };

    const retryIndex = retry ? messages.findLastIndex(m => m.role === 'user' && m.content === q) : -1;
    const nextHistory = retryIndex >= 0 ? messages : [...messages, userMsg];
    setMessages(nextHistory);
    userScrolledUpRef.current = false;
    setInput('');
    setStatus('submitting');
    setResponseMode('正在判断问题类型…');
    setStreamingContent('');
    setStreamingSources([]);
    setStreamingFactCard(null);
    setStreamingStage('正在核对资料并准备回答…');
    setRetrievalTimeMs(null);
    setErrorMessage(null);

    const apiPayload: AIMessage[] = buildChatContext(retryIndex >= 0 ? messages.slice(0, retryIndex + 1) : nextHistory);
    let collectedText = '';
    let collectedSources: AISource[] = [];
    let collectedFactCard: AIFactCard | null = null;

    try {
      const draftSave = history.save(nextHistory);
      // Draft errors remain visible in the history controller; do not delay first token.
      void draftSave.catch(() => {});
      if (controller.signal.aborted) return;
      setStatus('streaming');
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-apex-history-owner': accountId },
        body: JSON.stringify({
          messages: apiPayload,
          stream: true,
          deviceSignals: typeof window !== 'undefined' ? {
            screen: `${window.screen?.width || 0}x${window.screen?.height || 0}`,
            viewport: `${window.innerWidth || 0}x${window.innerHeight || 0}`,
            dpr: window.devicePixelRatio || 1,
            cores: navigator.hardwareConcurrency || undefined,
            memory: (navigator as any).deviceMemory || undefined,
            touch: navigator.maxTouchPoints > 0,
            language: navigator.language || undefined,
            colorScheme: window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
          } : undefined
        }),
        signal: controller.signal
      });

      if (abortControllerRef.current !== controller || controller.signal.aborted) return;

      if (res.status === 401) {
        setStatus('idle');
        try { sessionStorage.setItem('apex_ai_prompt', q); } catch {}
        router.push('/login?returnUrl=' + encodeURIComponent('/ai?q=' + encodeURIComponent(q)));
        return;
      }

      if (res.status === 429) {
        setStatus('rate_limited');
        const retryAfter = res.headers.get('Retry-After') || '60';
        const errJson = await res.json().catch(() => null);
        const reason = errJson?.error || '请求过于频繁，请稍候再试';
        throw Object.assign(new Error(`${reason} (请等待 ${retryAfter} 秒)`), { status: 429 });
      }

      if (!res.ok) {
        throw new Error(`服务端异常 (HTTP ${res.status})`);
      }

      if (!res.body) {
        throw new Error('无法建立数据流连接通道');
      }

      await consumeAIStream(res.body, parsed => {
        if (abortControllerRef.current !== controller || controller.signal.aborted) return;
        if (parsed.type === 'meta' && parsed.label) {
          setResponseMode(parsed.label);
        } else if (parsed.type === 'timing') {
          if (parsed.stage === 'routing') {
            setStreamingStage('正在检索官网与多源网页实时资讯…');
          } else if (parsed.stage === 'retrieval') {
            if (typeof parsed.elapsedMs === 'number') setRetrievalTimeMs(parsed.elapsedMs);
            setStreamingStage('检索完成，正在整合回答…');
          }
        } else if (parsed.type === 'delta' && parsed.content) {
          collectedText += parsed.content;
          setStreamingContent(collectedText);
        } else if (parsed.type === 'fact_card' && parsed.factCard) {
          collectedFactCard = parsed.factCard;
          setStreamingFactCard(collectedFactCard);
        } else if (parsed.type === 'sources' && Array.isArray(parsed.sources)) {
          collectedSources = parsed.sources;
          setStreamingSources(collectedSources);
        }
      }, controller.signal);
      if (abortControllerRef.current !== controller || controller.signal.aborted) return;
      // 完成流式
      setMessages(prev => [
        ...prev,
        {
          id: `asst-${Date.now()}`,
          role: 'assistant',
          content: collectedText,
          sources: collectedSources,
          factCard: collectedFactCard || undefined,
          status: 'completed'
        }
      ]);
      setStreamingContent('');
      setStreamingSources([]);
      setStreamingFactCard(null);
      setStatus('completed');
    } catch (err: any) {
      if (abortControllerRef.current !== controller) return;
      if(collectedText || collectedFactCard){
        setMessages(prev=>[...prev,{
          id:`partial-${Date.now()}`, role:'assistant', content:collectedText, sources:collectedSources,
          ...(collectedFactCard ? {factCard:collectedFactCard} : {}), status:'error'
        }]);
        setStreamingContent('');setStreamingSources([]);setStreamingFactCard(null);
      }
      if (err.name === 'AbortError' || controller.signal.aborted) {
        setStatus('aborted');
      } else if (!navigator.onLine) {
        setStatus('offline');
        setErrorMessage('网络已断开，请检查网络连接');
        setLastFailedInput(q);
      } else {
        setStatus(err.status === 429 ? 'rate_limited' : 'error');
        setErrorMessage(err.message || '请求超时或连接失败');
        setLastFailedInput(q);
      }
    } finally {
      submissionLockRef.current = false;
      if (abortControllerRef.current === controller) abortControllerRef.current = null;
    }
  }, [input, messages, status, accountId, history.save, history.saving, history.loading, history.isBusy]);

  useEffect(() => { initialPromptHandledRef.current = false; }, [queryQuestion]);

  // Context links only prefill; do not wait for the history list or call the model.
  useEffect(() => {
    if (!draftQuestion) { draftHandledRef.current = ''; return; }
    if (authChecking || !accountId) return;
    const key = accountId + ':' + draftQuestion;
    if (draftHandledRef.current === key) return;
    draftHandledRef.current = key;
    initialPromptHandledRef.current = true;
    try { sessionStorage.removeItem('apex_ai_prompt'); } catch {}
    setInput(draftQuestion);
    textareaRef.current?.focus();
  }, [draftQuestion, authChecking, accountId]);

  // Explicit questions submitted from the home composer keep their send-once behavior.
  useEffect(() => {
    if (draftQuestion || authChecking || !history.ready || history.loading || history.saving || initialPromptHandledRef.current || submissionLockRef.current) return;
    const url = new URL(window.location.href);
    let storedPrompt = '';
    try { storedPrompt = sessionStorage.getItem('apex_ai_prompt') || ''; } catch {}
    const prompt = queryQuestion || storedPrompt;
    if (!prompt) { initialPromptHandledRef.current = true; return; }
    initialPromptHandledRef.current = true;
    try { sessionStorage.removeItem('apex_ai_prompt'); } catch {}
    url.searchParams.delete('q'); url.searchParams.delete('prompt');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    setInput(prompt);
    void sendMessage(prompt);
  }, [sendMessage, queryQuestion, draftQuestion, authChecking, history.ready, history.loading, history.saving]);

  // 恢复失败前提问内容至输入框
  const handleRestoreInput = () => {
    if (lastFailedInput) {
      setInput(lastFailedInput);
      setLastFailedInput(null);
      if (textareaRef.current) {
        textareaRef.current.focus();
      }
    }
  };

  // 重试最近一次提问
  const handleRetry = () => {
    const lastUserTurn = [...messages].reverse().find(m => m.role === 'user');
    if (lastUserTurn) {
      sendMessage(lastUserTurn.content, true);
    }
  };

  // 键盘回车与中文输入法 (IME) 防误触
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      if (isComposingRef.current) {
        // 正在拼音输入法候选词输入中，不触发提交
        return;
      }
      e.preventDefault();
      sendMessage();
    }
  };

  const handleClear = () => {
    if (isGenerating || submissionLockRef.current) return;
    void history.startNew();
    setStreamingContent('');
    setStreamingSources([]);
    setStreamingFactCard(null);
    setStreamingStage('正在核对资料并准备回答…');
    setRetrievalTimeMs(null);
    setResponseMode('自动选择事实快答或深度分析');
    setErrorMessage(null);
    setStatus('idle');
  };

  if (authError) return <div className="page-shell container" role="alert"><p>{authError}</p><button className="btn-primary" onClick={() => window.location.reload()}>重试连接</button></div>;

  if (authChecking) {
    return (
      <section className="ai-entry-skeleton container" aria-busy="true" aria-label="AI 对话准备中">
        <div className="ai-entry-heading"><span className="eyebrow">tikeai · 赛事助手</span><h1>想了解哪一场比赛？</h1><p>赛程、积分与规则，从一个问题开始。</p></div>
        <div className="ai-example-grid" aria-hidden="true">{['下一节比赛什么时候开始？','车手积分榜前三名是谁？','解释本赛季的积分规则'].map(question=><div key={question}>{question}<span>↗</span></div>)}</div>
        <div className="ai-skeleton-composer"><label htmlFor="ai-pending-input">你的问题</label><textarea id="ai-pending-input" placeholder="正在准备对话…" disabled rows={2}/><span role="status">正在确认登录状态，准备 AI 对话…</span></div>
      </section>
    );
  }

  return (
    <div className="ai-workspace">
    <ConversationSidebar history={history} disabled={isGenerating} open={historyOpen} onClose={closeHistory}/>
    <div
      className="ai-chat-console"
      style={{
        height: 'calc(100dvh - var(--nav-height))',
        maxHeight: 'calc(100dvh - var(--nav-height))',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        background: 'var(--wallpaper-page-surface,var(--bg-primary))'
      }}
    >
      {/* 顶部固定标题栏 (Pinned Header，绝不随滚动消失) */}
      <div style={{ flexShrink: 0, borderBottom: '1px solid var(--line-dark)', padding: '14px 0', background: 'rgba(16, 19, 24, 0.28)', WebkitBackdropFilter: 'var(--glass-filter)', backdropFilter: 'var(--glass-filter)', zIndex: 10 }}>
        <div className="container" style={{ maxWidth: '880px', width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h1 style={{ fontSize: 'clamp(20px, 3.5vw, 26px)', fontWeight: 800, margin: 0, lineHeight: 1.2 }}>
              tikeai · 赛事助手
            </h1>
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <button className="btn-secondary history-toggle" aria-controls="conversation-history" aria-expanded={historyOpen} onClick={() => setHistoryOpen(true)}>历史对话</button>
            {messages.length > 0 && (
              <GlassButton variant="ghost" size="sm" onClick={handleClear} disabled={isGenerating || history.saving}>
                新建对话
              </GlassButton>
            )}
            <Link href="/system" style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '6px 10px' }}>
              连接状态
            </Link>
          </div>
        </div>
      </div>

      {/* 状态与保存提示条 (Slim Responsive Status Bar) */}
      <div style={{ flexShrink: 0, padding: '5px 0', borderBottom: '1px solid var(--line-dark)', background: 'rgba(16, 19, 24, 0.34)', WebkitBackdropFilter: 'var(--glass-filter)', backdropFilter: 'var(--glass-filter)' }}>
        <div className="container" style={{ maxWidth: '880px', width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', fontSize: '11px', color: 'var(--text-muted)' }}>
          <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}>
            <span style={{ display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%', background: isGenerating ? 'var(--accent-red)' : 'var(--status-good, #28764e)' }} />
            <span className="ai-response-mode">{responseMode}</span>
          </div>
          <div className="history-save-status" role="status" style={{ padding: '2px 0' }}>{history.loading ? '正在读取历史对话，问题可以先编辑…' : history.error ? <><span>{history.error}</span>{history.saveError && <><button onClick={() => void history.save(messages)} disabled={history.saving || isGenerating}>重试保存</button><button onClick={history.saveAsNew} disabled={history.saving || isGenerating}>另存为新对话</button><button onClick={history.downloadDraft}>下载未保存草稿</button></>}</> : history.saving ? '正在保存到云端…' : history.activeId && !history.hasUnsaved ? '已保存到云端 · AI 参考最近的对话上下文' : messages.length ? '当前内容待保存到云端' : '提问后自动保存到账号历史'}</div>
        </div>
      </div>

      {/* 消息滚动区 (Scrollable Messages Stream) */}
      <div
        ref={messagesContainerRef}
        onScroll={handleContainerScroll}
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '24px 0',
          overscrollBehavior: 'contain'
        }}
      >
        <div className="container" style={{ maxWidth: '880px', width: '100%', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {messages.length === 0 && !isGenerating && (
            <div className="ai-welcome" style={{ textAlign: 'center', padding: '48px 20px', background: 'rgba(255,255,255,0.02)', borderRadius: '20px', border: '1px dashed var(--line-dark)' }}>
              <div className="ai-welcome-mark" aria-hidden="true">t</div>
              <h3 style={{ fontSize: '18px', fontWeight: 700, marginBottom: '8px' }}>今天想了解哪场比赛？</h3>
              <p style={{ fontSize: '13px', color: 'var(--text-muted)', maxWidth: '480px', margin: '0 auto 20px', lineHeight: 1.6 }}>
                查询赛程与积分，或讨论赛车技术和比赛策略。
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center' }}>
                {PROMPT_SUGGESTIONS.map((s, idx) => (
                  <button
                    key={idx}
                    onClick={() => sendMessage(s)}
                    style={{
                      background: 'rgba(255,255,255,0.06)',
                      border: '1px solid var(--line-dark)',
                      color: 'var(--text-secondary)',
                      padding: '8px 14px',
                      borderRadius: 'var(--radius-pill)',
                      fontSize: '12px',
                      cursor: 'pointer',
                      transition: 'background 0.2s'
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <div
              key={m.id}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: m.role === 'user' ? 'flex-end' : 'flex-start'
              }}
            >
              {/* 事实快通道卡片 (Fact Fast Path) */}
              {m.factCard && (
                <div
                  style={{
                    width: '100%',
                    maxWidth: '100%',
                    background: 'rgba(225, 6, 0, 0.08)',
                    border: '1px solid rgba(225, 6, 0, 0.28)',
                    backdropFilter: 'var(--glass-filter)',
                    borderRadius: '16px',
                    padding: '14px 18px',
                    marginBottom: '10px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                    <span style={{ fontWeight: 800, fontSize: '15px', color: 'var(--admin-accent, #ff8a82)' }}>
                      {m.factCard.title}
                    </span>
                    {m.factCard.badge && (
                      <span className="badge-pill badge-red" style={{ fontSize: '10px' }}>
                        {m.factCard.badge}
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {m.factCard.fields.map((f, fIdx) => (
                      <div key={fIdx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', borderBottom: fIdx === m.factCard!.fields.length - 1 ? 'none' : '1px solid rgba(255,255,255,0.06)', paddingBottom: '4px' }}>
                        <span style={{ color: 'var(--text-muted)' }}>{f.label}</span>
                        <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{f.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {m.content && (
                <div
                  style={{
                    maxWidth: m.role === 'user' ? '82%' : '100%',
                    width: m.role === 'user' ? 'auto' : '100%',
                    alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                    padding: m.role === 'user' ? '12px 18px' : '16px 20px',
                    borderRadius: m.role === 'user' ? '20px 20px 4px 20px' : '20px 20px 20px 4px',
                    background: m.role === 'user' ? 'var(--accent-red)' : 'rgba(16, 19, 24, 0.24)',
                    color: m.role === 'user' ? '#ffffff' : 'var(--text-primary)',
                    border: m.role === 'user' ? 'none' : '1px solid var(--line-dark)',
                    WebkitBackdropFilter: m.role === 'user' ? 'none' : 'var(--glass-filter)',
                    backdropFilter: m.role === 'user' ? 'none' : 'var(--glass-filter)',
                    lineHeight: 1.65,
                    fontSize: '15px',
                    wordBreak: 'break-word',
                    boxShadow: m.role === 'user' ? 'none' : 'var(--glass-shadow)'
                  }}
                >
                  {m.role === 'user' ? (
                    <div style={{ whiteSpace: 'pre-wrap' }}>{m.content}</div>
                  ) : (
                    <MarkdownRenderer content={m.content} />
                  )}
                </div>
              )}

              {m.sources && m.sources.length > 0 && (
                <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '8px', maxWidth: '100%', display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                  <span style={{ fontWeight: 700 }}>参考来源:</span>
                  {m.sources.map((s, sIdx) => (
                    <span key={sIdx} className="ai-source-chip">
                      {s.url ? (
                        <a href={s.url} target="_blank" rel="noopener noreferrer">{s.name} ↗</a>
                      ) : s.name}
                    </span>
                  ))}
                </div>
              )}

              {m.role === 'assistant' && m.content && m.status !== 'error' && (
                <button
                  type="button"
                  className="ai-copy-btn"
                  onClick={() => void handleCopy(m.id, m.content)}
                >
                  {copiedId === m.id ? '已复制 ✓' : '复制回答'}
                </button>
              )}
            </div>
          ))}

          {/* 流式生成中的气泡 */}
          {isGenerating && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
              {streamingFactCard && (
                <div
                  style={{
                    width: '100%',
                    maxWidth: '100%',
                    background: 'rgba(225, 6, 0, 0.08)',
                    border: '1px solid rgba(225, 6, 0, 0.28)',
                    backdropFilter: 'var(--glass-filter)',
                    borderRadius: '16px',
                    padding: '14px 18px',
                    marginBottom: '10px'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                    <span style={{ fontWeight: 800, fontSize: '15px', color: 'var(--admin-accent, #ff8a82)' }}>
                      {streamingFactCard.title}
                    </span>
                    {streamingFactCard.badge && (
                      <span className="badge-pill badge-red" style={{ fontSize: '10px' }}>
                        {streamingFactCard.badge}
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {streamingFactCard.fields.map((f, fIdx) => (
                      <div key={fIdx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', borderBottom: fIdx === streamingFactCard.fields.length - 1 ? 'none' : '1px solid rgba(255,255,255,0.06)', paddingBottom: '4px' }}>
                        <span style={{ color: 'var(--text-muted)' }}>{f.label}</span>
                        <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{f.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div
                style={{
                  width: '100%',
                  padding: '16px 20px',
                  borderRadius: '20px 20px 20px 4px',
                  background: 'rgba(16, 19, 24, 0.24)',
                  border: '1px solid var(--line-dark)',
                  WebkitBackdropFilter: 'var(--glass-filter)',
                  backdropFilter: 'var(--glass-filter)',
                  lineHeight: 1.65,
                  fontSize: '15px',
                  wordBreak: 'break-word',
                  boxShadow: 'var(--glass-shadow)'
                }}
              >
                {streamingContent ? (
                  <MarkdownRenderer content={streamingContent} />
                ) : (
                  <span style={{ color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    <span className="ai-pulse-dot" style={{ background: 'var(--accent-red)' }} />
                    <span>
                      {streamingStage}
                      {retrievalTimeMs !== null ? ` (${(retrievalTimeMs / 1000).toFixed(1)}s)` : ''}
                    </span>
                  </span>
                )}
              </div>

              {streamingSources.length > 0 && (
                <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '8px', display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                  <span style={{ fontWeight: 700 }}>参考来源:</span>
                  {streamingSources.map((s, sIdx) => (
                    <span key={sIdx} className="ai-source-chip">
                      {s.url ? (
                        <a href={s.url} target="_blank" rel="noopener noreferrer">{s.name} ↗</a>
                      ) : s.name}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 异常提示与重试 */}
          {errorMessage && (
            <div
              style={{
                padding: '14px 18px',
                background: 'rgba(255,45,32,0.1)',
                border: '1px solid rgba(255,45,32,0.3)',
                borderRadius: '14px',
                color: 'var(--accent-red)',
                fontSize: '13px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '12px'
              }}
            >
              <span>{errorMessage}</span>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                {lastFailedInput && (
                  <GlassButton variant="ghost" size="sm" onClick={handleRestoreInput}>
                    恢复输入
                  </GlassButton>
                )}
                <GlassButton variant="primary" size="sm" onClick={handleRetry}>
                  重试
                </GlassButton>
              </div>
            </div>
          )}

        </div>
      </div>

      {/* 底部固定输入框 (Pinned Bottom Composer) */}
      <div style={{ flexShrink: 0, padding: '10px 0 max(10px, env(safe-area-inset-bottom, 14px))', background: 'var(--bg-primary)', borderTop: '1px solid var(--line-dark)', zIndex: 10 }}>
        <div className="container" style={{ maxWidth: '880px', width: '100%' }}>
          <GlassComposer isFocused={isFocused} style={{ padding: '8px 10px 8px 16px' }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '10px' }}>
              <textarea aria-label="向 tikeai 提问" name="message"
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={e => {
                  setInput(e.target.value);
                  if (status === 'completed' || status === 'idle') {
                    setStatus('composing');
                  }
                }}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setIsFocused(false)}
                onCompositionStart={() => {
                  isComposingRef.current = true;
                }}
                onCompositionEnd={() => {
                  isComposingRef.current = false;
                }}
                onKeyDown={handleKeyDown}
                placeholder="向 tikeai 提问（F1 / 实时搜索）..."
                disabled={isGenerating || history.saving}
                style={{
                  flex: 1,
                  background: 'transparent',
                  border: 'none',
                  outline: 'none',
                  fontSize: '15px',
                  color: 'var(--text-primary)',
                  resize: 'none',
                  minHeight: '26px',
                  maxHeight: '160px',
                  lineHeight: 1.5,
                  padding: '4px 0',
                  margin: '4px 0',
                  fontFamily: 'inherit'
                }}
              />

              {isGenerating ? (
                <GlassButton variant="danger" size="md" onClick={handleStop} style={{ flexShrink: 0, alignSelf: 'flex-end', minHeight: '38px', padding: '8px 18px' }}>
                  停止
                </GlassButton>
              ) : (
                <GlassButton
                  variant="primary"
                  size="md"
                  onClick={() => sendMessage()}
                  disabled={!input.trim() || history.saving || history.loading}
                  style={{ flexShrink: 0, alignSelf: 'flex-end', minHeight: '38px', padding: '8px 18px', opacity: !input.trim() ? 0.5 : 1, cursor: !input.trim() ? 'not-allowed' : 'pointer' }}
                >
                  发送
                </GlassButton>
              )}
            </div>
          </GlassComposer>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', textAlign: 'center', marginTop: '6px' }}>
            <span>AI 回答可能有误，请以所附官方来源为准</span>
            <span className="desktop-hint"> · Enter 发送，Shift+Enter 换行</span>
          </div>
        </div>
      </div>
    </div>
    </div>
  );
}
