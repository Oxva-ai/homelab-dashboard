import { useEffect, useId, useState } from 'react';
import { formatClockTime, isFiniteNum } from '../utils/format';

interface SparkAreaChartProps {
  data: Array<number | null>;
  timestamps?: number[];
  color?: string;
  min?: number;
  max?: number;
  height?: number;
  unit?: string;
  threshold?: number;
}

export function SparkAreaChart({
  data,
  timestamps,
  color = '#38bdf8',
  min = 0,
  max = 100,
  height = 56,
  unit = '%',
  threshold,
}: SparkAreaChartProps) {
  const gradId = useId().replace(/:/g, '');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    setHoverIdx(null);
  }, [data.length]);

  const width = 280;
  const padTop = 6;
  const padBottom = 4;
  const usableH = height - padTop - padBottom;

  const series = data.length >= 2 ? data : data.length === 1 ? [data[0], data[0]] : [null, null];
  const validVals = series.filter((v): v is number => isFiniteNum(v));
  const dynamicMax = Math.max(max, ...validVals);
  const span = Math.max(1, dynamicMax - min);

  const xAt = (i: number) => (i / (series.length - 1)) * width;
  const yAt = (v: number) => padTop + usableH - ((Math.max(min, v) - min) / span) * usableH;

  const segments: Array<Array<{ x: number; y: number; v: number }>> = [];
  let cur: Array<{ x: number; y: number; v: number }> = [];
  const pts: Array<{ x: number; y: number; v: number } | null> = [];
  for (let i = 0; i < series.length; i++) {
    const v = series[i];
    if (isFiniteNum(v)) {
      const pt = { x: xAt(i), y: yAt(v), v };
      cur.push(pt);
      pts.push(pt);
    } else {
      if (cur.length > 0) {
        segments.push(cur);
        cur = [];
      }
      pts.push(null);
    }
  }
  if (cur.length > 0) segments.push(cur);

  const thresholdY =
    threshold !== undefined && threshold >= min && threshold <= dynamicMax
      ? yAt(threshold)
      : null;

  const active = hoverIdx !== null && pts[hoverIdx] ? pts[hoverIdx] : null;
  const activeTs = hoverIdx !== null && timestamps?.[hoverIdx] ? timestamps[hoverIdx] : null;

  return (
    <div
      className="relative w-full select-none"
      style={{ height }}
      onMouseLeave={() => setHoverIdx(null)}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="h-full w-full overflow-visible"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          setHoverIdx(Math.round(ratio * (series.length - 1)));
        }}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        <line
          x1={0}
          y1={padTop + usableH * 0.5}
          x2={width}
          y2={padTop + usableH * 0.5}
          stroke="rgba(255,255,255,0.06)"
          strokeDasharray="3 3"
        />

        {thresholdY !== null && (
          <line
            x1={0}
            y1={thresholdY}
            x2={width}
            y2={thresholdY}
            stroke="rgba(245,158,11,0.35)"
            strokeDasharray="4 3"
          />
        )}

        {segments.map((seg, si) => {
          if (seg.length === 1) {
            return <circle key={si} cx={seg[0].x} cy={seg[0].y} r="2" fill={color} />;
          }
          const linePath = seg
            .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
            .join(' ');
          const areaPath = `${linePath} L${seg[seg.length - 1].x.toFixed(1)},${height} L${seg[0].x.toFixed(1)},${height} Z`;
          return (
            <g key={si}>
              <path d={areaPath} fill={`url(#${gradId})`} />
              <path
                d={linePath}
                fill="none"
                stroke={color}
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          );
        })}

        {active && (
          <>
            <line
              x1={active.x}
              y1={0}
              x2={active.x}
              y2={height}
              stroke="rgba(255,255,255,0.22)"
              strokeDasharray="2 2"
            />
            <circle cx={active.x} cy={active.y} r="3.5" fill={color} stroke="#09090b" strokeWidth="1.5" />
          </>
        )}
      </svg>

      {active && (
        <div className="mono-num pointer-events-none absolute right-1 top-0 rounded bg-zinc-950/90 px-1.5 py-0.5 text-[10px] text-zinc-200 ring-1 ring-white/15">
          {activeTs ? `${formatClockTime(activeTs)} · ` : ''}
          {Math.round(active.v * 10) / 10}
          {unit}
        </div>
      )}
    </div>
  );
}
