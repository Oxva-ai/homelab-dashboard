import { useState } from 'react';
import { AlertTriangle, ArrowUpRight, ChevronDown, ChevronUp, Info, OctagonAlert } from 'lucide-react';
import clsx from 'clsx';
import type { AlertItem } from '../types';

export function AlertsBanner({ alerts }: { alerts: AlertItem[] }) {
  const [expanded, setExpanded] = useState(false);
  if (!alerts.length) return null;

  const visible = expanded ? alerts : alerts.slice(0, 3);
  const hiddenCount = alerts.length - 3;

  return (
    <section className="space-y-1.5">
      {visible.map((a) => {
        const isCrit = a.severity === 'critical';
        const isWarn = a.severity === 'warning';
        const Icon = isCrit ? OctagonAlert : isWarn ? AlertTriangle : Info;
        return (
          <div
            key={a.id}
            className={clsx(
              'flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs',
              isCrit
                ? 'border-rose-500/35 bg-rose-500/10 text-rose-100'
                : isWarn
                  ? 'border-amber-500/30 bg-amber-500/10 text-amber-100'
                  : 'border-sky-500/25 bg-sky-500/10 text-sky-100'
            )}
          >
            <div className="flex min-w-0 items-center gap-2">
              <Icon
                className={clsx(
                  'h-3.5 w-3.5 shrink-0',
                  isCrit ? 'text-rose-400' : isWarn ? 'text-amber-400' : 'text-sky-400'
                )}
              />
              <div className="min-w-0">
                <span className="font-semibold">{a.title}</span>
                <span className="mx-1.5 text-white/30">·</span>
                <span className="text-zinc-300">{a.detail}</span>
              </div>
            </div>
            {a.actionHref && (
              <a
                href={a.actionHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 rounded border border-white/15 bg-black/30 px-2 py-0.5 text-[11px] font-medium text-white transition hover:bg-black/50"
              >
                {a.actionLabel}
                <ArrowUpRight className="h-3 w-3" />
              </a>
            )}
          </div>
        );
      })}
      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 transition hover:text-zinc-200"
        >
          {expanded ? (
            <>
              <ChevronUp className="h-3 w-3" />
              Show fewer alerts
            </>
          ) : (
            <>
              <ChevronDown className="h-3 w-3" />
              Show {hiddenCount} more alert{hiddenCount === 1 ? '' : 's'}
            </>
          )}
        </button>
      )}
    </section>
  );
}
