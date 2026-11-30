'use client';

import { useEffect, useState } from 'react';

const preferenceKey = 'apex:wallpaper';
type Connection = EventTarget & { saveData?: boolean; effectiveType?: string };

export function WallpaperBackground() {
  const [ready, setReady] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [compact, setCompact] = useState(false);
  const [motionAllowed, setMotionAllowed] = useState(false);
  const [visible, setVisible] = useState(false);
  const [posterReady, setPosterReady] = useState(false);
  const [motionReady, setMotionReady] = useState(false);
  const active = ready && enabled;

  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const mobile = matchMedia('(max-width: 767px)');
    const updateSize = () => { setPosterReady(false); setCompact(mobile.matches); };
    const connection = (navigator as Navigator & { connection?: Connection }).connection;
    const updateMotion = () => setMotionAllowed(!motion.matches && !connection?.saveData &&
      !/^(slow-)?2g$/.test(connection?.effectiveType || ''));
    const updateVisibility = () => setVisible(!document.hidden);
    const hide = () => setVisible(false);
    const readPreference = () => {
      try { setEnabled(localStorage.getItem(preferenceKey) !== 'off'); }
      catch { setEnabled(true); }
    };
    const storage = (event: StorageEvent) => {
      if (event.key === preferenceKey || event.key === null) readPreference();
    };
    updateSize();
    updateMotion();
    updateVisibility();
    readPreference();
    setReady(true);
    motion.addEventListener('change', updateMotion);
    mobile.addEventListener('change', updateSize);
    connection?.addEventListener('change', updateMotion);
    window.addEventListener('storage', storage);
    document.addEventListener('visibilitychange', updateVisibility);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', updateVisibility);
    return () => {
      motion.removeEventListener('change', updateMotion);
      mobile.removeEventListener('change', updateSize);
      connection?.removeEventListener('change', updateMotion);
      window.removeEventListener('storage', storage);
      document.removeEventListener('visibilitychange', updateVisibility);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', updateVisibility);
    };
  }, []);

  useEffect(() => {
    if (!active) {
      setPosterReady(false);
      setMotionReady(false);
      return;
    }
    document.documentElement.dataset.wallpaper = 'on';
    return () => { delete document.documentElement.dataset.wallpaper; };
  }, [active]);

  useEffect(() => {
    if (!active || !posterReady || !motionAllowed || !visible || motionReady) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      timer = setTimeout(() => setMotionReady(true), 800);
    };
    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start, { once: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener('load', start);
    };
  }, [active, posterReady, motionAllowed, visible, motionReady]);

  const toggle = () => {
    const next = !enabled;
    setEnabled(next);
    try { localStorage.setItem(preferenceKey, next ? 'on' : 'off'); } catch {}
  };

  return <>
    {active && <div className="site-wallpaper" aria-hidden="true" data-paused={!visible}>
      <img className="wallpaper-poster"
        src={compact ? '/wallpapers/early-morning-forest-portrait.webp' : '/wallpapers/early-morning-forest-4k.webp'}
        alt="" width={compact ? 2160 : 3840} height={compact ? 3840 : 2160}
        decoding="async" fetchPriority="low" onLoad={() => setPosterReady(true)} onError={() => setPosterReady(false)} />
      {posterReady && motionAllowed && motionReady && <div className="forest-motion">
        <div className="forest-mist" />
        <div className="forest-light" />
        <div className="forest-glimmers" />
      </div>}
    </div>}
    <button type="button" className="wallpaper-toggle" aria-label="壁纸背景" aria-pressed={active} disabled={!ready}
      onClick={toggle} title={!active ? '开启壁纸背景' : '关闭壁纸背景，恢复原背景'}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="4"/><circle cx="8" cy="9" r="1.4"/><path d="m4 17 5-5 4 4 3-3 4 4"/></svg>
      <span className="sr-only">{!active ? '已关闭' : motionAllowed ? '动态壁纸已开启' : '静态壁纸已开启'}</span>
    </button>
  </>;
}
