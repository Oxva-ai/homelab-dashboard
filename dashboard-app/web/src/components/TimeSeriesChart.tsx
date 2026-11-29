import { useId, useState } from 'react';
import type { TimeRange } from '../types';
import { formatClockTime, formatShortDateTime, isFiniteNum } from '../utils/format';

const DISPLAY_INTERVAL_MS: Record<TimeRange, number> = {
  '1h': 30_000,
  '24h': 600_000,
  '7d': 3_600_000,
  '30d': 14_400_000,
  '90d': 43_200_000,
};

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
  data: Array<number | null>;
  area?: boolean;
  dashed?: boolean;
}

interface TimeSeriesChartProps {
  series: ChartSeries[];
  timestamps: number[];
  range: TimeRange;
  height?: number;
  min?: number;
  max?: number;
  unit?: string;
  valueFormatter?: (v: number) => string;
  threshold?: number;
  thresholdLabel?: string;
}

export function TimeSeriesChart({
  series,
  timestamps,
  range,
  height = 156,
  min = 0,
  max,
  unit = '',
  valueFormatter,
  threshold,
  thresholdLabel,
}: TimeSeriesChartProps) {
  const baseId = useId().replace(/:/g, '');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 560;
  const padLeft = 48;
  const padRight = 10;
  const padTop = 10;
  const padBottom = 22;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const firstTs = timestamps[0] ?? 0;
  const lastTs = timestamps.at(-1) ?? firstTs;
  const timeSpan = Math.max(1, lastTs - firstTs);

  const allVals = series
    .flatMap((s) => s.data)
    .filter((v): v is number => isFiniteNum(v));

  const computedMax =
    max !== undefined
      ? Math.max(max, ...allVals)
      : Math.max(min + 1, ...allVals, threshold ?? min + 1);
  const span = Math.max(1e-6, computedMax - min);

  const fmtVal = (v: number) => {
    if (valueFormatter) return valueFormatter(v);
    const rounded = Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10;
    return `${rounded}${unit}`;
  };

  const fmtAxisTime = (ts: number | undefined) => {
    if (!ts) return '';
    return range === '1h' || range === '24h' ? formatClockTime(ts) : formatShortDateTime(ts);
  };

  const xAt = (i: number) => padLeft + ((timestamps[i] - firstTs) / timeSpan) * plotW;
  const yAt = (v: number) =>
    padTop + plotH - ((Math.max(min, v) - min) / span) * plotH;

  // Break paths at unavailable readings and gaps in the sample timestamps.
  const buildSegments = (arr: Array<number | null>) => {
    const segs: Array<Array<{ x: number; y: number }>> = [];
    let current: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < timestamps.length; i++) {
      const v = arr[i];
      const gap = i > 0 && timestamps[i] - timestamps[i - 1] > DISPLAY_INTERVAL_MS[range] * 2;
      if (current.length > 0 && (gap || !isFiniteNum(v))) {
        segs.push(current);
        current = [];
      }
      if (isFiniteNum(v)) current.push({ x: xAt(i), y: yAt(v) });
    }
    if (current.length > 0) segs.push(current);
    return segs;
  };

  const yTicks = [computedMax, min + span * 0.5, min];
  const xTickIndices =
    timestamps.length >= 3
      ? [0, Math.floor((timestamps.length - 1) / 2), timestamps.length - 1]
      : timestamps.length === 2
        ? [0, 1]
        : [];

  const idx = hoverIdx !== null && hoverIdx < timestamps.length ? hoverIdx : null;
  const hoverX = idx !== null ? xAt(idx) : null;

  const thresholdY =
    threshold !== undefined && threshold >= min && threshold <= computedMax
      ? yAt(threshold)
      : null;

  return (
    <div className="space-y-2">
      <div
        className="relative w-full select-none"
        style={{ height }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-full w-full overflow-visible"
          onMouseMove={(e) => {
            const transform = e.currentTarget.getScreenCTM();
            if (!transform || timestamps.length === 0) return;
            const { x } = new DOMPoint(e.clientX, e.clientY).matrixTransform(transform.inverse());
            const nearest = timestamps.reduce((closest, _, i) =>
              Math.abs(xAt(i) - x) < Math.abs(xAt(closest) - x) ? i : closest, 0);
            setHoverIdx(nearest);
          }}
        >
          <defs>
            {series.map((s) => (
              <linearGradient key={s.key} id={`${baseId}-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity="0.22" />
                <stop offset="100%" stopColor={s.color} stopOpacity="0.01" />
              </linearGradient>
            ))}
          </defs>

          {/* Horizontal Grid + Y-axis labels */}
          {yTicks.map((tick, ti) => {
            const ty = yAt(tick);
            return (
              <g key={ti}>
                <line
                  x1={padLeft}
                  y1={ty}
                  x2={width - padRight}
                  y2={ty}
                  stroke="rgba(255,255,255,0.06)"
                  strokeDasharray={ti === 2 ? undefined : '3 3'}
                />
                <text
                  x={padLeft - 6}
                  y={ty + 3}
                  textAnchor="end"
                  fill="#71717a"
                  fontSize="9.5"
                  fontFamily="var(--font-mono)"
                >
                  {fmtVal(tick)}
                </text>
              </g>
            );
          })}

          {/* Threshold line */}
          {thresholdY !== null && (
            <g>
              <line
                x1={padLeft}
                y1={thresholdY}
                x2={width - padRight}
                y2={thresholdY}
                stroke="rgba(245,158,11,0.45)"
                strokeDasharray="4 3"
              />
              {thresholdLabel && (
                <text
                  x={width - padRight - 2}
                  y={thresholdY - 3}
                  textAnchor="end"
                  fill="#fbbf24"
                  fontSize="8.5"
                  fontFamily="var(--font-mono)"
                >
                  {thresholdLabel}
                </text>
              )}
            </g>
          )}

          {/* X-axis timestamps */}
          {xTickIndices.map((ti, pos) => (
            <text
              key={`${ti}-${pos}`}
              x={xAt(ti)}
              y={height - 4}
              textAnchor={pos === 0 ? 'start' : pos === xTickIndices.length - 1 ? 'end' : 'middle'}
              fill="#71717a"
              fontSize="9.5"
              fontFamily="var(--font-mono)"
            >
              {fmtAxisTime(timestamps[ti])}
            </text>
          ))}

          {/* Series paths */}
          {series.map((s) => {
            const segs = buildSegments(s.data);
            return segs.map((seg, si) => {
              if (seg.length === 1) {
                return (
                  <circle
                    key={`${s.key}-${si}`}
                    cx={seg[0].x}
                    cy={seg[0].y}
                    r="2.2"
                    fill={s.color}
                  />
                );
              }
              const line = seg
                .map((p, pi) => `${pi === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
                .join(' ');
              const bottomY = padTop + plotH;
              const area = `${line} L${seg[seg.length - 1].x.toFixed(1)},${bottomY} L${seg[0].x.toFixed(1)},${bottomY} Z`;
              return (
                <g key={`${s.key}-${si}`}>
                  {s.area && <path d={area} fill={`url(#${baseId}-${s.key})`} />}
                  <path
                    d={line}
                    fill="none"
                    stroke={s.color}
                    strokeWidth="1.75"
                    strokeDasharray={s.dashed ? '4 3' : undefined}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              );
            });
          })}

          {/* Hover crosshair & dots */}
          {idx !== null && hoverX !== null && (
            <>
              <line
                x1={hoverX}
                y1={padTop}
                x2={hoverX}
                y2={padTop + plotH}
                stroke="rgba(255,255,255,0.22)"
                strokeDasharray="2 2"
              />
              {series.map((s) => {
                const v = s.data[idx];
                if (!isFiniteNum(v)) return null;
                return (
                  <circle
                    key={s.key}
                    cx={hoverX}
                    cy={yAt(v)}
                    r="3.4"
                    fill={s.color}
                    stroke="#09090b"
                    strokeWidth="1.5"
                  />
                );
              })}
            </>
          )}
        </svg>

        {allVals.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center pl-10 text-xs text-zinc-500">
            Collecting telemetry samples...
          </div>
        )}

        {idx !== null && (
          <div className="mono-num pointer-events-none absolute right-2 top-1 z-10 rounded-md border border-white/15 bg-zinc-950/95 px-2 py-1 text-[10px] text-zinc-200 shadow-lg">
            {timestamps[idx] && (
              <div className="mb-0.5 text-[9px] text-zinc-400">
                {formatShortDateTime(timestamps[idx])}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {series.map((s) => {
                const v = s.data[idx];
                return (
                  <span key={s.key} className="inline-flex items-center gap-1">
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: s.color }}
                    />
                    <span className="text-zinc-400">{s.label}:</span>
                    <span className="font-semibold text-zinc-100">
                      {isFiniteNum(v) ? fmtVal(v) : 'N/A'}
                    </span>
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Legend with Current / Avg / Max */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-400">
        {series.map((s) => {
          const vals = s.data.filter((v): v is number => isFiniteNum(v));
          const last = vals.length ? vals[vals.length - 1] : null;
          const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
          const maxV = vals.length ? Math.max(...vals) : null;
          return (
            <div key={s.key} className="mono-num flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
              <span className="text-zinc-300">{s.label}</span>
              <span className="text-zinc-500">now</span>
              <span className="text-zinc-100">{last !== null ? fmtVal(last) : 'N/A'}</span>
              <span className="text-zinc-600">·</span>
              <span className="text-zinc-500">avg</span>
              <span className="text-zinc-300">{avg !== null ? fmtVal(avg) : '--'}</span>
              <span className="text-zinc-600">·</span>
              <span className="text-zinc-500">max</span>
              <span className="text-zinc-300">{maxV !== null ? fmtVal(maxV) : '--'}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
