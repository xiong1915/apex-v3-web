import { useId } from 'react';
import { CircuitRegistry } from '@/lib/circuits/registry';
import { circuitOutlines } from '@/lib/circuits/outlines';

export function CircuitTrace({ circuitId, season, meetingName, className = '' }: { circuitId: string; season: string; meetingName?: string; className?: string }) {
  const outlineId = useId();
  const meta = CircuitRegistry.getCircuit(circuitId, season, {meetingName});
  const path = meta && circuitOutlines[meta.svgFile.split('/').pop()!.replace('.svg', '')];
  if (!meta || !path) return <div className={`trace-missing ${className}`} role="status"><svg viewBox="0 0 80 64" aria-hidden="true" fill="none"><path d="M12 48V16h56v32H12Zm0-16h56M40 16v32" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 4"/></svg><span>真实赛道构型暂缺</span></div>;
  return <svg className={`circuit-trace ${className}`} viewBox={meta.viewBox} preserveAspectRatio="xMidYMid meet" role="img" aria-label={`${meta.nameZh} · ${season} 赛道轮廓`} fill="none">
    <defs><path id={outlineId} d={path} pathLength="1" /></defs>
    <use href={`#${outlineId}`} className="trace-underlay" />
    <use href={`#${outlineId}`} className="trace-line" />
    <circle cx={meta.startFinish.x} cy={meta.startFinish.y} r="5" className="trace-start" />
  </svg>;
}
