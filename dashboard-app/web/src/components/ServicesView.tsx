import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  ExternalLink,
  Globe,
  Lock,
  Shield,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import clsx from 'clsx';
import type { ServicesData } from '../types';
import {
  formatDuration,
  formatRelativeTime,
  formatShortDateTime,
  isFiniteNum,
} from '../utils/format';
import { AppLogo } from './AppLogo';
import { StatusBadge } from './StatusBadge';

export function ServicesView({ services, securityOnly = false }: { services: ServicesData; securityOnly?: boolean }) {
  const { uptimeKuma, vpn, adguard, shortcuts, security } = services;

  const avgPingAll = (() => {
    const pings = uptimeKuma.monitors
      .map((m) => m.latestPingMs)
      .filter((p): p is number => isFiniteNum(p));
    if (!pings.length) return null;
    return Math.round((pings.reduce((a, b) => a + b, 0) / pings.length) * 10) / 10;
  })();

  const securityChecks = [
    {
      label: 'Administrator Authentication',
      ok: security.actionAuthConfigured,
      detail: security.actionAuthConfigured
        ? 'Administrative actions require the private SSH dashboard or a configured HTTPS token.'
        : 'Administrative actions are disabled until an administrator access method is configured.',
    },
    {
      label: 'Webhook Token Authentication',
      ok: security.webhookAuthEnabled,
      detail: security.webhookAuthEnabled
        ? 'Timing-safe X-Webhook-Token enforced on Arr and DIUN webhooks.'
        : 'Secret file not configured',
    },
    {
      label: 'Action CSRF & Origin Validation',
      ok: security.actionOriginProtected && security.actionRateLimitEnabled,
      detail: 'Custom action header, same-origin validation and per-action cooldown.',
    },
    {
      label: 'qBittorrent Network Namespace',
      ok: security.vpnNamespaceShared,
      detail: security.vpnNamespaceShared
        ? 'qBittorrent shares the Gluetun network namespace.'
        : security.vpnNamespaceShared === false
          ? 'qBittorrent and Gluetun use different network namespaces.'
          : 'Container network inspection is unavailable.',
    },
    {
      label: 'qBittorrent Zero-Seeding Policy',
      ok: security.qbitSeedingDisabled,
      detail: 'Ratio and seeding time limits must be zero and the default limit action must stop the transfer.',
    },
    {
      label: 'Read-Only Dashboard Secret Mounts',
      ok: security.secretsReadOnly,
      detail: 'Docker mount configuration for the dashboard credential files.',
    },
    {
      label: 'Dashboard Capabilities',
      ok: security.nonRootCapabilitiesDropped,
      detail: 'Docker capability configuration for the dashboard container.',
    },
  ];

  const categories: Array<{ id: 'media' | 'automation' | 'network' | 'system'; label: string }> = [
    { id: 'media', label: 'Media & Discovery' },
    { id: 'automation', label: 'Automation & Downloads' },
    { id: 'network', label: 'Network & Reliability' },
    { id: 'system', label: 'Host & Infrastructure' },
  ];

  if (securityOnly) {
    const passedCount = securityChecks.filter((c) => c.ok === true).length;
    return (
      <div className="space-y-5">
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="panel rounded-2xl p-4">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              <span>Security Posture</span>
            </div>
            <div className="mono-num mt-2 text-2xl font-semibold text-emerald-300">
              {passedCount} / {securityChecks.length} Passed
            </div>
            <div className="mt-0.5 text-xs text-zinc-400">Automated container & auth checks</div>
          </div>

          <div className="panel rounded-2xl p-4">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              {vpn.connected ? (
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
              )}
              <span>VPN connection</span>
            </div>
            <div
              className={clsx(
                'mt-2 text-2xl font-semibold',
                vpn.connected ? 'text-emerald-300' : 'text-rose-300'
              )}
            >
              {vpn.available ? (vpn.connected ? 'Connected' : 'Disconnected') : 'Unknown'}
            </div>
            <div className="mt-0.5 truncate text-xs text-zinc-400">
              Kill-switch behavior is not checked live
            </div>
          </div>

          <div className="panel rounded-2xl p-4">
            <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              <Lock className="h-3.5 w-3.5 text-sky-400" />
              <span>Public Exposure</span>
            </div>
            <div className="mt-2 text-2xl font-semibold text-zinc-50">Unverified</div>
            <div className="mt-0.5 text-xs text-zinc-400">Internet reachability has no live check</div>
          </div>
        </section>

        <section className="panel overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-sky-400" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                Security & VPN Posture Checklist
              </h2>
            </div>
            {vpn.connected ? (
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
            ) : (
              <ShieldAlert className="h-4 w-4 text-rose-400" />
            )}
          </div>

          <div className="divide-y divide-white/[0.06] px-5">
            {securityChecks.map((chk) => (
              <div key={chk.label} className="flex items-start justify-between gap-3 py-3.5 text-xs">
                <div className="min-w-0">
                  <div className="font-medium text-zinc-100">{chk.label}</div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">{chk.detail}</div>
                </div>
                <span
                  className={clsx(
                    'shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-medium',
                    chk.ok === true
                      ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                      : chk.ok === false
                        ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                        : 'border-white/10 bg-white/5 text-zinc-300'
                  )}
                >
                  {chk.ok === true ? 'Pass' : chk.ok === false ? 'Check' : 'Unavailable'}
                </span>
              </div>
            ))}
          </div>

          <div className="border-t border-white/[0.06] bg-white/[0.02] px-5 py-3 text-xs text-zinc-400">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5">
                <Globe className="h-3.5 w-3.5 text-cyan-400" />
                VPN Exit Org
              </span>
              <span className="mono-num text-zinc-200">{vpn.org || 'N/A'}</span>
            </div>
            <div className="mt-1.5 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5">
                <Shield className="h-3.5 w-3.5 text-emerald-400" />
                AdGuard DNS
              </span>
              <span className="mono-num text-zinc-200">
                {adguard.available ? `${adguard.queries?.toLocaleString()} queries (${adguard.blockedPct ?? 0}% blocked)` : 'Unavailable'}
              </span>
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Reliability Summary Row */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="panel rounded-xl p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Uptime Kuma Monitors
          </div>
          <div className="mono-num mt-1 text-xl font-semibold text-zinc-100">
            {uptimeKuma.available
              ? `${uptimeKuma.up ?? 0} / ${uptimeKuma.total ?? 0} UP`
              : 'Unavailable'}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-400">
            {uptimeKuma.down ? `${uptimeKuma.down} down` : '0 active outages'}
          </div>
        </div>

        <div className="panel rounded-xl p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            24h Average Uptime
          </div>
          <div className="mono-num mt-1 text-xl font-semibold text-emerald-300">
            {isFiniteNum(uptimeKuma.avgUptimePct) ? `${uptimeKuma.avgUptimePct.toFixed(2)}%` : 'N/A'}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-400">Across monitored endpoints</div>
        </div>

        <div className="panel rounded-xl p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Mean Probe Latency
          </div>
          <div className="mono-num mt-1 text-xl font-semibold text-sky-300">
            {avgPingAll !== null ? `${avgPingAll} ms` : 'N/A'}
          </div>
          <div className="mt-0.5 text-[11px] text-zinc-400">
            {uptimeKuma.incidents.length} incident(s) in 7d
          </div>
        </div>

        <div className="panel rounded-xl p-3.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Gluetun WireGuard VPN
          </div>
          <div
            className={clsx(
              'mt-1 truncate text-base font-semibold',
              vpn.connected ? 'text-emerald-300' : 'text-rose-300'
            )}
          >
            {vpn.connected ? `${vpn.city || vpn.country}` : 'Disconnected'}
          </div>
          <div className="mono-num mt-0.5 truncate text-[11px] text-zinc-400">
            {vpn.ip ? `${vpn.ip} · ${vpn.country}` : 'No exit IP'}
          </div>
        </div>

        <div className="panel col-span-2 rounded-xl p-3.5 lg:col-span-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            AdGuard DNS Filtering
          </div>
          <div className="mono-num mt-1 text-xl font-semibold text-indigo-300">
            {adguard.available && isFiniteNum(adguard.blockedPct) ? `${adguard.blockedPct}%` : 'N/A'}
          </div>
          <div className="mono-num mt-0.5 text-[11px] text-zinc-400">
            {adguard.available
              ? `${adguard.blocked?.toLocaleString() ?? 0} / ${adguard.queries?.toLocaleString() ?? 0} · ${adguard.avgLatencyMs ?? '--'}ms`
              : 'AdGuard unreachable'}
          </div>
        </div>
      </section>

      {/* Incident History + Security Posture */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <section className="panel overflow-hidden rounded-xl lg:col-span-12">
          <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
            <div className="flex items-center gap-2">
              <AlertOctagon className="h-4 w-4 text-amber-400" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                7-Day Incident History ({uptimeKuma.incidents.length})
              </h2>
            </div>
            <span className="text-[11px] text-zinc-500">Grouped Kuma outage windows</span>
          </div>

          {uptimeKuma.incidents.length === 0 ? (
            <div className="flex items-center justify-center gap-2 p-6 text-xs text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              Zero outages recorded in the last 7 days.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {uptimeKuma.incidents.slice(0, 12).map((inc) => (
                <div key={inc.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2.5 text-xs">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <AppLogo service={inc.monitorName} size="sm" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-zinc-100">{inc.monitorName}</span>
                        <span
                          className={clsx(
                            'rounded border px-1.5 py-0 text-[10px] font-medium',
                            inc.ongoing
                              ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                              : 'border-white/10 bg-zinc-800 text-zinc-300'
                          )}
                        >
                          {inc.ongoing ? 'Ongoing' : 'Resolved'}
                        </span>
                      </div>
                      <div className="mono-num mt-0.5 truncate text-[11px] text-rose-300/90">
                        {inc.errorMsg}
                      </div>
                      <div className="mono-num text-[10px] text-zinc-500">
                        {formatShortDateTime(inc.startedAt)} →{' '}
                        {inc.resolvedAt ? formatShortDateTime(inc.resolvedAt) : 'now'} (
                        {formatRelativeTime(inc.startedAt)})
                      </div>
                    </div>
                  </div>
                  <div className="mono-num shrink-0 text-right text-[11px] text-zinc-300">
                    <div>{formatDuration(inc.durationSec)}</div>
                    <div className="text-[10px] text-zinc-500">{inc.downCount} probes</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>


      </div>

      {/* Uptime Kuma Monitor Matrix (50-beat Heartbars + Latency) */}
      <section className="panel overflow-hidden rounded-xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-4 py-3">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-teal-400" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Uptime Kuma Monitor Matrix
            </h2>
          </div>
          <a
            href={shortcuts.find((s) => s.id === 'uptime-kuma')?.href || '#'}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 transition hover:text-zinc-100"
          >
            Open Status Page <ExternalLink className="h-3 w-3" />
          </a>
        </div>

        {uptimeKuma.monitors.length === 0 ? (
          <div className="p-6 text-center text-xs text-zinc-500">
            Uptime Kuma monitor telemetry unavailable.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {uptimeKuma.monitors.map((m) => (
              <div
                key={m.id}
                className="flex flex-col gap-2.5 px-4 py-2.5 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="flex min-w-0 items-center gap-2.5 lg:w-72">
                  <AppLogo service={m.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-xs font-medium text-zinc-100">{m.name}</span>
                      <StatusBadge status={m.status} compact />
                    </div>
                    <div className="mono-num truncate text-[10px] text-zinc-500">
                      {m.target || m.type}
                    </div>
                  </div>
                </div>

                {/* 50-beat heartbeat timeline */}
                <div className="flex flex-1 items-center gap-[2px] overflow-hidden py-1">
                  {m.heartbeats.length === 0 ? (
                    <span className="text-[10px] text-zinc-500">No heartbeats</span>
                  ) : (
                    m.heartbeats.map((hb, idx) => (
                      <div
                        key={`${m.id}-${idx}`}
                        className={clsx(
                          'h-5 flex-1 min-w-[3px] max-w-[8px] rounded-[2px] transition-opacity hover:opacity-80',
                          hb.status === 1
                            ? 'bg-emerald-400/80'
                            : hb.status === 2
                              ? 'bg-amber-400'
                              : hb.status === 0
                                ? 'bg-rose-500'
                                : 'bg-zinc-600'
                        )}
                        title={`${formatShortDateTime(hb.time)} · ${
                          hb.status === 1 ? 'UP' : hb.status === 2 ? 'RETRY' : 'DOWN'
                        }${hb.ping != null ? ` (${hb.ping} ms)` : ''}${hb.msg ? ` — ${hb.msg}` : ''}`}
                      />
                    ))
                  )}
                </div>

                <div className="mono-num flex shrink-0 items-center justify-between gap-4 text-[11px] lg:w-44 lg:justify-end">
                  <span className="text-zinc-300">
                    {m.latestPingMs != null ? `${m.latestPingMs} ms` : m.type === 'docker' ? 'docker' : '--'}
                  </span>
                  <span
                    className={clsx(
                      'w-16 text-right font-medium',
                      m.uptime24hPct == null
                        ? 'text-zinc-500'
                        : m.uptime24hPct >= 99.9
                          ? 'text-emerald-300'
                          : m.uptime24hPct >= 98
                            ? 'text-amber-300'
                            : 'text-rose-300'
                    )}
                  >
                    {m.uptime24hPct != null ? `${m.uptime24hPct.toFixed(2)}%` : 'N/A'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Categorized Service Directory */}
      <section className="space-y-3">
        {categories.map((cat) => {
          const items = shortcuts.filter((s) => s.category === cat.id);
          if (!items.length) return null;
          return (
            <div key={cat.id} className="panel rounded-xl p-3.5">
              <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                {cat.label}
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {items.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2.5 rounded-lg border border-white/[0.07] bg-zinc-950/60 p-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <AppLogo service={s.id} size="md" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-zinc-100">{s.name}</span>
                          <StatusBadge status={s.status} dotOnly />
                        </div>
                        <div className="mono-num truncate text-[10px] text-zinc-400">
                          {s.kpiLabel}: {s.kpiValue}
                        </div>
                        <div className="mono-num text-[10px] text-zinc-500">
                          {s.uptime24hPct != null ? `${s.uptime24hPct.toFixed(1)}% 24h` : s.description}
                          {s.restarts ? ` · ${s.restarts} restarts` : ''}
                        </div>
                      </div>
                    </div>
                    {s.href && (
                      <a
                        href={s.href}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-md border border-white/10 bg-zinc-900 p-1.5 text-zinc-400 transition hover:border-white/20 hover:text-white"
                        title={`Open ${s.name}`}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
