import { useId, useState } from 'react';
import { formatBitrate, formatClockTime, isFiniteNum } from '../utils/format';

interface DualLineChartProps {
  rxData: Array<number | null>;
  txData: Array<number | null>;
  timestamps?: number[];
  height?: number;
}

export function DualLineChart({ rxData, txData, timestamps, height = 56 }: DualLineChartProps) {
  const rxGrad = useId().replace(/:/g, '');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 280;
  const padTop = 6;
  const padBottom = 4;
  const usableH = height - padTop - padBottom;

  const rx = rxData.length >= 2 ? rxData : rxData.length === 1 ? [rxData[0], rxData[0]] : [null, null];
  const tx = txData.length >= 2 ? txData : txData.length === 1 ? [txData[0], txData[0]] : [null, null];

  const valid = [...rx, ...tx].filter((v): v is number => isFiniteNum(v));
  const maxVal = Math.max(100_000, ...valid);

  const mapPts = (arr: Array<number | null>) =>
    arr.map((v, i) =>
      isFiniteNum(v)
        ? {
            x: (i / (arr.length - 1)) * width,
            y: padTop + usableH - (Math.max(0, v) / maxVal) * usableH,
            v,
          }
        : null
    );

  const rxPts = mapPts(rx);
  const txPts = mapPts(tx);

  const buildSegs = (pts: Array<{ x: number; y: number; v: number } | null>) => {
    const segs: Array<Array<{ x: number; y: number; v: number }>> = [];
    let cur: Array<{ x: number; y: number; v: number }> = [];
    for (const p of pts) {
      if (p) cur.push(p);
      else if (cur.length > 0) {
        segs.push(cur);
        cur = [];
      }
    }
    if (cur.length > 0) segs.push(cur);
    return segs;
  };

  const rxSegs = buildSegs(rxPts);
  const txSegs = buildSegs(txPts);

  const idx = hoverIdx !== null && (rxPts[hoverIdx] || txPts[hoverIdx]) ? hoverIdx : null;
  const activeTs = idx !== null && timestamps?.[idx] ? timestamps[idx] : null;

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
          setHoverIdx(Math.round(ratio * (rxPts.length - 1)));
        }}
      >
        <defs>
          <linearGradient id={rxGrad} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.01" />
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

        {rxSegs.map((seg, si) => {
          if (seg.length === 1) {
            return <circle key={si} cx={seg[0].x} cy={seg[0].y} r="2" fill="#38bdf8" />;
          }
          const line = seg.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
          const area = `${line} L${seg[seg.length - 1].x.toFixed(1)},${height} L${seg[0].x.toFixed(1)},${height} Z`;
          return (
            <g key={si}>
              <path d={area} fill={`url(#${rxGrad})`} />
              <path d={line} fill="none" stroke="#38bdf8" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
            </g>
          );
        })}

        {txSegs.map((seg, si) => {
          if (seg.length === 1) {
            return <circle key={si} cx={seg[0].x} cy={seg[0].y} r="2" fill="#818cf8" />;
          }
          const line = seg.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
          return (
            <path key={si} d={line} fill="none" stroke="#818cf8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          );
        })}

        {idx !== null && (
          <>
            <line
              x1={(idx / (rxPts.length - 1)) * width}
              y1={0}
              x2={(idx / (rxPts.length - 1)) * width}
              y2={height}
              stroke="rgba(255,255,255,0.22)"
              strokeDasharray="2 2"
            />
            {rxPts[idx] && (
              <circle cx={rxPts[idx]!.x} cy={rxPts[idx]!.y} r="3" fill="#38bdf8" stroke="#09090b" strokeWidth="1.5" />
            )}
            {txPts[idx] && (
              <circle cx={txPts[idx]!.x} cy={txPts[idx]!.y} r="3" fill="#818cf8" stroke="#09090b" strokeWidth="1.5" />
            )}
          </>
        )}
      </svg>

      {idx !== null && (
        <div className="mono-num pointer-events-none absolute right-1 top-0 rounded bg-zinc-950/90 px-1.5 py-0.5 text-[10px] text-zinc-200 ring-1 ring-white/15">
          {activeTs ? `${formatClockTime(activeTs)} · ` : ''}
          ↓{formatBitrate(rxPts[idx]?.v)} · ↑{formatBitrate(txPts[idx]?.v)}
        </div>
      )}
    </div>
  );
}
