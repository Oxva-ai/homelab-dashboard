import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  HardDrive,
  MemoryStick,
  Network,
  RotateCcw,
  Thermometer,
  XCircle,
  Zap,
} from 'lucide-react';
import clsx from 'clsx';
import type { ServicesData, SystemData, TimeRange } from '../types';
import {
  formatBitrate,
  formatBytes,
  formatBytesDec,
  formatDiskIoRate,
  formatPct,
  formatRelativeTime,
  formatShortDateTime,
  formatTemp,
  isFiniteNum,
  tempTone,
} from '../utils/format';
import { AppLogo } from './AppLogo';
import { StatusBadge } from './StatusBadge';
import { TimeSeriesChart } from './TimeSeriesChart';

type ContainerSortKey = 'name' | 'cpu' | 'mem' | 'restarts';
const HISTORY_RANGES: TimeRange[] = ['1h', '24h', '7d', '30d', '90d'];

export function SystemView({
  system,
  services,
  range,
  onRangeChange,
  loadingHistory,
}: {
  system: SystemData;
  services: ServicesData;
  range: TimeRange;
  onRangeChange: (r: TimeRange) => void;
  loadingHistory: boolean;
}) {
  const [sortKey, setSortKey] = useState<ContainerSortKey>('mem');

  const timestamps = system.history.map((h) => h.ts);
  const cpuData = system.history.map((h) => h.cpu);
  const memData = system.history.map((h) => h.mem);
  const cpuTempData = system.history.map((h) => h.cpuTemp);
  const ssdTempData = system.history.map((h) => h.ssdTemp);
  const hdd2tbTempData = system.history.map((h) => h.hdd2tbTemp);
  const hdd500TempData = system.history.map((h) => h.hdd500gbTemp);
  const rxData = system.history.map((h) => h.rxBps);
  const txData = system.history.map((h) => h.txBps);
  const diskReadData = system.history.map((h) => h.diskReadBps);
  const diskWriteData = system.history.map((h) => h.diskWriteBps);
  const gpuData = system.history.map((h) => h.gpuPct);

  const sortedContainers = useMemo(() => {
    const copy = [...services.containers];
    copy.sort((a, b) => {
      if (sortKey === 'cpu') return (b.cpuPct ?? -1) - (a.cpuPct ?? -1);
      if (sortKey === 'mem') return (b.memUsedBytes ?? -1) - (a.memUsedBytes ?? -1);
      if (sortKey === 'restarts') return b.restartCount - a.restartCount;
      return a.name.localeCompare(b.name);
    });
    return copy;
  }, [services.containers, sortKey]);

  const memTotal = system.memory.totalBytes || 1;
  const usedPct = isFiniteNum(system.memory.usedBytes) ? (system.memory.usedBytes / memTotal) * 100 : 0;
  const cachedPct = isFiniteNum(system.memory.cachedBytes)
    ? Math.min(100 - usedPct, (system.memory.cachedBytes / memTotal) * 100)
    : 0;

  return (
    <div className="space-y-4">
      {/* Header & Range Selector */}
      <section className="panel overflow-hidden rounded-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
            <HardDrive className="h-4 w-4 text-emerald-400" />
            <span>Storage Capacity & SMART Health</span>
          </div>
          <span className="mono-num text-[11px] text-zinc-400">
            {system.drives[0]?.smartUpdatedAt
              ? `SMART sampled ${formatRelativeTime(system.drives[0].smartUpdatedAt)}`
              : 'SMART timestamp unavailable'}
            {system.drives.some((d) => d.smartStale) ? ' (Stale)' : ''}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/[0.06] bg-zinc-950/60 text-[11px] uppercase tracking-wider text-zinc-400">
              <tr>
                <th className="px-4 py-2.5">Drive</th>
                <th className="px-4 py-2.5">Model / FS</th>
                <th className="px-4 py-2.5">Capacity</th>
                <th className="px-4 py-2.5">Temp</th>
                <th className="px-4 py-2.5">SMART</th>
                <th className="px-4 py-2.5">Power-On</th>
                <th className="px-4 py-2.5">Sectors / CRC / Wear</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {system.drives.map((d) => (
                <tr key={d.id} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-zinc-100">{d.label}</div>
                    <div className="mono-num text-[10px] text-zinc-500">{d.device}</div>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="mono-num text-zinc-300">{d.model}</div>
                    <div className="mono-num text-[10px] text-zinc-500">{d.fsType}</div>
                  </td>
                  <td className="mono-num px-4 py-2.5 text-zinc-200">
                    {d.available
                      ? `${formatBytesDec(d.usedBytes)} / ${formatBytesDec(d.totalBytes)} (${d.percent}%)`
                      : 'Unavailable'}
                  </td>
                  <td className="mono-num px-4 py-2.5">
                    <span className={clsx('rounded border px-1.5 py-0.5 text-[11px]', tempTone(d.tempC, 42, 50))}>
                      {formatTemp(d.tempC)}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    {d.smartPassed === true ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Passed
                      </span>
                    ) : d.smartPassed === false ? (
                      <span className="inline-flex items-center gap-1 text-rose-400">
                        <XCircle className="h-3.5 w-3.5" /> Failed
                      </span>
                    ) : (
                      <span className="text-zinc-400">Unknown</span>
                    )}
                  </td>
                  <td className="mono-num px-4 py-2.5 text-zinc-300">
                    {d.powerOnHours != null ? `${d.powerOnHours.toLocaleString()}h` : 'N/A'}
                  </td>
                  <td className="mono-num px-4 py-2.5 text-zinc-400">
                    Realloc {d.reallocated ?? 'N/A'} · Pend {d.pending ?? 'N/A'} · CRC{' '}
                    {d.crcErrors ?? 'N/A'}
                    {d.wearPct != null ? ` · ${d.wearPct}% wear` : ''}
                    {d.tbwGb != null ? ` · ${d.tbwGb} GB TBW` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-sm font-semibold text-zinc-100">Host Hardware & Runtime Telemetry</h1>
            <span
              className={clsx(
                'rounded-full border px-2 py-0.5 text-[10px] font-medium',
                system.telemetryStatus.available
                  ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              )}
            >
              {system.telemetryStatus.available ? 'Glances 5s Live' : 'Telemetry Unavailable'}
            </span>
          </div>
          <div className="mono-num text-[11px] text-zinc-400">
            {system.cpu.model} ({system.cpu.cores}c) · Up {system.uptime || 'N/A'} ·{' '}
            {system.historyMeta.sampleCount} pts ({range}) · DB{' '}
            {formatBytes(system.historyMeta.dbSizeBytes, 1)}
            {system.historyMeta.persistedSince
              ? ` · Since ${formatShortDateTime(system.historyMeta.persistedSince)}`
              : ''}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {loadingHistory && <span className="text-[11px] text-zinc-400">Loading...</span>}
          <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-zinc-950 p-0.5">
            {HISTORY_RANGES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onRangeChange(r)}
                aria-pressed={range === r}
                className={clsx(
                  'mono-num rounded-md px-2.5 py-1 text-xs font-medium transition',
                  range === r
                    ? 'bg-zinc-800 text-zinc-100 ring-1 ring-white/10'
                    : 'text-zinc-400 hover:text-zinc-200'
                )}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 2x3 Grafana Chart Grid */}
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {/* 5. Disk I/O */}
        <div className="panel rounded-xl p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-300">
              <HardDrive className="h-3.5 w-3.5 text-emerald-400" />
              Disk I/O Throughput
            </span>
            <span className="mono-num text-[11px] text-zinc-400">Aggregate Read / Write</span>
          </div>

          <TimeSeriesChart
            series={[
              { key: 'dr', label: 'Read', color: '#34d399', data: diskReadData, area: true },
              { key: 'dw', label: 'Write', color: '#f472b6', data: diskWriteData },
            ]}
            timestamps={timestamps}
            range={range}
            min={0}
            valueFormatter={(v) => formatDiskIoRate(v)}
          />

          <div className="mt-3 grid grid-cols-1 gap-2 border-t border-white/[0.06] pt-3 sm:grid-cols-3">
            {system.diskIo.map((dio) => (
              <div key={dio.device} className="rounded-lg border border-white/[0.06] bg-zinc-950/60 p-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-zinc-200">{dio.device}</span>
                  <span className="truncate text-[10px] text-zinc-500">{dio.label.split(' ')[0]}</span>
                </div>
                <div className="mono-num mt-1 text-[10px] text-emerald-300">
                  R {formatDiskIoRate(dio.readBps)} ({isFiniteNum(dio.readIops) ? `${dio.readIops}/s` : 'N/A'})
                </div>
                <div className="mono-num text-[10px] text-pink-300">
                  W {formatDiskIoRate(dio.writeBps)} ({isFiniteNum(dio.writeIops) ? `${dio.writeIops}/s` : 'N/A'})
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 1. CPU & Per-Core Breakdown */}
        <div className="panel rounded-xl p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-300">
              <Cpu className="h-3.5 w-3.5 text-sky-400" />
              CPU Utilization ({formatPct(system.cpu.percent)})
            </span>
            <span className="mono-num text-[11px] text-zinc-400">
              Load {isFiniteNum(system.cpu.load1) ? system.cpu.load1.toFixed(2) : '--'} /{' '}
              {isFiniteNum(system.cpu.load5) ? system.cpu.load5.toFixed(2) : '--'} /{' '}
              {isFiniteNum(system.cpu.load15) ? system.cpu.load15.toFixed(2) : '--'}
            </span>
          </div>

          <TimeSeriesChart
            series={[{ key: 'cpu', label: 'Total CPU', color: '#38bdf8', data: cpuData, area: true }]}
            timestamps={timestamps}
            range={range}
            min={0}
            max={100}
            unit="%"
            threshold={80}
            thresholdLabel="80%"
          />

          {/* Per-core breakdown */}
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/[0.06] pt-3 sm:grid-cols-4">
            {system.cpu.perCore.length === 0 ? (
              <div className="col-span-full text-[11px] text-zinc-500">Per-core metrics unavailable</div>
            ) : (
              system.cpu.perCore.map((c) => (
                <div key={c.core} className="rounded-lg border border-white/[0.06] bg-zinc-950/60 p-2">
                  <div className="mono-num flex items-center justify-between text-[11px]">
                    <span className="font-medium text-zinc-300">Core {c.core}</span>
                    <span className="text-sky-300">{formatPct(c.percent, 0)}</span>
                  </div>
                  <div className="my-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-sky-400 transition-all"
                      style={{ width: `${isFiniteNum(c.percent) ? Math.min(100, c.percent) : 0}%` }}
                    />
                  </div>
                  <div className="mono-num flex justify-between text-[10px] text-zinc-500">
                    <span>{formatTemp(c.tempC)}</span>
                    <span>io {formatPct(c.iowait, 1)}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* 2. Thermals */}
        <div className="panel rounded-xl p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-300">
              <Thermometer className="h-3.5 w-3.5 text-amber-400" />
              CPU & Drive Thermals ({formatTemp(system.cpu.tempC)})
            </span>
            <span className="mono-num text-[11px] text-zinc-400">CPU Warn 75°C · Crit 85°C</span>
          </div>

          <TimeSeriesChart
            series={[
              { key: 'cpuTemp', label: 'CPU Pkg', color: '#f59e0b', data: cpuTempData, area: true },
              { key: 'hdd2tb', label: 'Media Drive', color: '#38bdf8', data: hdd2tbTempData },
              { key: 'ssd', label: 'SSD', color: '#34d399', data: ssdTempData },
              { key: 'hdd500', label: 'Backup Drive', color: '#a78bfa', data: hdd500TempData, dashed: true },
            ]}
            timestamps={timestamps}
            range={range}
            min={15}
            max={85}
            unit="°C"
            threshold={75}
            thresholdLabel="75°C"
          />
        </div>

        {/* 3. Memory & Swap */}
        <div className="panel rounded-xl p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-300">
              <MemoryStick className="h-3.5 w-3.5 text-indigo-400" />
              <span>
                Memory{' '}
                <span className="normal-case">
                  ({formatBytes(system.memory.usedBytes)} / {formatBytes(system.memory.totalBytes)})
                </span>
              </span>
            </span>
            <span className="mono-num text-[11px] text-indigo-300">
              {formatPct(system.memory.percent)} · Swap {formatBytes(system.memory.swapUsedBytes, 1)} /{' '}
              {formatBytes(system.memory.swapTotalBytes, 1)}
            </span>
          </div>

          <TimeSeriesChart
            series={[{ key: 'mem', label: 'RAM Used', color: '#818cf8', data: memData, area: true }]}
            timestamps={timestamps}
            range={range}
            min={0}
            max={100}
            unit="%"
            threshold={85}
          />

          <div className="mt-3 space-y-1.5 border-t border-white/[0.06] pt-3">
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-zinc-800">
              <div className="bg-indigo-400" style={{ width: `${usedPct}%` }} title="Active Used" />
              <div className="bg-sky-500/45" style={{ width: `${cachedPct}%` }} title="Buffers & Page Cache" />
            </div>
            <div className="mono-num flex flex-wrap justify-between gap-2 text-[10px] text-zinc-400">
              <span>Active: {formatBytes(system.memory.usedBytes)}</span>
              <span>Cache/Buf: {formatBytes(system.memory.cachedBytes)}</span>
              <span>Available: {formatBytes(system.memory.availableBytes)}</span>
            </div>
          </div>
        </div>

        {/* 4. Network Throughput */}
        <div className="panel rounded-xl p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-300">
              <Network className="h-3.5 w-3.5 text-cyan-400" />
              <span>
                Network Throughput <span className="normal-case">({system.network.iface})</span>
              </span>
            </span>
            <span className="mono-num text-[11px] text-zinc-300">
              ↓ {formatBitrate(system.network.rxBps)} · ↑ {formatBitrate(system.network.txBps)}
            </span>
          </div>

          <TimeSeriesChart
            series={[
              { key: 'rx', label: 'Rx (Down)', color: '#38bdf8', data: rxData, area: true },
              { key: 'tx', label: 'Tx (Up)', color: '#818cf8', data: txData },
            ]}
            timestamps={timestamps}
            range={range}
            min={0}
            valueFormatter={(v) => formatBitrate(v)}
          />

          <div className="mono-num mt-3 flex justify-between border-t border-white/[0.06] pt-2.5 text-[11px] text-zinc-400">
            <span>Total Rx: {formatBytes(system.network.rxTotalBytes, 2)}</span>
            <span>Total Tx: {formatBytes(system.network.txTotalBytes, 2)}</span>
          </div>
        </div>

        {/* 6. Intel iGPU & VAAPI */}
        <div className="panel rounded-xl p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-300">
              <Zap className="h-3.5 w-3.5 text-amber-400" />
              Intel iGPU & VAAPI Transcode
            </span>
            <span
              className={clsx(
                'rounded border px-1.5 py-0.5 text-[10px] font-medium',
                system.gpu.vaapiReady
                  ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                  : 'border-white/10 bg-zinc-800 text-zinc-400'
              )}
            >
              {system.gpu.vaapiReady ? 'VAAPI Ready' : 'Unavailable'}
            </span>
          </div>

          <TimeSeriesChart
            series={[{ key: 'gpu', label: 'iGPU Load', color: '#fbbf24', data: gpuData, area: true }]}
            timestamps={timestamps}
            range={range}
            min={0}
            max={100}
            unit="%"
          />

          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-white/[0.06] pt-3 text-[11px] sm:grid-cols-4">
            <div className="rounded-lg border border-white/[0.06] bg-zinc-950/60 p-2">
              <div className="text-[10px] text-zinc-500">GPU Usage</div>
              <div className="mono-num font-semibold text-zinc-100">{formatPct(system.gpu.procPct, 0)}</div>
            </div>
            <div className="rounded-lg border border-white/[0.06] bg-zinc-950/60 p-2">
              <div className="text-[10px] text-zinc-500">Active VAAPI</div>
              <div className="mono-num font-semibold text-sky-300">{system.gpu.activeHwTranscodes} stream(s)</div>
            </div>
            <div className="rounded-lg border border-white/[0.06] bg-zinc-950/60 p-2">
              <div className="text-[10px] text-zinc-500">Decode Codecs</div>
              <div className="mono-num font-semibold text-zinc-200">
                {system.gpu.hwDecodeCodecs.join(', ').toUpperCase() || 'N/A'}
              </div>
            </div>
            <div className="rounded-lg border border-white/[0.06] bg-zinc-950/60 p-2">
              <div className="text-[10px] text-zinc-500">GPU Temp / VRAM</div>
              <div className="mono-num text-zinc-400">
                {formatTemp(system.gpu.tempC)} · {formatPct(system.gpu.memPct)}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="panel overflow-hidden rounded-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
            Docker Containers ({services.containers.length})
          </span>
          <div className="flex items-center gap-1 text-[11px]">
            <span className="mr-1 text-zinc-500">Sort:</span>
            {(
              [
                ['mem', 'RAM'],
                ['cpu', 'CPU'],
                ['restarts', 'Restarts'],
                ['name', 'Name'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSortKey(k)}
                className={clsx(
                  'rounded px-2 py-0.5 transition',
                  sortKey === k ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/[0.06] bg-zinc-950/60 text-[10px] uppercase tracking-wider text-zinc-400">
              <tr>
                <th className="px-3.5 py-2">Container</th>
                <th className="px-3 py-2">Health</th>
                <th className="px-3 py-2 text-right">CPU</th>
                <th className="px-3 py-2 text-right">Working RAM</th>
                <th className="px-3 py-2 text-right">Net I/O</th>
                <th className="px-3 py-2 text-right">Restarts</th>
                <th className="px-3.5 py-2 text-right">Uptime</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {sortedContainers.map((c) => (
                <tr key={c.name} className="hover:bg-white/[0.02]">
                  <td className="px-3.5 py-2">
                    <div className="flex items-center gap-2">
                      <AppLogo service={c.name} size="sm" />
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-100">{c.name}</div>
                        <div className="mono-num max-w-[190px] truncate text-[10px] text-zinc-500">
                          {c.image.split('@sha256:')[0]}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge status={c.health} compact />
                  </td>
                  <td className="mono-num whitespace-nowrap px-3 py-2 text-right text-zinc-200">
                    {isFiniteNum(c.cpuPct) ? `${c.cpuPct.toFixed(2)}%` : 'N/A'}
                  </td>
                  <td className="mono-num whitespace-nowrap px-3 py-2 text-right text-zinc-200">
                    {formatBytes(c.memUsedBytes, 1)}
                    {c.memPct != null && c.memLimitBytes && c.memLimitBytes < 8_000_000_000 ? (
                      <span className="ml-1 text-[10px] text-zinc-400">({c.memPct}%)</span>
                    ) : null}
                  </td>
                  <td className="mono-num whitespace-nowrap px-3 py-2 text-right text-[11px] text-zinc-400">
                    {c.netRxBytes != null
                      ? `${formatBytes(c.netRxBytes, 0)} / ${formatBytes(c.netTxBytes, 0)}`
                      : 'host/netns'}
                  </td>
                  <td className="mono-num px-3 py-2 text-right">
                    <span
                      className={clsx(
                        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px]',
                        c.restartCount > 0
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'text-zinc-400'
                      )}
                    >
                      {c.restartCount > 0 && <RotateCcw className="h-2.5 w-2.5" />}
                      {c.restartCount}
                    </span>
                  </td>
                  <td className="mono-num whitespace-nowrap px-3.5 py-2 text-right text-[11px] text-zinc-400">
                    {c.status.replace(/\s*\((?:healthy|unhealthy|health:\s*starting)\)\s*$/i, '')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
