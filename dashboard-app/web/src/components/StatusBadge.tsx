import clsx from 'clsx';
import type { HealthState } from '../types';

const CONFIG: Record<
  HealthState,
  { label: string; dot: string; pill: string }
> = {
  healthy: {
    label: 'Healthy',
    dot: 'bg-emerald-400',
    pill: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300',
  },
  running: {
    label: 'Running',
    dot: 'bg-sky-400',
    pill: 'border-sky-500/25 bg-sky-500/10 text-sky-300',
  },
  degraded: {
    label: 'Degraded',
    dot: 'bg-amber-400',
    pill: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  },
  unavailable: {
    label: 'Unavailable',
    dot: 'bg-rose-400',
    pill: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  },
  unknown: {
    label: 'Unknown',
    dot: 'bg-zinc-500',
    pill: 'border-white/10 bg-zinc-800/80 text-zinc-400',
  },
};

export function StatusBadge({
  status,
  compact = false,
  dotOnly = false,
}: {
  status: HealthState;
  compact?: boolean;
  dotOnly?: boolean;
}) {
  const cfg = CONFIG[status] || CONFIG.unknown;
  if (dotOnly) {
    return (
      <span
        className={clsx('inline-block h-2 w-2 shrink-0 rounded-full', cfg.dot)}
        title={cfg.label}
      />
    );
  }
  return (
    <span
      className={clsx(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border font-medium',
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]',
        cfg.pill
      )}
    >
      <span className={clsx('h-1.5 w-1.5 rounded-full', cfg.dot)} />
      {cfg.label}
    </span>
  );
}
