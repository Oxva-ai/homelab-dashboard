import { useState } from 'react';
import {
  Activity,
  Archive,
  ArrowDownToLine,
  ArrowUpFromLine,
  BellOff,
  CalendarDays,
  CheckCircle2,
  Clock,
  Cloud,
  ExternalLink,
  Film,
  Globe,
  HardDrive,
  Lock,
  Network,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Tv,
  AlertTriangle,
} from 'lucide-react';
import clsx from 'clsx';
import type { DownloadsData, MediaCatalogResponse, OverviewResponse, TimeRange } from '../types';
import {
  formatBitrate,
  formatByteRate,
  formatBytes,
  formatDuration,
  formatDownloadState,
  formatPct,
  formatShortDate,
  formatShortDateTime,
} from '../utils/format';
import { DualLineChart } from './DualLineChart';

export const OVERVIEW_WIDGETS = [
  { id: 'telemetry', label: 'Hardware and network metrics', desc: 'CPU, memory, network throughput, and SMART storage cards.' },
  { id: 'operations', label: 'Quick launch & live activity', desc: 'Categorized app launcher, Now Playing, Downloads, and Media Pipeline.' },
  { id: 'recent', label: 'Recently added media', desc: 'Visual poster rail of your latest movies and shows in Jellyfin.' },
] as const;
export type WidgetId = typeof OVERVIEW_WIDGETS[number]['id'];

const card = 'panel rounded-2xl p-5';

const releaseLabels = {
  inCinemas: 'Cinema release',
  digital: 'Digital release',
  physical: 'Physical release',
  airDate: 'Episode air date',
};

function isComplete(item: DownloadsData['items'][number]) {
  return item.progressPct === 100 && item.sizeBytes > 0 && item.remainingBytes === 0;
}

function relativeDaysLabel(isoDate: string) {
  const date = new Date(isoDate);
  const now = new Date();
  const dayNumber = (value: Date) => Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
  const diffDays = (dayNumber(date) - dayNumber(now)) / 86_400_000;
  if (!Number.isFinite(diffDays)) return '';
  if (diffDays < 0) return `${Math.abs(diffDays)}d ago`;
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  return `In ${diffDays}d`;
}

function sourceBadgeClass(source: string) {
  const s = source.toLowerCase();
  if (s.includes('radarr')) return 'border-amber-500/25 bg-amber-500/10 text-amber-300';
  if (s.includes('sonarr')) return 'border-sky-500/25 bg-sky-500/10 text-sky-300';
  if (s.includes('diun')) return 'border-violet-500/25 bg-violet-500/10 text-violet-300';
  if (s.includes('seerr')) return 'border-indigo-500/25 bg-indigo-500/10 text-indigo-300';
  if (s.includes('jellyfin')) return 'border-purple-500/25 bg-purple-500/10 text-purple-300';
  return 'border-white/10 bg-white/[0.05] text-zinc-300';
}

export function DownloadsView({
  downloads,
  shortcuts,
}: {
  downloads: DownloadsData;
  shortcuts?: OverviewResponse['services']['shortcuts'];
}) {
  const activeCount = downloads.items.filter(
    (item) => item.source === 'qbittorrent' && !isComplete(item)
  ).length;
  const qbitHref = shortcuts?.find((s) => s.id === 'qbittorrent')?.href || '#';

  return (
    <div className="space-y-5">
      {/* Top 4 KPI summary cards */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="panel rounded-2xl p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            <ArrowDownToLine className="h-3.5 w-3.5 text-sky-400" />
            <span>Incomplete Transfers</span>
          </div>
          <div className="mono-num mt-2 text-2xl font-semibold text-zinc-50">{activeCount}</div>
          <div className="mt-0.5 text-xs text-zinc-400">
            {downloads.items.length} total in client
          </div>
        </div>

        <div className="panel rounded-2xl p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            <ArrowDownToLine className="h-3.5 w-3.5 text-indigo-400" />
            <span>Download Speed</span>
          </div>
          <div className="mono-num mt-2 text-2xl font-semibold text-sky-300">
            {formatByteRate(downloads.dlSpeedBps)}
          </div>
          <div className="mt-0.5 text-xs text-zinc-400">Live ingress rate</div>
        </div>

        <div className="panel rounded-2xl p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            <ArrowUpFromLine className="h-3.5 w-3.5 text-zinc-400" />
            <span>Upload Speed</span>
          </div>
          <div className="mono-num mt-2 text-2xl font-semibold text-zinc-200">
            {formatByteRate(downloads.ulSpeedBps)}
          </div>
          <div className="mt-0.5 text-xs text-zinc-400">Current upload rate</div>
        </div>

        <div className="panel rounded-2xl p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            {downloads.vpnProtected ? (
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
            )}
            <span>VPN Tunnel</span>
          </div>
          <div
            className={clsx(
              'mt-2 text-2xl font-semibold',
              downloads.vpnProtected === true
                ? 'text-emerald-300'
                : downloads.vpnProtected === false
                  ? 'text-rose-300'
                  : 'text-zinc-400'
            )}
          >
            {downloads.vpnProtected === true
              ? 'Connected'
              : downloads.vpnProtected === false
                ? 'Offline'
                : 'Unknown'}
          </div>
          <div className="mt-0.5 text-xs text-zinc-400">Gluetun connection status</div>
        </div>
      </section>

      {/* Transfer list */}
      <section className={card}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ArrowDownToLine className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-zinc-100">qBittorrent Transfers</h2>
          </div>
          <a
            href={qbitHref}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400 transition hover:text-sky-300"
          >
            Open qBittorrent <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        {!downloads.available && (
          <div className="mb-3 rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-300">
            Transfer telemetry unavailable. Check qBittorrent container health.
          </div>
        )}

        {downloads.available && downloads.items.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-white/[0.06] bg-white/[0.02] py-10 text-center">
            <CheckCircle2 className="mb-2 h-6 w-6 text-emerald-400" />
            <p className="text-sm font-medium text-zinc-200">Download queue is empty</p>
            <p className="mt-1 text-xs text-zinc-400">
              New requests from Seerr, Radarr, and Sonarr will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {downloads.items.map((item) => {
              const isDone = isComplete(item);
              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-4 transition hover:border-white/[0.14]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-semibold text-zinc-100">{item.title}</p>
                      <div className="mono-num mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                        <span>{formatBytes(item.sizeBytes)}</span>
                        <span>·</span>
                        <span>↓ {formatByteRate(item.dlSpeedBps)}</span>
                        <span>·</span>
                        <span>ETA {formatDuration(item.etaSec)}</span>
                      </div>
                      {item.warning && (
                        <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-300">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          {item.warning}
                        </p>
                      )}
                    </div>
                    <span
                      className={clsx(
                        'mono-num shrink-0 rounded-lg border px-2.5 py-1 text-xs font-medium',
                        isDone
                          ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                          : 'border-sky-500/25 bg-sky-500/10 text-sky-300'
                      )}
                    >
                      {formatDownloadState(item)}
                    </span>
                  </div>

                  <div className="mt-3 flex items-center gap-3">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                      <div
                        className={clsx(
                          'h-full rounded-full transition-all duration-500',
                          isDone ? 'bg-emerald-400' : 'bg-sky-400'
                        )}
                        style={{ width: `${Math.min(100, Math.max(2, item.progressPct))}%` }}
                      />
                    </div>
                    <span className="mono-num w-12 text-right text-xs font-medium text-zinc-200">
                      {formatPct(item.progressPct)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export function CalendarView({ catalog }: { catalog: MediaCatalogResponse | null }) {
  const [filter, setFilter] = useState<'all' | 'movie' | 'tv'>('all');
  const releases = [...(catalog?.upcoming ?? [])]
    .filter((item) => filter === 'all' || item.mediaType === filter)
    .filter((item) => Number.isFinite(Date.parse(item.releaseDate)))
    .sort((a, b) => Date.parse(a.releaseDate) - Date.parse(b.releaseDate));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const recent = releases.filter((item) => Date.parse(item.releaseDate) < today.getTime()).reverse();
  const upcoming = releases.filter((item) => Date.parse(item.releaseDate) >= today.getTime());

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.025] p-1">
          {(
            [
              { id: 'all', label: 'All Releases' },
              { id: 'movie', label: 'Movies' },
              { id: 'tv', label: 'TV Shows' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={clsx(
                'rounded-lg px-3 py-1.5 text-xs font-medium transition',
                filter === tab.id
                  ? 'bg-sky-500/18 text-sky-200 ring-1 ring-sky-400/25'
                  : 'text-zinc-400 hover:text-zinc-100'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <span className="mono-num text-xs text-zinc-400">
          {upcoming.length} upcoming {upcoming.length === 1 ? 'release' : 'releases'}
        </span>
      </div>

      {releases.length === 0 && (
        <section className={card}>
          <div className="flex flex-col items-center justify-center py-10 text-center">
            <CalendarDays className="mb-2 h-6 w-6 text-zinc-500" />
            <p className="text-sm font-medium text-zinc-300">
              {catalog ? 'No releases match this filter.' : 'Loading release calendar…'}
            </p>
          </div>
        </section>
      )}
      {[{ heading: 'Upcoming dates', items: upcoming }, { heading: 'Recent dates', items: recent }]
        .filter(({ items }) => items.length > 0)
        .map(({ heading, items }) => (
        <section className={card} key={heading}>
          <h2 className="mb-3 text-sm font-semibold text-zinc-100">{heading}</h2>
          <div className="divide-y divide-white/[0.06]">
            {items.map((item) => {
              const dt = new Date(item.releaseDate);
              const month = Number.isNaN(dt.getTime())
                ? '---'
                : dt.toLocaleString('en-GB', { month: 'short' }).toUpperCase();
              const day = Number.isNaN(dt.getTime()) ? '--' : String(dt.getDate()).padStart(2, '0');
              const year = Number.isNaN(dt.getTime()) ? '' : String(dt.getFullYear());
              const rel = relativeDaysLabel(item.releaseDate);
              return (
                <div
                  key={`${item.mediaType}:${item.id}:${item.releaseDate}:${item.releaseType}`}
                  className="flex flex-wrap items-center justify-between gap-4 py-3.5 first:pt-1 last:pb-1"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3.5">
                    <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03]">
                      <span className="text-[9px] font-semibold tracking-wider text-sky-400">
                        {month}
                      </span>
                      <span className="mono-num text-base font-bold leading-tight text-zinc-100">
                        {day}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          className="truncate text-sm font-semibold text-zinc-100 transition hover:text-sky-300"
                          href={item.href}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {item.title}
                        </a>
                        <span className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                          {item.mediaType === 'movie' ? (
                            <Film className="h-2.5 w-2.5 text-amber-300" />
                          ) : (
                            <Tv className="h-2.5 w-2.5 text-sky-300" />
                          )}
                          {item.mediaType === 'movie' ? 'Movie' : 'TV'}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                        <span>{releaseLabels[item.releaseType]}</span>
                        {item.mediaType === 'tv' && item.subtitle && <span>{item.subtitle}</span>}
                        <span>·</span>
                        <span
                          className={clsx(
                            item.hasFile
                              ? 'text-emerald-300'
                              : item.monitored
                                ? 'text-sky-300'
                                : 'text-zinc-500'
                          )}
                        >
                          {item.hasFile ? 'In library' : item.monitored ? 'Monitored' : 'Unmonitored'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5">
                    {rel && (
                      <span className="mono-num rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[11px] text-zinc-300">
                        {rel}
                      </span>
                    )}
                    <time
                      className="mono-num hidden text-xs text-zinc-400 sm:inline"
                      dateTime={item.releaseDate}
                    >
                      {formatShortDate(item.releaseDate)} {year && !formatShortDate(item.releaseDate).includes(year) ? year : ''}
                    </time>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

export function ActivityView({ data }: { data: OverviewResponse }) {
  const [query, setQuery] = useState('');
  const [severity, setSeverity] = useState<'all' | 'critical' | 'warning' | 'info'>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'media' | 'updates'>('all');

  const terms = query.trim().toLowerCase();
  const alerts = [...new Map(data.alerts.map((alert) => [alert.id, alert])).values()]
    .filter((alert) => severity === 'all' || alert.severity === severity)
    .filter((alert) => `${alert.title} ${alert.detail}`.toLowerCase().includes(terms));

  const activity = data.activity
    .filter((event) => {
      if (sourceFilter === 'updates') return event.source.toLowerCase().includes('diun');
      if (sourceFilter === 'media') return !event.source.toLowerCase().includes('diun');
      return true;
    })
    .filter((event) =>
      `${event.title} ${event.detail} ${event.source} ${event.severity}`.toLowerCase().includes(terms)
    );

  return (
    <div className="space-y-5">
      {/* Unified Search & Source Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-zinc-500" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter notifications, downloads, or image updates…"
            aria-label="Search activity and notifications"
            className="w-full rounded-xl border border-white/10 bg-white/[0.03] py-2 pl-10 pr-3.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-sky-400/40 focus:outline-none"
          />
        </div>

        <div className="inline-flex items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.025] p-1">
          {(
            [
              { id: 'all', label: 'All Events' },
              { id: 'media', label: 'Media' },
              { id: 'updates', label: 'Updates' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSourceFilter(tab.id)}
              className={clsx(
                'rounded-lg px-3 py-1.5 text-xs font-medium transition',
                sourceFilter === tab.id
                  ? 'bg-sky-500/18 text-sky-200 ring-1 ring-sky-400/25'
                  : 'text-zinc-400 hover:text-zinc-100'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Active Alerts / Notifications */}
      <section className={card}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-zinc-100">Active Notifications</h2>
            <span className="mono-num rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-zinc-300">
              {alerts.length}
            </span>
          </div>

          <div className="inline-flex items-center gap-1 rounded-lg border border-white/[0.07] bg-white/[0.02] p-0.5">
            {(['all', 'critical', 'warning', 'info'] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverity(sev)}
                className={clsx(
                  'rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition',
                  severity === sev ? 'bg-white/10 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                )}
              >
                {sev}
              </button>
            ))}
          </div>
        </div>

        {alerts.length === 0 ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/15 bg-emerald-500/[0.05] px-4 py-3 text-xs text-emerald-300">
            <BellOff className="h-4 w-4 shrink-0" />
            <span>All clear — no active alerts or warnings.</span>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {alerts.map((alert) => (
              <div key={alert.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium text-zinc-100">{alert.title}</p>
                    <span
                      className={clsx(
                        'rounded-md border px-1.5 py-0.5 text-[10px] font-medium capitalize',
                        alert.severity === 'critical'
                          ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                          : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                      )}
                    >
                      {alert.severity}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-zinc-400">{alert.detail}</p>
                </div>
                {alert.actionHref && (
                  <a
                    className="text-xs font-medium text-sky-400 hover:text-sky-300"
                    href={alert.actionHref}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {alert.actionLabel}
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Event Timeline */}
      <section className={card}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-zinc-100">Recent Events</h2>
            <span className="mono-num text-xs text-zinc-500">({activity.length})</span>
          </div>
        </div>

        {activity.length === 0 ? (
          <p className="py-8 text-center text-xs text-zinc-400">No matching events.</p>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {activity.map((event) => (
              <div
                key={event.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={clsx(
                        'rounded-md border px-2 py-0.5 text-[10px] font-semibold',
                        sourceBadgeClass(event.source)
                      )}
                    >
                      {event.source}
                    </span>
                    {event.href ? (
                      <a
                        className="truncate text-sm font-medium text-zinc-100 hover:text-sky-300"
                        href={event.href}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {event.title}
                      </a>
                    ) : (
                      <span className="truncate text-sm font-medium text-zinc-100">{event.title}</span>
                    )}
                    {event.status && (
                      <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5 text-[10px] text-zinc-400">
                        {event.status}
                      </span>
                    )}
                  </div>
                  {event.detail && (
                    <p className="mt-1 truncate text-xs text-zinc-400">{event.detail}</p>
                  )}
                </div>
                <time
                  className="mono-num shrink-0 text-xs text-zinc-400"
                  dateTime={event.timestamp}
                >
                  {formatShortDateTime(event.timestamp)}
                </time>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function formatHostLabel(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function NetworkView({ data }: { data: OverviewResponse }) {
  const { network, history } = data.system;
  const { vpn, adguard, security, shortcuts } = data.services;
  const timestamps = history.map((h) => h.ts);
  const rxHist = history.map((h) => h.rxBps);
  const txHist = history.map((h) => h.txBps);

  const hostBadge = shortcuts.find((s) => s.id === 'host')?.kpiValue || network.iface || 'eth0';
  const adguardHref = shortcuts.find((s) => s.id === 'adguard')?.href || '#';
  const httpsEndpoints = shortcuts.filter(
    (s): s is typeof s & { href: string } => Boolean(s.href && s.href.startsWith('https://'))
  );

  return (
    <div className="space-y-5">
      {/* Top 3 Network Pillar Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className={card}>
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Network className="h-4 w-4 text-cyan-400" />
              <h2 className="text-sm font-semibold text-zinc-100">
                Host Interface ({network.iface || 'eth0'})
              </h2>
            </div>
            <span className="mono-num rounded-full border border-sky-500/20 bg-sky-500/10 px-2 py-0.5 text-[10px] text-sky-300">
              {hostBadge}
            </span>
          </div>
          <dl className="divide-y divide-white/[0.06]">
            {[
              ['Receive rate', formatBitrate(network.rxBps)],
              ['Send rate', formatBitrate(network.txBps)],
              ['Total received', formatBytes(network.rxTotalBytes)],
              ['Total sent', formatBytes(network.txTotalBytes)],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between py-2.5 text-xs">
                <dt className="text-zinc-400">{label}</dt>
                <dd className="mono-num font-medium text-zinc-100">{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className={card}>
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {vpn.connected ? (
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
              ) : (
                <ShieldAlert className="h-4 w-4 text-rose-400" />
              )}
              <h2 className="text-sm font-semibold text-zinc-100">Gluetun NordVPN</h2>
            </div>
            <span
              className={clsx(
                'rounded-full border px-2 py-0.5 text-[10px] font-medium',
                vpn.connected
                  ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
              )}
            >
              {vpn.available ? (vpn.connected ? 'Connected' : 'Disconnected') : 'Unknown'}
            </span>
          </div>
          <dl className="divide-y divide-white/[0.06]">
            {[
              ['Exit location', [vpn.city, vpn.country].filter(Boolean).join(', ') || '—'],
              ['Public exit IP', vpn.ip || '—'],
              ['Provider', vpn.org || 'NordVPN WireGuard'],
              ['qBittorrent network', security.vpnNamespaceShared == null
                ? 'Unverified'
                : security.vpnNamespaceShared ? 'Shared with Gluetun' : 'Separate from Gluetun'],
              ['Kill-switch behavior', 'No live verification'],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                <dt className="shrink-0 text-zinc-400">{label}</dt>
                <dd className="mono-num truncate font-medium text-zinc-100">{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className={card}>
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-zinc-100">AdGuard Home DNS</h2>
            </div>
            <a
              href={adguardHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300"
            >
              Open <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <dl className="divide-y divide-white/[0.06]">
            {[
              ['DNS queries', adguard.available ? adguard.queries?.toLocaleString() ?? '—' : '—'],
              ['Ads & trackers blocked', adguard.available ? adguard.blocked?.toLocaleString() ?? '—' : '—'],
              ['Block ratio', formatPct(adguard.blockedPct)],
              ['Average latency', adguard.avgLatencyMs == null ? '—' : `${adguard.avgLatencyMs.toFixed(1)} ms`],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between py-2.5 text-xs">
                <dt className="text-zinc-400">{label}</dt>
                <dd className="mono-num font-medium text-zinc-100">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      {/* Bottom Row: Live Throughput Chart + Tailscale HTTPS Endpoints */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className={clsx(card, 'xl:col-span-7')}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-zinc-100">Live Interface Throughput</h2>
            <div className="mono-num flex items-center gap-3 text-xs">
              <span className="text-sky-300">↓ {formatBitrate(network.rxBps)}</span>
              <span className="text-indigo-300">↑ {formatBitrate(network.txBps)}</span>
            </div>
          </div>
          <DualLineChart rxData={rxHist} txData={txHist} timestamps={timestamps} height={145} />
        </section>

        <section className={clsx(card, 'xl:col-span-5')}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-zinc-100">Trusted HTTPS Endpoints</h2>
            </div>
            <span className="rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
              Configured endpoints
            </span>
          </div>
          {httpsEndpoints.length === 0 ? (
            <p className="py-4 text-xs text-zinc-400">
              Configure PUBLIC_*_URL with https:// to list HTTPS endpoints here.
            </p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {httpsEndpoints.map((ep) => (
                <a
                  key={ep.id}
                  href={ep.href}
                  target="_blank"
                  rel="noreferrer"
                  className="group flex items-center justify-between gap-2 py-2.5 text-xs transition hover:text-sky-300"
                >
                  <span className="inline-flex items-center gap-2 font-medium text-zinc-200 group-hover:text-sky-200">
                    <Lock className="h-3 w-3 text-emerald-400" />
                    {ep.name}
                  </span>
                  <span className="mono-num inline-flex items-center gap-1.5 text-[11px] text-zinc-400 group-hover:text-sky-300">
                    {formatHostLabel(ep.href)}
                    <ExternalLink className="h-3 w-3" />
                  </span>
                </a>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export function BackupsView({ backups }: { backups: OverviewResponse['system']['backups'] }) {
  return (
    <div className="space-y-5">
      {/* Top 4 Backup Status KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="panel rounded-2xl p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            <Archive className="h-3.5 w-3.5 text-sky-400" />
            <span>Config Archives</span>
          </div>
          <div className="mono-num mt-2 text-2xl font-semibold text-zinc-50">
            {backups.available ? backups.count : 'N/A'}
          </div>
          <div className="mt-0.5 text-xs text-zinc-400">
            {backups.schedule || 'Daily at 03:30'}
          </div>
        </div>

        <div className="panel rounded-2xl p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            <span>Integrity Check</span>
          </div>
          <div
            className={clsx(
              'mt-2 text-2xl font-semibold',
              backups.lastVerifiedOk === true
                ? 'text-emerald-300'
                : backups.lastVerifiedOk === false
                  ? 'text-rose-300'
                  : 'text-zinc-400'
            )}
          >
            {backups.lastVerifiedOk === true
              ? 'Passed'
              : backups.lastVerifiedOk === false
                ? 'Failed'
                : 'Pending'}
          </div>
          <div className="mt-0.5 truncate text-xs text-zinc-400">
            {backups.lastVerifiedAt ? formatShortDateTime(backups.lastVerifiedAt) : 'Not recorded'}
          </div>
        </div>

        <div className="panel rounded-2xl p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            <Server className="h-3.5 w-3.5 text-indigo-400" />
            <span>Isolated Restore</span>
          </div>
          <div
            className={clsx(
              'mt-2 text-2xl font-semibold',
              backups.restore?.ok ? 'text-emerald-300' : 'text-zinc-400'
            )}
          >
            {backups.restore ? (backups.restore.ok ? 'Passed' : 'Failed') : 'N/A'}
          </div>
          <div className="mt-0.5 truncate text-xs text-zinc-400">
            {backups.restore ? formatShortDateTime(backups.restore.verifiedAt) : 'No restore drill yet'}
          </div>
        </div>

        <div className="panel rounded-2xl p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            <Cloud className="h-3.5 w-3.5 text-pink-400" />
            <span>Personal cloud backup plan</span>
          </div>
          <div className="mt-2 text-2xl font-semibold text-zinc-50">Restic</div>
          <div className="mt-0.5 text-xs text-zinc-400">
            Scheduled Off-Disk Snapshots · Backup Drive
          </div>
        </div>
      </section>

      {/* Verification Details + Archive History */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className={clsx(card, 'space-y-4 xl:col-span-5')}>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-zinc-100">Verification & Restore Drill</h2>
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-zinc-200">Archive Checksum & SQLite</span>
              <span className={clsx(
                'rounded-md border px-2 py-0.5 text-[10px] font-medium',
                backups.lastVerifiedOk === true ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                  : backups.lastVerifiedOk === false ? 'border-rose-500/25 bg-rose-500/10 text-rose-300'
                    : 'border-white/10 text-zinc-400'
              )}>
                {backups.lastVerifiedOk === true ? 'Verified' : backups.lastVerifiedOk === false ? 'Failed' : 'Unreported'}
              </span>
            </div>
            {backups.lastVerifiedArchive && (
              <div className="mono-num mt-1.5 text-[11px] text-zinc-400">
                {backups.lastVerifiedArchive}
              </div>
            )}
            {backups.lastVerifiedDetails && (
              <p className="mt-1.5 text-zinc-400">{backups.lastVerifiedDetails}</p>
            )}
          </div>

          {backups.restore && (
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-zinc-200">Isolated Boot Test</span>
                <span className={clsx(
                  'rounded-md border px-2 py-0.5 text-[10px] font-medium',
                  backups.restore.ok ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                    : 'border-rose-500/25 bg-rose-500/10 text-rose-300'
                )}>
                  {backups.restore.ok ? 'Passed' : 'Failed'}
                </span>
              </div>
              <div className="mt-2.5 space-y-1.5">
                {backups.restore.apps.map(({ id, ok }) => (
                  <div key={id} className="flex items-center justify-between text-zinc-300">
                    <span>{id === 'homepage' ? 'Control Plane Dashboard' : 'Uptime Kuma'}</span>
                    <span className={ok ? 'text-emerald-300' : 'text-rose-300'}>
                      {ok ? 'Started cleanly' : 'Failed'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5 text-xs text-zinc-400">
            <div className="flex items-center gap-2 font-medium text-zinc-200">
              <HardDrive className="h-3.5 w-3.5 text-sky-400" />
              <span>Dedicated Backup Volume</span>
            </div>
            <p className="mt-1">
              This checklist covers configuration archives. Check Backrest separately for photo and synced-folder snapshots.
            </p>
          </div>
        </section>

        <section className={clsx(card, 'xl:col-span-7')}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Archive className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-zinc-100">Configuration Archives</h2>
            </div>
            <span className="mono-num text-xs text-zinc-400">
              {backups.recent.length} shown
            </span>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {backups.recent.map((archive, idx) => (
              <div
                key={archive.name}
                className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Archive className="h-4 w-4 shrink-0 text-zinc-500" />
                  <span className="mono-num truncate text-xs font-medium text-zinc-100">
                    {archive.name}
                  </span>
                  {idx === 0 && (
                    <span className="rounded-full border border-sky-500/25 bg-sky-500/10 px-2 py-0 text-[10px] font-medium text-sky-300">
                      Latest
                    </span>
                  )}
                </div>
                <div className="mono-num flex shrink-0 items-center gap-3 text-xs text-zinc-400">
                  <span className="text-zinc-200">{formatBytes(archive.sizeBytes)}</span>
                  <span>{formatShortDateTime(archive.modifiedAt)}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

export function SettingsView({
  hidden,
  onToggleWidget,
  range,
  onRangeChange,
  shortcuts,
}: {
  hidden: WidgetId[];
  onToggleWidget: (id: WidgetId) => void;
  range: TimeRange;
  onRangeChange: (range: TimeRange) => void;
  shortcuts?: OverviewResponse['services']['shortcuts'];
}) {
  const ranges: Array<{ id: TimeRange; label: string }> = [
    { id: '1h', label: '1 hour' },
    { id: '24h', label: '24 hours' },
    { id: '7d', label: '7 days' },
    { id: '30d', label: '30 days' },
    { id: '90d', label: '90 days' },
  ];

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
      <section className={clsx(card, 'space-y-6 xl:col-span-7')}>
        <div>
          <div className="mb-3 flex items-center gap-2">
            <Sliders className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-zinc-100">Overview Layout</h2>
          </div>
          <div className="divide-y divide-white/[0.06]">
            {OVERVIEW_WIDGETS.map((widget) => {
              const enabled = !hidden.includes(widget.id);
              return (
                <div
                  key={widget.id}
                  className="flex items-center justify-between gap-4 py-3.5 first:pt-1 last:pb-1"
                >
                  <div>
                    <div className="text-sm font-medium text-zinc-100">{widget.label}</div>
                    <div className="text-xs text-zinc-400">{widget.desc}</div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={widget.label}
                    onClick={() => onToggleWidget(widget.id)}
                    className={clsx(
                      'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition',
                      enabled
                        ? 'border-sky-400/40 bg-sky-500/80'
                        : 'border-white/10 bg-zinc-800'
                    )}
                  >
                    <span
                      className={clsx(
                        'inline-block h-4 w-4 rounded-full bg-white shadow transition-transform',
                        enabled ? 'translate-x-5' : 'translate-x-1'
                      )}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="border-t border-white/[0.07] pt-5">
          <div className="mb-1 text-sm font-semibold text-zinc-100">Default Telemetry History</div>
          <p className="mb-3 text-xs text-zinc-400">
            Time window shown in Overview sparklines and Storage hardware graphs.
          </p>
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.025] p-1">
            {ranges.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onRangeChange(r.id)}
                className={clsx(
                  'rounded-lg px-3 py-1.5 text-xs font-medium transition',
                  range === r.id
                    ? 'bg-sky-500/18 text-sky-200 ring-1 ring-sky-400/25'
                    : 'text-zinc-400 hover:text-zinc-100'
                )}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className={clsx(card, 'space-y-4 xl:col-span-5')}>
        <div className="flex items-center gap-2">
          <Server className="h-4 w-4 text-indigo-400" />
          <h2 className="text-sm font-semibold text-zinc-100">Server Quick Reference</h2>
        </div>
        <dl className="divide-y divide-white/[0.06] text-xs">
          {[
            ['Dashboard URL', typeof window !== 'undefined' ? window.location.origin : 'Configured via env'],
            ['Host Address', shortcuts?.find((s) => s.id === 'host')?.kpiValue || 'Configured via HOST_LAN_IP'],
            ['Remote Mesh', shortcuts?.find((s) => s.id === 'tailscale')?.kpiValue || 'Optional (Tailscale)'],
            ['Configured Services', `${shortcuts?.length ?? 0} shortcuts`],
          ].map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-3 py-2.5">
              <dt className="text-zinc-400">{k}</dt>
              <dd className="mono-num truncate font-medium text-zinc-200">{v}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
