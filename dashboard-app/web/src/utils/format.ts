export function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function formatBytes(bytes: number | null | undefined, decimals = 1): string {
  if (!isFiniteNum(bytes) || bytes < 0) return 'N/A';
  if (bytes === 0) return '0 B';
  const k = 1024;
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  const val = bytes / Math.pow(k, i);
  return `${val.toFixed(i === 0 ? 0 : decimals)} ${units[i]}`;
}

export function formatBytesDec(bytes: number | null | undefined, decimals = 1): string {
  if (!isFiniteNum(bytes) || bytes < 0) return 'N/A';
  if (bytes === 0) return '0 B';
  const k = 1000;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  const val = bytes / Math.pow(k, i);
  return `${val.toFixed(i === 0 ? 0 : decimals)} ${units[i]}`;
}

export function formatBitrate(bps: number | null | undefined): string {
  if (!isFiniteNum(bps) || bps < 0) return 'N/A';
  if (bps === 0) return '0 b/s';
  if (bps < 1000) return `${Math.round(bps)} b/s`;
  if (bps < 1_000_000) return `${(bps / 1000).toFixed(1)} Kb/s`;
  if (bps < 1_000_000_000) return `${(bps / 1_000_000).toFixed(2)} Mb/s`;
  return `${(bps / 1_000_000_000).toFixed(2)} Gb/s`;
}

export function formatByteRate(bps: number | null | undefined): string {
  if (!isFiniteNum(bps) || bps < 0) return 'N/A';
  const bytesPerSec = Math.max(0, bps / 8);
  return formatDiskIoRate(bytesPerSec);
}

export function formatDownloadState(item: { state: string; sizeBytes: number; remainingBytes: number; progressPct: number }): string {
  if (item.progressPct === 100 && item.sizeBytes > 0 && item.remainingBytes === 0) return 'Completed';
  const labels: Record<string, string> = {
    metaDL: 'Waiting for metadata',
    forcedMetaDL: 'Waiting for metadata',
    stalledDL: 'Stalled',
    stoppedDL: 'Stopped',
    pausedDL: 'Paused',
    queuedDL: 'Queued',
    downloading: 'Downloading',
    checkingDL: 'Checking files',
    missingFiles: 'Missing files',
    error: 'Error',
  };
  return labels[item.state] || item.state;
}

export function formatDiskIoRate(bytesPerSec: number | null | undefined): string {
  if (!isFiniteNum(bytesPerSec) || bytesPerSec < 0) return 'N/A';
  if (bytesPerSec === 0) return '0 B/s';
  if (bytesPerSec < 1024) return `${Math.round(bytesPerSec)} B/s`;
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KiB/s`;
  if (bytesPerSec < 1024 * 1024 * 1024) return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MiB/s`;
  return `${(bytesPerSec / (1024 * 1024 * 1024)).toFixed(2)} GiB/s`;
}

export function formatPct(val: number | null | undefined, digits = 1): string {
  if (!isFiniteNum(val)) return 'N/A';
  return `${val.toFixed(digits)}%`;
}

export function formatTemp(tempC: number | null | undefined): string {
  if (!isFiniteNum(tempC)) return 'N/A';
  return `${tempC}°C`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!isFiniteNum(seconds) || seconds < 0) return '--';
  const s = Math.floor(seconds);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, '0')}s`;
  return `${sec}s`;
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '--';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '--';
  const diffSec = Math.floor((Date.now() - t) / 1000);
  if (diffSec < 0) {
    const fwdDays = Math.ceil(Math.abs(diffSec) / 86400);
    return fwdDays <= 1 ? 'soon' : `in ${fwdDays}d`;
  }
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export function formatClockTime(ts: number | string | null | undefined, withSeconds = false): string {
  if (ts == null) return '--';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '--';
  return d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' } : {}),
    hour12: false,
  });
}

export function formatShortDateTime(ts: number | string | null | undefined): string {
  if (ts == null) return '--';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '--';
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatShortDate(ts: number | string | null | undefined): string {
  if (ts == null) return '--';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '--';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function tempTone(tempC: number | null | undefined, warmAt = 60, hotAt = 75): string {
  if (!isFiniteNum(tempC)) return 'text-zinc-400 bg-zinc-800/80 border-white/10';
  if (tempC >= hotAt) return 'text-rose-300 bg-rose-500/15 border-rose-500/30';
  if (tempC >= warmAt) return 'text-amber-300 bg-amber-500/15 border-amber-500/30';
  return 'text-emerald-300 bg-emerald-500/10 border-emerald-500/20';
}
