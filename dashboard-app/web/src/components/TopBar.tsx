import { useEffect, useState } from 'react';
import {
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import clsx from 'clsx';
import type { DashboardTab } from '../types';
import { AppLogo } from './AppLogo';

interface TopBarProps {
  onTabChange: (tab: DashboardTab) => void;
  alertCount: number;
  hasCriticalAlert: boolean;
  telemetryAvailable: boolean;
  telemetryStaleSec: number | null;
  vpnConnected: boolean;
  vpnLocation: string;
  syncing: boolean;
  onSyncLibrary: () => void;
  onOpenPalette: () => void;
}

export function TopBar({
  onTabChange,
  alertCount,
  hasCriticalAlert,
  telemetryAvailable,
  telemetryStaleSec,
  vpnConnected,
  vpnLocation,
  syncing,
  onSyncLibrary,
  onOpenPalette,
}: TopBarProps) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(id);
  }, []);

  const clockStr = now.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  return (
    <header className="sticky top-0 z-40 h-14 border-b border-white/[0.07] bg-[#0a0c10]/85 backdrop-blur-xl">
      <div className="flex h-full items-center justify-between gap-4 px-4 sm:px-6">
        {/* Left: Brand & Operational Pill */}
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => onTabChange('overview')}
            className="flex items-center gap-2.5 text-left transition hover:opacity-90"
          >
            <AppLogo service="host" size="md" />
            <div className="leading-tight">
              <span className="text-sm font-semibold tracking-tight text-zinc-50">Homelab</span>
              <span className="ml-1.5 hidden text-xs font-normal text-zinc-500 sm:inline">
                Dashboard
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onTabChange(alertCount > 0 ? 'activity' : 'services')}
            className={clsx(
              'hidden items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition md:inline-flex',
              hasCriticalAlert
                ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                : alertCount > 0
                  ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                  : 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300'
            )}
          >
            <span
              className={clsx(
                'h-1.5 w-1.5 rounded-full',
                hasCriticalAlert
                  ? 'bg-rose-400 animate-pulse'
                  : alertCount > 0
                    ? 'bg-amber-400'
                    : 'bg-emerald-400'
              )}
            />
            {alertCount === 0
              ? 'All Systems Operational'
              : `${alertCount} ${alertCount === 1 ? 'Alert' : 'Alerts'}`}
          </button>
        </div>

        {/* Center: Modern Command Search Trigger */}
        <button
          type="button"
          onClick={onOpenPalette}
          className="hidden w-full max-w-sm items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs text-zinc-400 transition hover:border-white/[0.16] hover:bg-white/[0.05] hover:text-zinc-200 lg:flex"
          title="Open command search (Ctrl+K)"
          aria-label="Global search"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Search className="h-3.5 w-3.5 text-zinc-500" />
            <span>Search apps, movies, actions...</span>
          </span>
          <kbd className="mono-num rounded-md border border-white/10 bg-zinc-900/90 px-1.5 py-0.5 text-[10px] text-zinc-400">
            Ctrl K
          </kbd>
        </button>

        {/* Right: VPN, Sync, Mobile Search, Live Clock */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenPalette}
            className="inline-flex items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] p-1.5 text-zinc-400 transition hover:border-white/20 hover:text-zinc-100 lg:hidden"
            title="Search (Ctrl+K)"
            aria-label="Global search"
          >
            <Search className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => onTabChange('network')}
            className={clsx(
              'hidden items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition sm:inline-flex',
              vpnConnected
                ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/15'
            )}
            title={vpnConnected ? `NordVPN killswitch active (${vpnLocation})` : 'NordVPN tunnel down'}
          >
            {vpnConnected ? (
              <ShieldCheck className="h-3.5 w-3.5" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5" />
            )}
            <span>{vpnConnected ? vpnLocation : 'VPN Down'}</span>
          </button>

          <button
            type="button"
            onClick={onSyncLibrary}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-white/20 hover:bg-white/[0.06] disabled:opacity-60"
            title="Sync Jellyfin library & Seerr"
          >
            <RefreshCw className={clsx('h-3.5 w-3.5 text-sky-400', syncing && 'animate-spin')} />
            <span className="hidden sm:inline">{syncing ? 'Syncing' : 'Sync'}</span>
          </button>

          <div
            className="mono-num hidden items-center gap-2 border-l border-white/[0.08] pl-3 text-xs text-zinc-400 xl:flex"
            title={
              telemetryAvailable
                ? `Live telemetry (${telemetryStaleSec ?? 0}s ago)`
                : 'Telemetry stale or offline'
            }
          >
            <span
              className={clsx(
                'h-2 w-2 rounded-full',
                telemetryAvailable ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.6)]' : 'bg-amber-400 animate-pulse'
              )}
            />
            <span>{clockStr}</span>
          </div>
        </div>
      </div>
    </header>
  );
}
