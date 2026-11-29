import type { WidgetId } from './OperationsViews';
import { useState } from 'react';
import {
  Archive,
  ArrowDownToLine,
  ArrowRight,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Film,
  HardDrive,
  MemoryStick,
  Network,
  Pause,
  Play,
  ShieldCheck,
  Sparkles,
  Star,
  Tv,
  Zap,
} from 'lucide-react';
import clsx from 'clsx';
import type { DashboardTab, OverviewResponse, RecentMediaItem } from '../types';

type ServiceShortcut = OverviewResponse['services']['shortcuts'][number];
import {
  formatBitrate,
  formatByteRate,
  formatBytes,
  formatBytesDec,
  formatDuration,
  formatDownloadState,
  formatRelativeTime,
  formatTemp,
  isFiniteNum,
  tempTone,
} from '../utils/format';
import { AppLogo } from './AppLogo';
import { DualLineChart } from './DualLineChart';
import { SparkAreaChart } from './SparkAreaChart';
import { StatusBadge } from './StatusBadge';

type LauncherGroup = 'daily' | 'media' | 'system' | 'all';

const DAILY_IDS = ['jellyfin', 'immich', 'seerr', 'vaultwarden', 'syncthing', 'bazarr'];
const MEDIA_IDS = ['jellyfin', 'seerr', 'radarr', 'sonarr', 'prowlarr', 'bazarr', 'qbittorrent'];

function PosterShowcaseCard({ item }: { item: RecentMediaItem }) {
  const [err, setErr] = useState(false);
  return (
    <a
      href={item.watchUrl}
      target="_blank"
      rel="noreferrer"
      className="group panel-interactive flex flex-col overflow-hidden rounded-2xl"
    >
      <div className="relative aspect-[2/3] w-full overflow-hidden bg-zinc-900">
        {item.posterUrl && !err ? (
          <img
            src={item.posterUrl}
            alt={item.title}
            loading="lazy"
            onError={() => setErr(true)}
            className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-zinc-600">
            <Film className="h-8 w-8" />
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/90 via-black/40 to-transparent" />
        <div className="absolute left-2.5 top-2.5 flex items-center gap-1">
          {item.resolution && (
            <span className="mono-num rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-sky-300 ring-1 ring-white/10 backdrop-blur-sm">
              {item.resolution}
            </span>
          )}
        </div>
        {item.rating != null && (
          <div className="mono-num absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-amber-300 ring-1 ring-white/10 backdrop-blur-sm">
            <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
            {item.rating.toFixed(1)}
          </div>
        )}
        <div className="absolute inset-x-0 bottom-0 p-3">
          <div className="line-clamp-1 text-xs font-semibold text-white group-hover:text-sky-200">
            {item.title}
          </div>
          <div className="mono-num mt-0.5 flex items-center justify-between text-[10px] text-zinc-300/80">
            <span>
              {item.year || item.type}
              {item.runtimeMin ? ` · ${item.runtimeMin}m` : ''}
            </span>
            <span>{formatRelativeTime(item.dateAdded)}</span>
          </div>
        </div>
      </div>
    </a>
  );
}

function AppTile({ s }: { s: ServiceShortcut }) {
  const inner = (
    <div className="flex h-full flex-col justify-between gap-2 p-2.5 sm:gap-3 sm:p-4">
      <div className="flex items-start justify-between gap-1 sm:gap-3">
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
          <AppLogo service={s.id} size="lg" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-semibold text-zinc-100 group-hover:text-white">
                {s.name}
              </span>
              <StatusBadge status={s.status} dotOnly />
            </div>
            <div className="hidden truncate text-[11px] text-zinc-400 sm:block">{s.description}</div>
          </div>
        </div>
        {s.href && (
          <ExternalLink className="hidden h-3.5 w-3.5 shrink-0 text-zinc-500 transition group-hover:text-sky-300 sm:block" />
        )}
      </div>

      <div className="flex items-center justify-between gap-1 border-t border-white/[0.06] pt-1.5 sm:gap-2 sm:pt-2.5">
        <span className="mono-num truncate text-xs font-medium text-zinc-200">
          {s.kpiValue}
        </span>
        {s.uptime24hPct != null && (
          <span className="mono-num shrink-0 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
            {s.uptime24hPct.toFixed(0)}%
          </span>
        )}
      </div>
    </div>
  );

  return s.href ? (
    <a
      href={s.href}
      target="_blank"
      rel="noreferrer"
      className="group panel-interactive block rounded-2xl"
    >
      {inner}
    </a>
  ) : (
    <div className="panel rounded-2xl">{inner}</div>
  );
}

const STAGE_DOT_TONE: Record<string, string> = {
  done: 'bg-emerald-400',
  active: 'bg-sky-400 animate-pulse',
  pending: 'bg-zinc-700',
  failed: 'bg-rose-400',
  skipped: 'bg-zinc-600',
};

export function OverviewView({
  data,
  onTabChange,
  onOpenPipeline,
  hidden,
}: {
  data: OverviewResponse;
  hidden: WidgetId[];
  onTabChange: (tab: DashboardTab) => void;
  onOpenPipeline: () => void;
}) {
  const [launcherGroup, setLauncherGroup] = useState<LauncherGroup>('daily');
  const { system, services, playback, downloads, pipeline, mediaRecent } = data;
  const timestamps = system.history.map((h) => h.ts);
  const cpuHist = system.history.map((h) => h.cpu);
  const memHist = system.history.map((h) => h.mem);
  const rxHist = system.history.map((h) => h.rxBps);
  const txHist = system.history.map((h) => h.txBps);

  const runningCount = services.containers.filter((c) => c.state === 'running').length;
  const totalContainers = services.containers.length;

  const anySmartUnknown = system.drives.some((d) => d.smartPassed === null);
  const anySmartFailed = system.drives.some((d) => d.smartPassed === false);

  const jellyfinHref =
    services.shortcuts.find((s) => s.id === 'jellyfin')?.href || '#';

  const visibleShortcuts = (() => {
    if (launcherGroup === 'daily') {
      return DAILY_IDS.map((id) => services.shortcuts.find((s) => s.id === id)).filter(
        (s): s is ServiceShortcut => Boolean(s)
      );
    }
    if (launcherGroup === 'media') {
      return services.shortcuts.filter((s) => MEDIA_IDS.includes(s.id));
    }
    if (launcherGroup === 'system') {
      return services.shortcuts.filter((s) => !MEDIA_IDS.includes(s.id));
    }
    return services.shortcuts;
  })();

  // Deduplicate Recently Added by series so one multi-episode import doesn't fill all 6 poster slots
  const distinctRecent = (() => {
    const seen = new Set<string>();
    const out: RecentMediaItem[] = [];
    for (const item of mediaRecent) {
      const key = item.type === 'Episode' ? item.title.split(' · ')[0].trim().toLowerCase() : item.id;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= 6) break;
    }
    return out;
  })();

  const compactDriveLabel = (label: string) =>
    label
      .replace(/\s*\(Backups\)/i, '')
      .replace(/\s*\(Media\)/i, '')
      .replace(/SSD\s*\(System\)/i, 'System SSD');

  // Keep finished stoppedUP/pausedUP items from cluttering the active downloads card
  const clientDownloads = downloads.items.filter((item) => item.source === 'qbittorrent');
  const activeDownloads = clientDownloads.filter(
    (item) => item.progressPct !== 100 || item.sizeBytes <= 0 || item.remainingBytes > 0
  );
  const completedInClient = clientDownloads.length - activeDownloads.length;

  return (
    <div className="space-y-7">
      {/* Band 1: Categorized Quick Launch Dock (Personal Cloud + Daily Apps front & center) */}
      {!hidden.includes('operations') && (
        <section className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.025] p-1">
                {(
                  [
                    { id: 'daily', label: 'Daily Apps' },
                    { id: 'media', label: 'Media' },
                    { id: 'system', label: 'Cloud & System' },
                    { id: 'all', label: `All (${services.shortcuts.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setLauncherGroup(tab.id)}
                    className={clsx(
                      'rounded-lg px-3 py-1 text-xs font-medium transition',
                      launcherGroup === tab.id
                        ? 'bg-sky-500/18 text-sky-200 ring-1 ring-sky-400/25'
                        : 'text-zinc-400 hover:text-zinc-100'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onTabChange('services')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400 transition hover:text-sky-300"
            >
              {services.uptimeKuma.available
                ? `${services.uptimeKuma.up}/${services.uptimeKuma.total} Kuma UP`
                : 'All Services'}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:gap-3.5 lg:grid-cols-3">
            {visibleShortcuts.map((s) => (
              <AppTile key={s.id} s={s} />
            ))}
          </div>
        </section>
      )}

      {/* Band 2: 4 Clean, Evenly-Balanced System Telemetry Cards */}
      {!hidden.includes('telemetry') && (
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {/* CPU & Thermals */}
          <div className="panel flex flex-col justify-between rounded-2xl p-4">
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                  <Cpu className="h-3.5 w-3.5 text-sky-400" />
                  <span>CPU</span>
                </div>
                <span
                  className={clsx(
                    'mono-num rounded-md border px-2 py-0.5 text-[11px] font-medium',
                    tempTone(system.cpu.tempC, 65, 80)
                  )}
                >
                  {formatTemp(system.cpu.tempC)}
                </span>
              </div>

              <div className="mb-2 flex items-baseline justify-between">
                <div className="mono-num text-3xl font-semibold tracking-tight text-zinc-50">
                  {isFiniteNum(system.cpu.percent) ? (
                    <>
                      {system.cpu.percent.toFixed(0)}
                      <span className="ml-0.5 text-sm font-normal text-zinc-400">%</span>
                    </>
                  ) : (
                    <span className="text-lg text-zinc-400">N/A</span>
                  )}
                </div>
                <div className="mono-num text-[11px] text-zinc-400">
                  Load {isFiniteNum(system.cpu.load1) ? system.cpu.load1.toFixed(2) : '--'}
                </div>
              </div>

              <SparkAreaChart
                data={cpuHist}
                timestamps={timestamps}
                color="#38bdf8"
                min={0}
                max={100}
                height={52}
                unit="%"
                threshold={80}
              />
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-[11px] text-zinc-400">
              <span className="truncate">{system.cpu.model}</span>
              <span className="mono-num shrink-0 text-zinc-300">{system.cpu.cores} cores</span>
            </div>
          </div>

          {/* Memory & Runtime */}
          <div className="panel flex flex-col justify-between rounded-2xl p-4">
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                  <MemoryStick className="h-3.5 w-3.5 text-indigo-400" />
                  <span>Memory</span>
                </div>
                <span className="mono-num rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] text-indigo-300">
                  {isFiniteNum(system.memory.percent) ? `${system.memory.percent.toFixed(0)}%` : 'N/A'}
                </span>
              </div>

              <div className="mb-2 flex items-baseline justify-between">
                <div className="mono-num text-3xl font-semibold tracking-tight text-zinc-50">
                  {formatBytes(system.memory.usedBytes, 1)}
                </div>
                <span className="mono-num text-xs text-zinc-400">
                  of {formatBytes(system.memory.totalBytes, 1)}
                </span>
              </div>

              <SparkAreaChart
                data={memHist}
                timestamps={timestamps}
                color="#818cf8"
                min={0}
                max={100}
                height={52}
                unit="%"
              />
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-[11px] text-zinc-400">
              <span>{formatBytes(system.memory.availableBytes, 1)} free</span>
              <button
                type="button"
                onClick={() => onTabChange('services')}
                className="mono-num text-emerald-300 hover:underline"
              >
                {totalContainers > 0 ? `${runningCount}/${totalContainers} up` : 'N/A'}
              </button>
            </div>
          </div>

          {/* Network & AdGuard */}
          <div className="panel flex flex-col justify-between rounded-2xl p-4">
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                  <Network className="h-3.5 w-3.5 text-cyan-400" />
                  <span>Network</span>
                </div>
                <span
                  className={clsx(
                    'mono-num inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px]',
                    services.adguard.available
                      ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300'
                      : 'border-white/10 bg-white/[0.04] text-zinc-400'
                  )}
                >
                  <ShieldCheck className="h-3 w-3" />
                  {services.adguard.available ? `${services.adguard.blockedPct ?? 0}%` : 'N/A'}
                </span>
              </div>

              <div className="mb-2 flex items-baseline justify-between gap-2">
                <div className="mono-num text-base font-semibold text-sky-300">
                  ↓ {formatBitrate(system.network.rxBps)}
                </div>
                <div className="mono-num text-base font-semibold text-indigo-300">
                  ↑ {formatBitrate(system.network.txBps)}
                </div>
              </div>

              <DualLineChart rxData={rxHist} txData={txHist} timestamps={timestamps} height={58} />
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-[11px] text-zinc-400">
              <span className="truncate">
                VPN: {services.vpn.connected ? `${services.vpn.city || services.vpn.country}` : 'Offline'}
              </span>
              <span className="mono-num text-zinc-300">
                {isFiniteNum(services.adguard.avgLatencyMs)
                  ? `${services.adguard.avgLatencyMs.toFixed(0)} ms DNS`
                  : 'DNS N/A'}
              </span>
            </div>
          </div>

          {/* Storage & Backups */}
          <div className="panel flex flex-col justify-between rounded-2xl p-4">
            <div>
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                  <HardDrive className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Storage</span>
                </div>
                <span
                  className={clsx(
                    'inline-flex items-center gap-1 text-[11px] font-medium',
                    anySmartFailed
                      ? 'text-rose-300'
                      : anySmartUnknown
                        ? 'text-zinc-400'
                        : 'text-emerald-300'
                  )}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  {anySmartFailed ? 'SMART Alert' : anySmartUnknown ? 'Partial' : 'SMART OK'}
                </span>
              </div>

              <div className="space-y-2.5">
                {system.drives.map((d) => (
                  <div key={d.id} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-zinc-200">{compactDriveLabel(d.label)}</span>
                      <div className="mono-num flex shrink-0 items-center gap-1.5 text-[11px]">
                        <span className="text-zinc-400">
                          {d.available
                            ? `${formatBytesDec(d.usedBytes, 0)} / ${formatBytesDec(d.totalBytes, 0)}`
                            : 'N/A'}
                        </span>
                        <span
                          className={clsx(
                            'rounded border px-1 py-0 text-[10px]',
                            tempTone(d.tempC, 42, 50)
                          )}
                        >
                          {isFiniteNum(d.tempC) ? `${d.tempC}°C` : '--'}
                        </span>
                      </div>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                      <div
                        className={clsx(
                          'h-full rounded-full transition-all duration-500',
                          !d.available || d.percent == null
                            ? 'bg-zinc-600'
                            : d.percent >= 85
                              ? 'bg-rose-400'
                              : d.percent >= 70
                                ? 'bg-amber-400'
                                : 'bg-sky-400'
                        )}
                        style={{
                          width: `${d.available && isFiniteNum(d.percent) ? Math.min(100, Math.max(2, d.percent)) : 0}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-[11px] text-zinc-400">
              <button
                type="button"
                onClick={() => onTabChange('backups')}
                className="inline-flex items-center gap-1.5 transition hover:text-zinc-200"
              >
                <Archive className="h-3 w-3 text-zinc-400" />
                <span>Backup {system.backups.ageHours != null ? `${system.backups.ageHours}h ago` : 'N/A'}</span>
                {system.backups.lastVerifiedOk === true && (
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0 text-[9px] font-medium text-emerald-300">
                    OK
                  </span>
                )}
              </button>
              <span className="mono-num text-zinc-300">
                {formatBytesDec(system.backups.latestSizeBytes, 0)}
              </span>
            </div>
          </div>
        </section>
      )}

      {/* Band 3: Recently Added in Jellyfin (Prominent Visual Poster Rail) */}
      {!hidden.includes('recent') && (
        <section className="space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
                Recently Added
              </h2>
              <span className="mono-num text-xs text-zinc-500">
                {playback.counts.movies ?? mediaRecent.length} movies · {playback.counts.episodes ?? 0} episodes
              </span>
            </div>
            <a
              href={jellyfinHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-400 transition hover:text-sky-300"
            >
              Open Jellyfin <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          {mediaRecent.length === 0 ? (
            <div className="panel rounded-2xl p-6 text-center text-xs text-zinc-400">
              No media indexed in Jellyfin yet.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
              {distinctRecent.map((item) => (
                <PosterShowcaseCard key={item.id} item={item} />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Band 4: Balanced Live Activity (Playback & Downloads | Compact Media Pipeline) */}
      {!hidden.includes('operations') && (
        <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* Left: Now Playing & Active Downloads */}
          <div className="space-y-4 xl:col-span-5">
            <div className="panel rounded-2xl p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Tv className="h-4 w-4 text-sky-400" />
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Now Playing
                  </h2>
                  <span className="mono-num rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-zinc-300">
                    {playback.available ? `${playback.activeCount} live` : 'N/A'}
                  </span>
                </div>
                <a
                  href={jellyfinHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-100"
                >
                  Jellyfin <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              {playback.sessions.length === 0 ? (
                <div className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3 text-xs text-zinc-400">
                  <span>
                    {playback.available
                      ? `Idle · ${playback.counts.movies ?? 0} movies · Intel VAAPI ready`
                      : 'Jellyfin unavailable'}
                  </span>
                  <span className="h-2 w-2 rounded-full bg-zinc-600" />
                </div>
              ) : (
                <div className="space-y-2.5">
                  {playback.sessions.slice(0, 2).map((s) => (
                    <div
                      key={s.id}
                      className="space-y-2 rounded-xl border border-white/[0.07] bg-white/[0.025] p-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="truncate text-xs font-semibold text-zinc-100">
                          {s.title}
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-sky-300">
                          {s.isHardwareTranscode && <Zap className="h-3 w-3 text-amber-300" />}
                          {s.playMethod}
                          {s.isPaused ? (
                            <Pause className="h-3 w-3 text-amber-400" />
                          ) : (
                            <Play className="h-3 w-3 text-sky-400" />
                          )}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                          <div
                            className="h-full rounded-full bg-sky-400"
                            style={{ width: `${Math.min(100, s.progressPct)}%` }}
                          />
                        </div>
                        <span className="mono-num text-[11px] text-zinc-400">
                          {s.progressPct.toFixed(0)}% · -{formatDuration(s.remainingSec)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="panel rounded-2xl p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ArrowDownToLine className="h-4 w-4 text-indigo-400" />
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Downloads
                  </h2>
                  <span className="mono-num rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] text-zinc-300">
                    {downloads.available ? activeDownloads.length : 'N/A'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onTabChange('downloads')}
                  className="mono-num inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-100"
                >
                  ↓ {formatByteRate(downloads.dlSpeedBps)}
                </button>
              </div>

              {!downloads.available ? (
                <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3.5 py-3 text-xs text-rose-300">
                  {downloads.error || 'qBittorrent unreachable'}
                </div>
              ) : activeDownloads.length === 0 ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3 text-xs text-zinc-400">
                  <span className="truncate">
                    No active downloads ·{' '}
                    {completedInClient > 0
                      ? `${completedInClient} finished`
                      : downloads.vpnProtected
                        ? 'Gluetun connected'
                        : 'VPN connection unconfirmed'}
                  </span>
                  <span
                    className={clsx(
                      'h-2 w-2 shrink-0 rounded-full',
                      downloads.vpnProtected ? 'bg-emerald-400' : 'bg-rose-400'
                    )}
                  />
                </div>
              ) : (
                <div className="space-y-2.5">
                  {activeDownloads.slice(0, 2).map((d) => (
                    <div
                      key={d.id}
                      className="space-y-2 rounded-xl border border-white/[0.07] bg-white/[0.025] p-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="min-w-0 truncate text-xs font-medium text-zinc-100">
                          {d.title}
                        </span>
                        <span className="mono-num shrink-0 rounded-md bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-300">
                          {d.dlSpeedBps > 0 ? formatByteRate(d.dlSpeedBps) : formatDownloadState(d)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                          <div
                            className="h-full rounded-full bg-indigo-400"
                            style={{ width: `${Math.min(100, Math.max(2, d.progressPct))}%` }}
                          />
                        </div>
                        <span className="mono-num shrink-0 text-[11px] text-zinc-400">
                          {d.progressPct.toFixed(0)}% · {formatDuration(d.etaSec)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Compact Media Pipeline (Top 4) */}
          <div className="panel flex flex-col justify-between rounded-2xl p-4 xl:col-span-7">
            <div>
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Film className="h-4 w-4 text-sky-400" />
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Media Pipeline
                  </h2>
                  <span className="mono-num text-[11px] text-zinc-500">
                    {data.libraryStats.movies} movies · {data.libraryStats.missingMonitored} missing
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onOpenPipeline}
                  className="inline-flex items-center gap-1 text-xs font-medium text-sky-400 transition hover:text-sky-300"
                >
                  Full Pipeline <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {pipeline.length === 0 ? (
                <div className="py-8 text-center text-xs text-zinc-500">
                  No tracked movies or series yet.
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {pipeline.slice(0, 4).map((item) => {
                    const stageList = [
                      { key: 'Req', st: item.stages.requested },
                      { key: 'Src', st: item.stages.searched },
                      { key: 'DL', st: item.stages.downloaded },
                      { key: 'Imp', st: item.stages.imported },
                      { key: 'JF', st: item.stages.jellyfin },
                    ];
                    return (
                      <div
                        key={item.canonicalKey}
                        className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <div className="h-11 w-8 shrink-0 overflow-hidden rounded-md bg-zinc-900 ring-1 ring-white/10">
                            {item.posterUrl ? (
                              <img
                                src={item.posterUrl}
                                alt={item.title}
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-zinc-600">
                                <Film className="h-3.5 w-3.5" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-zinc-100">
                              {item.title}
                              {item.year ? (
                                <span className="ml-1 text-zinc-500">({item.year})</span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-400">
                              {item.quality.resolution && (
                                <span className="mono-num rounded bg-sky-500/10 px-1.5 text-sky-300">
                                  {item.quality.resolution}
                                </span>
                              )}
                              {item.quality.videoCodec && (
                                <span className="mono-num rounded bg-white/[0.06] px-1.5 text-zinc-300">
                                  {item.quality.videoCodec}
                                </span>
                              )}
                              <span className="mono-num">{formatRelativeTime(item.latestAt)}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-3">
                          <div
                            className="hidden items-center gap-1.5 sm:flex"
                            title="Request → Search → Download → Import → Jellyfin"
                          >
                            {stageList.map((s) => (
                              <div key={s.key} className="flex flex-col items-center gap-0.5">
                                <span
                                  className={clsx(
                                    'h-2 w-2 rounded-full',
                                    STAGE_DOT_TONE[s.st.status] || 'bg-zinc-700'
                                  )}
                                  title={`${s.key}: ${s.st.detail || s.st.status}`}
                                />
                                <span className="mono-num text-[9px] text-zinc-500">{s.key}</span>
                              </div>
                            ))}
                          </div>
                          <span
                            className={clsx(
                              'rounded-lg border px-2 py-0.5 text-[10px] font-medium capitalize',
                              item.overallState === 'available'
                                ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                                : item.overallState === 'failed'
                                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                                  : item.overallState === 'downloading' || item.overallState === 'importing'
                                    ? 'border-sky-500/25 bg-sky-500/10 text-sky-300'
                                    : 'border-white/10 bg-white/[0.04] text-zinc-300'
                            )}
                          >
                            {item.jellyfinVerified ? 'Verified' : item.overallState}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
