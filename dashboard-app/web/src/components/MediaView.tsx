import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Film,
  GitCompare,
  HardDrive,
  Pause,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Tv,
  Zap,
} from 'lucide-react';
import clsx from 'clsx';
import { LibrarySearch } from './LibrarySearch';
import type {
  DownloadsData,
  LibraryStats,
  MediaCatalogResponse,
  MediaPipelineItem,
  MediaPipelineStage,
  OverviewResponse,
  PlaybackData,
} from '../types';
import {
  formatByteRate,
  formatBytes,
  formatDuration,
  formatDownloadState,
  formatRelativeTime,
  formatShortDate,
  formatShortDateTime,
} from '../utils/format';

type StageFilter = 'all' | 'available' | 'downloading' | 'requested' | 'missing' | 'failed';
type BacklogTab = 'upcoming' | 'missing' | 'requests' | 'library';

const STAGE_STYLES: Record<string, string> = {
  done: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  active: 'border-sky-500/30 bg-sky-500/15 text-sky-300',
  pending: 'border-white/10 bg-zinc-900 text-zinc-500',
  failed: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
  skipped: 'border-white/10 bg-zinc-900/60 text-zinc-500',
};

function StagePill({ label, stage }: { label: string; stage: MediaPipelineStage }) {
  return (
    <div
      className={clsx(
        'flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium',
        STAGE_STYLES[stage.status] || STAGE_STYLES.pending
      )}
      title={stage.detail || stage.status}
    >
      <span
        className={clsx(
          'h-1.5 w-1.5 rounded-full',
          stage.status === 'done'
            ? 'bg-emerald-400'
            : stage.status === 'active'
              ? 'bg-sky-400 animate-pulse'
              : stage.status === 'failed'
                ? 'bg-rose-400'
                : 'bg-zinc-600'
        )}
      />
      <span>{label}</span>
    </div>
  );
}

function PipelineCard({ item }: { item: MediaPipelineItem }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="panel overflow-hidden rounded-xl">
      <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="h-[64px] w-[44px] shrink-0 overflow-hidden rounded-lg bg-zinc-900 ring-1 ring-white/10">
            {item.posterUrl ? (
              <img
                src={item.posterUrl}
                alt={item.title}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-zinc-600">
                {item.mediaType === 'tv' ? (
                  <Tv className="h-4 w-4" />
                ) : (
                  <Film className="h-4 w-4" />
                )}
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-semibold text-zinc-100">
                {item.title}
                {item.year ? <span className="ml-1 font-normal text-zinc-400">({item.year})</span> : null}
              </span>
              <span className="rounded border border-white/10 bg-zinc-800/80 px-1.5 py-0 text-[10px] uppercase text-zinc-300">
                {item.mediaType}
              </span>
              {item.jellyfinVerified ? (
                <span className="inline-flex items-center gap-1 rounded border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0 text-[10px] font-medium text-emerald-300">
                  <CheckCircle2 className="h-2.5 w-2.5" />
                  Jellyfin Verified
                </span>
              ) : (
                <span
                  className={clsx(
                    'rounded border px-1.5 py-0 text-[10px] font-medium capitalize',
                    item.overallState === 'failed'
                      ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                      : item.overallState === 'downloading' || item.overallState === 'importing'
                        ? 'border-sky-500/25 bg-sky-500/10 text-sky-300'
                        : 'border-white/10 bg-zinc-800/80 text-zinc-300'
                  )}
                >
                  {item.overallState}
                </span>
              )}
            </div>

            {/* Probe-verified quality + codec pills */}
            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              {item.quality.resolution && (
                <span className="mono-num rounded border border-sky-500/25 bg-sky-500/10 px-1.5 py-0 font-semibold text-sky-300">
                  {item.quality.resolution}
                </span>
              )}
              {item.quality.videoCodec && (
                <span className="mono-num rounded border border-white/10 bg-zinc-800/80 px-1.5 py-0 text-zinc-200">
                  {item.quality.videoCodec}
                  {item.quality.bitDepth ? ` ${item.quality.bitDepth}-bit` : ''}
                </span>
              )}
              {item.quality.hdr && (
                <span className="mono-num rounded border border-amber-500/25 bg-amber-500/10 px-1.5 py-0 text-amber-300">
                  {item.quality.hdr}
                </span>
              )}
              {item.quality.audioCodec && (
                <span className="mono-num rounded border border-white/10 bg-zinc-900 px-1.5 py-0 text-zinc-400">
                  {item.quality.audioCodec}
                </span>
              )}
              {item.quality.fileSizeBytes != null && (
                <span className="mono-num text-zinc-400">
                  {formatBytes(item.quality.fileSizeBytes, 1)}
                </span>
              )}
              {item.quality.hwTranscodeFriendly === true && (
                <span className="inline-flex items-center gap-0.5 rounded border border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0 text-emerald-300">
                  <Zap className="h-2.5 w-2.5" /> VAAPI Ready
                </span>
              )}
              {item.quality.mismatchNote && (
                <span
                  className="inline-flex items-center gap-1 rounded border border-amber-500/25 bg-amber-500/10 px-1.5 py-0 text-amber-300"
                  title={item.quality.mismatchNote}
                >
                  <AlertTriangle className="h-2.5 w-2.5" />
                  {item.quality.mismatchNote}
                </span>
              )}
            </div>

            {item.activeDownload && (
              <div className="flex max-w-md items-center gap-2 pt-1">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-indigo-400"
                    style={{ width: `${Math.min(100, Math.max(2, item.activeDownload.progressPct))}%` }}
                  />
                </div>
                <span className="mono-num text-[10px] text-indigo-300">
                  {item.activeDownload.progressPct.toFixed(1)}% ·{' '}
                  {formatByteRate(item.activeDownload.dlSpeedBps)} · ETA{' '}
                  {formatDuration(item.activeDownload.etaSec)}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* 5-Stage Stepper + Expand */}
        <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
          <div className="flex flex-wrap items-center gap-1">
            <StagePill label="Req" stage={item.stages.requested} />
            <StagePill label="Search" stage={item.stages.searched} />
            <StagePill label="DL" stage={item.stages.downloaded} />
            <StagePill label="Import" stage={item.stages.imported} />
            <StagePill label="Jellyfin" stage={item.stages.jellyfin} />
          </div>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 transition hover:border-white/20 hover:text-white"
          >
            <span>{expanded ? 'Hide' : 'Timeline'}</span>
            {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-3 border-t border-white/[0.06] bg-zinc-950/60 px-3.5 py-3 text-xs">
          {/* Stage breakdown */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {(
              [
                ['1. Request', item.stages.requested],
                ['2. Search / Grab', item.stages.searched],
                ['3. Download', item.stages.downloaded],
                ['4. Import', item.stages.imported],
                ['5. Jellyfin', item.stages.jellyfin],
              ] as const
            ).map(([label, st]) => (
              <div
                key={label}
                className="rounded-lg border border-white/[0.06] bg-zinc-900/60 p-2"
              >
                <div className="flex items-center justify-between text-[10px] text-zinc-400">
                  <span className="font-semibold text-zinc-300">{label}</span>
                  <span className="capitalize">{st.status}</span>
                </div>
                <div className="mt-1 text-[11px] text-zinc-300">{st.detail || '--'}</div>
                {st.at && (
                  <div className="mono-num mt-0.5 text-[10px] text-zinc-500">
                    {formatShortDateTime(st.at)}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Events + Deep links */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Synchronisation & Activity Events ({item.events.length})
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {item.jellyfinWatchUrl && (
                <a
                  href={item.jellyfinWatchUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20"
                >
                  Watch in Jellyfin <ExternalLink className="h-3 w-3" />
                </a>
              )}
              {item.arrUrl && (
                <a
                  href={item.arrUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded border border-white/10 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 hover:text-white"
                >
                  {item.mediaType === 'movie' ? 'Radarr' : 'Sonarr'}{' '}
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
              {item.seerrUrl && (
                <a
                  href={item.seerrUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded border border-white/10 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-300 hover:text-white"
                >
                  Seerr <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>

          {item.events.length === 0 ? (
            <div className="text-[11px] text-zinc-500">No historical events recorded.</div>
          ) : (
            <div className="divide-y divide-white/[0.05] rounded-lg border border-white/[0.06] bg-zinc-900/40 px-2.5">
              {item.events.map((ev) => (
                <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-[11px]">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="rounded border border-white/10 bg-zinc-800 px-1.5 py-0 text-[10px] text-zinc-300">
                      {ev.source}
                    </span>
                    <span className="font-medium text-zinc-200">{ev.status}</span>
                    <span className="truncate text-zinc-400">{ev.detail}</span>
                  </div>
                  <span className="mono-num shrink-0 text-[10px] text-zinc-500">
                    {formatShortDateTime(ev.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function MediaView({
  view,
  onViewChange,
  playback,
  downloads,
  pipeline,
  libraryStats,
  catalog,
  shortcuts,
  syncing,
  reconciling,
  onSyncLibrary,
  onReconcile,
}: {
  view: 'library' | 'pipeline';
  onViewChange: (view: 'library' | 'pipeline') => void;
  playback: PlaybackData;
  downloads: DownloadsData;
  pipeline: MediaPipelineItem[];
  libraryStats: LibraryStats;
  catalog: MediaCatalogResponse | null;
  shortcuts?: OverviewResponse['services']['shortcuts'];
  syncing: boolean;
  reconciling: boolean;
  onSyncLibrary: () => void;
  onReconcile: () => void;
}) {
  const [filter, setFilter] = useState<StageFilter>('all');
  const [query, setQuery] = useState('');
  const [backlogTab, setBacklogTab] = useState<BacklogTab>('upcoming');

  const jellyfinHref = shortcuts?.find((s) => s.id === 'jellyfin')?.href || '#';
  const qbitHref = shortcuts?.find((s) => s.id === 'qbittorrent')?.href || '#';
  const seerrHref = shortcuts?.find((s) => s.id === 'seerr')?.href || '#';

  const activePipeline = catalog?.pipeline || pipeline;
  const filteredPipeline = useMemo(
    () =>
      activePipeline
        .filter((item) => (filter === 'all' ? true : item.overallState === filter))
        .filter((item) =>
          query.trim()
            ? `${item.title} ${item.year || ''} ${item.quality.videoCodec || ''} ${item.quality.resolution || ''}`
                .toLowerCase()
                .includes(query.toLowerCase())
            : true
        ),
    [activePipeline, filter, query]
  );

  const upcoming = catalog?.upcoming || [];
  const missing = catalog?.missing || [];
  const requests = catalog?.requests || [];
  const recent = catalog?.recent || [];

  return (
    <div className="space-y-4">
      <div className="inline-flex gap-1 rounded-xl border border-white/10 bg-white/[0.025] p-1" role="group" aria-label="Media view">
        {(['library', 'pipeline'] as const).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={view === id}
            className={clsx(
              'rounded-lg px-3 py-1.5 text-sm font-medium',
              view === id ? 'bg-sky-500/18 text-sky-200' : 'text-zinc-400 hover:text-zinc-100'
            )}
            onClick={() => onViewChange(id)}
          >
            {id === 'library' ? 'Library' : 'Activity & pipeline'}
          </button>
        ))}
      </div>
      <div hidden={view !== 'library'}>
        <LibrarySearch />
      </div>
      <div className="space-y-4" hidden={view !== 'pipeline'}>
      {/* Library Stats & Sync Control Bar */}
      <section className="panel flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5">
        <div className="grid grid-cols-2 gap-4 sm:flex sm:flex-wrap sm:items-center sm:gap-6">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Jellyfin Library
            </div>
            <div className="mono-num text-sm font-semibold text-zinc-100">
              {libraryStats.movies} Movies · {libraryStats.series} Series · {libraryStats.episodes} Ep
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Media Footprint
            </div>
            <div className="mono-num text-sm font-semibold text-sky-300">
              {formatBytes(libraryStats.totalSizeBytes, 1)}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Resolution Split
            </div>
            <div className="mono-num text-xs text-zinc-200">
              {Object.entries(libraryStats.byResolution)
                .map(([k, v]) => `${v}×${k}`)
                .join(' · ') || 'N/A'}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Transcode Readiness
            </div>
            <div className="mono-num text-xs text-zinc-200">
              <span className="text-emerald-300">{libraryStats.hwFriendlyCount} VAAPI</span>
              <span className="mx-1 text-zinc-600">/</span>
              <span className="text-amber-300">{libraryStats.swTranscodeCount} SW</span>
            </div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Pipeline Sync
            </div>
            <div className="mono-num text-xs">
              {libraryStats.syncDriftCount > 0 ? (
                <span className="text-amber-300">{libraryStats.syncDriftCount} drift detected</span>
              ) : (
                <span className="text-emerald-300">In Sync (0 drift)</span>
              )}
              {libraryStats.lastReconcileAt && (
                <span className="ml-1.5 text-zinc-500">
                  · {formatRelativeTime(libraryStats.lastReconcileAt)}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onReconcile}
            disabled={reconciling}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/20 hover:bg-zinc-800 disabled:opacity-60"
          >
            <GitCompare className={clsx('h-3.5 w-3.5 text-indigo-400', reconciling && 'animate-pulse')} />
            {reconciling ? 'Reconciling...' : 'Reconcile'}
          </button>
          <button
            type="button"
            onClick={onSyncLibrary}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-60"
          >
            <RefreshCw className={clsx('h-3.5 w-3.5', syncing && 'animate-spin')} />
            {syncing ? 'Syncing...' : 'Sync Jellyfin'}
          </button>
        </div>
      </section>

      {/* Active Playback & Active Downloads */}
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="panel rounded-xl p-3.5">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Tv className="h-4 w-4 text-sky-400" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                Active Playback
              </h2>
              <span className="mono-num rounded-full border border-white/10 bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-300">
                {playback.available ? `${playback.activeCount} live` : 'Unavailable'}
              </span>
            </div>
            <a
              href={jellyfinHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 hover:text-white"
            >
              Jellyfin <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          {playback.sessions.length === 0 ? (
            <div className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-zinc-950/60 px-3 py-2.5 text-xs text-zinc-400">
              <span>
                {playback.available
                  ? 'No active streams · Hardware transcoding ready'
                  : 'Jellyfin session telemetry unavailable'}
              </span>
              <span className="h-2 w-2 rounded-full bg-zinc-600" />
            </div>
          ) : (
            <div className="space-y-2.5">
              {playback.sessions.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center gap-3 rounded-lg border border-white/[0.08] bg-zinc-950/70 p-2.5"
                >
                  {s.posterUrl ? (
                    <img
                      src={s.posterUrl}
                      alt={s.title}
                      className="h-14 w-10 shrink-0 rounded object-cover ring-1 ring-white/10"
                    />
                  ) : (
                    <div className="flex h-14 w-10 shrink-0 items-center justify-center rounded bg-zinc-800 text-zinc-500">
                      <Tv className="h-4 w-4" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-zinc-100">{s.title}</div>
                        <div className="truncate text-[11px] text-zinc-400">
                          {s.subtitle ? `${s.subtitle} · ` : ''}
                          {s.user} on {s.device} ({s.client})
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className={clsx(
                            'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium',
                            s.playMethod === 'DirectPlay'
                              ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                              : 'border-amber-500/25 bg-amber-500/10 text-amber-300'
                          )}
                        >
                          {s.isHardwareTranscode && <Zap className="h-2.5 w-2.5" />}
                          {s.playMethod}
                          {s.hwAccelType ? ` (${s.hwAccelType.toUpperCase()})` : ''}
                        </span>
                        {s.isPaused ? (
                          <Pause className="h-3.5 w-3.5 text-amber-400" />
                        ) : (
                          <Play className="h-3.5 w-3.5 text-sky-400" />
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800">
                        <div
                          className="h-full rounded-full bg-sky-400"
                          style={{ width: `${Math.min(100, s.progressPct)}%` }}
                        />
                      </div>
                      <span className="mono-num shrink-0 text-[10px] text-zinc-400">
                        {s.progressPct.toFixed(0)}% · -{formatDuration(s.remainingSec)}
                      </span>
                    </div>
                    {(s.transcodeFps != null || s.transcodeReasons.length > 0) && (
                      <div className="mono-num text-[10px] text-zinc-400">
                        {s.transcodeFps != null ? `${s.transcodeFps} fps` : ''}
                        {s.transcodeBitrate
                          ? ` · ${(s.transcodeBitrate / 1_000_000).toFixed(1)} Mb/s`
                          : ''}
                        {s.transcodeReasons.length > 0
                          ? ` · Reason: ${s.transcodeReasons.join(', ')}`
                          : ''}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="panel rounded-xl p-3.5">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ArrowDownToLine className="h-4 w-4 shrink-0 text-indigo-400" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                Download Queue & Imports
              </h2>
              <span className="mono-num rounded-full border border-white/10 bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-300">
                {downloads.available ? downloads.activeCount : 'N/A'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="mono-num whitespace-nowrap text-[11px] text-zinc-400">
                ↓ {formatByteRate(downloads.dlSpeedBps)} · ↑ {formatByteRate(downloads.ulSpeedBps)}
              </span>
              <a
                href={qbitHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium text-zinc-400 hover:text-white"
              >
                qBittorrent <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          {!downloads.available ? (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
              {downloads.error || 'qBittorrent API unreachable'}
            </div>
          ) : downloads.items.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-zinc-950/60 px-3 py-2.5 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-2">
                <ShieldCheck
                  className={clsx(
                    'h-3.5 w-3.5 shrink-0',
                    downloads.vpnProtected ? 'text-emerald-400' : 'text-rose-400'
                  )}
                />
                Queue empty ·{' '}
                {downloads.vpnProtected ? 'Protected by NordVPN WireGuard killswitch' : 'VPN down'}
              </span>
              <a
                href={seerrHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium text-indigo-400 hover:text-indigo-300"
              >
                Request Media <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          ) : (
            <div className="space-y-2">
              {downloads.items.map((d) => (
                <div
                  key={d.id}
                  className="space-y-1.5 rounded-lg border border-white/[0.08] bg-zinc-950/70 p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="shrink-0 rounded border border-white/10 bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase text-zinc-300">
                        {d.category}
                      </span>
                      <span className="truncate text-xs font-medium text-zinc-100">{d.title}</span>
                    </div>
                    <span className="mono-num shrink-0 text-[11px] font-medium text-sky-300">
                      {d.dlSpeedBps > 0 ? formatByteRate(d.dlSpeedBps) : formatDownloadState(d)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className={clsx(
                          'h-full rounded-full',
                          d.warning ? 'bg-amber-400' : 'bg-indigo-400'
                        )}
                        style={{ width: `${Math.min(100, Math.max(2, d.progressPct))}%` }}
                      />
                    </div>
                    <span className="mono-num shrink-0 text-[10px] text-zinc-400">
                      {d.progressPct.toFixed(1)}% · {formatBytes(d.sizeBytes, 1)} · ETA{' '}
                      {formatDuration(d.etaSec)} · {d.seeds}S/{d.peers}P
                    </span>
                  </div>
                  {d.warning && <div className="text-[11px] text-amber-300">{d.warning}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Grouped Unified Media Pipeline */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-sky-400" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              End-to-End Media Pipeline ({filteredPipeline.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search title, codec, resolution..."
                className="w-56 rounded-lg border border-white/10 bg-zinc-950 py-1 pl-8 pr-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-sky-400/50 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950/80 p-0.5">
              {(
                [
                  ['all', 'All'],
                  ['available', 'Verified'],
                  ['downloading', 'Active'],
                  ['requested', 'Requested'],
                  ['missing', 'Missing'],
                  ['failed', 'Failed'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id)}
                  className={clsx(
                    'rounded px-2 py-0.5 text-[11px] font-medium transition',
                    filter === id ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredPipeline.length === 0 ? (
          <div className="panel rounded-xl p-6 text-center text-xs text-zinc-500">
            No media items match the active filter.
          </div>
        ) : (
          <div className="space-y-2">
            {filteredPipeline.map((item) => (
              <PipelineCard key={item.canonicalKey} item={item} />
            ))}
          </div>
        )}
      </section>

      {/* Backlog, Requests, Upcoming & Library Tabs */}
      <section className="panel overflow-hidden rounded-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                ['upcoming', `Upcoming Releases (${upcoming.length})`],
                ['missing', `Missing Monitored (${missing.length})`],
                ['requests', `Seerr Requests (${requests.length})`],
                ['library', `Recently Indexed (${recent.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setBacklogTab(id)}
                className={clsx(
                  'rounded-md px-2.5 py-1 text-xs font-medium transition',
                  backlogTab === id
                    ? 'bg-zinc-800 text-zinc-100 ring-1 ring-white/10'
                    : 'text-zinc-400 hover:text-zinc-200'
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-3.5">
          {backlogTab === 'upcoming' && (
            upcoming.length === 0 ? (
              <div className="py-4 text-center text-xs text-zinc-500">
                No upcoming movies or episodes scheduled.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {upcoming.map((u) => (
                  <div key={u.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Calendar className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-100">
                          {u.title} {u.year ? `(${u.year})` : ''}
                        </div>
                        <div className="text-[11px] text-zinc-400">
                          {u.releaseType} · {u.subtitle || u.mediaType}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className="mono-num text-[11px] text-sky-300">
                        {formatShortDate(u.releaseDate)} ({formatRelativeTime(u.releaseDate)})
                      </span>
                      <a
                        href={u.href}
                        target="_blank"
                        rel="noreferrer"
                        className="text-zinc-500 hover:text-zinc-200"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {backlogTab === 'missing' && (
            missing.length === 0 ? (
              <div className="py-4 text-center text-xs text-zinc-500">
                All monitored titles have files on disk.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {missing.map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-100">
                          {m.title} {m.year ? `(${m.year})` : ''}
                        </div>
                        <div className="text-[11px] text-zinc-400">
                          Status: {m.status}
                          {m.qualityProfile ? ` · Profile: ${m.qualityProfile}` : ''}
                          {m.subtitle && m.subtitle !== m.status ? ` · ${m.subtitle}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5">
                      {m.releaseDate && (
                        <span className="mono-num text-[11px] text-zinc-400">
                          {formatShortDate(m.releaseDate)}
                        </span>
                      )}
                      <a
                        href={m.href}
                        target="_blank"
                        rel="noreferrer"
                        className="text-zinc-500 hover:text-zinc-200"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {backlogTab === 'requests' && (
            requests.length === 0 ? (
              <div className="py-4 text-center text-xs text-zinc-500">
                No Seerr requests recorded.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {requests.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-zinc-100">
                          {r.title} {r.year ? `(${r.year})` : ''}
                        </span>
                        <span className="mono-num rounded bg-zinc-800 px-1.5 py-0 text-[10px] text-zinc-400">
                          #{r.id}
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        Requested by {r.requestedBy} · {formatShortDateTime(r.createdAt)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded border border-white/10 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300">
                        Req: {r.requestStatusLabel}
                      </span>
                      <span
                        className={clsx(
                          'rounded border px-1.5 py-0.5 text-[10px] font-medium',
                          r.jellyfinVerified
                            ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                            : 'border-white/10 bg-zinc-800/80 text-zinc-300'
                        )}
                      >
                        {r.jellyfinVerified ? 'Jellyfin Verified' : r.mediaStatusLabel}
                      </span>
                      <a
                        href={r.href}
                        target="_blank"
                        rel="noreferrer"
                        className="text-zinc-500 hover:text-zinc-200"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {backlogTab === 'library' && (
            recent.length === 0 ? (
              <div className="py-4 text-center text-xs text-zinc-500">
                No indexed media items found in Jellyfin.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {recent.map((m) => (
                  <a
                    key={m.id}
                    href={m.watchUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-3 rounded-lg border border-white/[0.07] bg-zinc-950/60 p-2.5 transition hover:border-white/20 hover:bg-zinc-900"
                  >
                    <div className="h-16 w-11 shrink-0 overflow-hidden rounded bg-zinc-900 ring-1 ring-white/10">
                      {m.posterUrl ? (
                        <img src={m.posterUrl} alt={m.title} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-600">
                          <HardDrive className="h-4 w-4" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 text-xs font-semibold text-zinc-100">
                        {m.title}
                      </div>
                      <div className="mono-num mt-0.5 text-[10px] text-zinc-400">
                        {m.year || m.type}
                        {m.runtimeMin ? ` · ${m.runtimeMin}m` : ''}
                        {m.fileSizeBytes ? ` · ${formatBytes(m.fileSizeBytes, 1)}` : ''}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1 text-[10px]">
                        {m.resolution && (
                          <span className="mono-num rounded bg-sky-500/10 px-1 text-sky-300">
                            {m.resolution}
                          </span>
                        )}
                        {m.videoCodec && (
                          <span className="mono-num rounded bg-zinc-800 px-1 text-zinc-300">
                            {m.videoCodec}
                            {m.bitDepth ? ` ${m.bitDepth}b` : ''}
                          </span>
                        )}
                        {m.hdr && (
                          <span className="mono-num rounded bg-amber-500/10 px-1 text-amber-300">
                            {m.hdr}
                          </span>
                        )}
                      </div>
                    </div>
                  </a>
                ))}
              </div>
            )
          )}
        </div>
      </section>
      </div>
    </div>
  );
}
