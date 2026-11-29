import compression from 'compression';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildAlerts,
  buildMediaPipeline,
  buildUnifiedActivity,
  buildUpcomingAndMissing,
  getPersistedWebhookEvents,
  recordWebhookEvent,
} from './aggregator.mjs';
import { cache } from './cache.mjs';
import { HOST_INFO, PUBLIC_URLS, getRuntimeSecurityMeta, getSecrets } from './config.mjs';
import { initDatabase, normalizeTelemetryRange } from './db.mjs';
import { enqueueMediaSync, getReconcileStatus, runReconciliation, startReconciler } from './reconciler.mjs';
import { getArrData } from './clients/arr.mjs';
import { getCloudData } from './clients/cloud.mjs';
import { getDockerContainers, startDockerPolling } from './clients/docker.mjs';
import { getGlancesHistory, getGlancesSnapshot, startGlancesPolling } from './clients/glances.mjs';
import {
  fetchMediaImage,
  getLibraryIndex,
  getPlayback,
  getRecentMedia,
  triggerLibraryRefresh,
} from './clients/jellyfin.mjs';
import { getNetworkServicesData } from './clients/network.mjs';
import { getQbittorrentData } from './clients/qbittorrent.mjs';
import { getSeerrData, triggerRecentScan } from './clients/seerr.mjs';
import { getStorageData } from './clients/storage.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIST_DIR = path.resolve(__dirname, '../web/dist');
const PORT = Number(process.env.PORT || 3000);

initDatabase();
startGlancesPolling();
startDockerPolling();
startReconciler();

const app = express();
app.disable('x-powered-by');
const adminProxyIp = process.env.DASHBOARD_ADMIN_PROXY_IP;
const adminSocket = process.env.DASHBOARD_ADMIN_SOCKET;
const adminConnections = new WeakSet();
if (adminProxyIp) {
  app.set('trust proxy', (address, hop) => hop === 0 && address === adminProxyIp);
}
let adminToken = '';
if (process.env.DASHBOARD_ADMIN_TOKEN_FILE) {
  try {
    const token = fs.readFileSync(process.env.DASHBOARD_ADMIN_TOKEN_FILE, 'utf8').trim();
    if (/^[a-f0-9]{64}$/i.test(token)) adminToken = token;
    else console.error('Dashboard administrator token must contain 64 hexadecimal characters');
  } catch {
    console.error('Dashboard administrator token file could not be read');
  }
}
app.use(compression());
app.use(express.json({ limit: '1mb' }));

// Security headers on all responses
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data:; connect-src 'self'; frame-ancestors 'self';"
  );
  next();
});

const actionLastRun = new Map();

function safeTokenCompare(provided, expected) {
  if (!provided || !expected) return false;
  const h1 = crypto.createHash('sha256').update(String(provided)).digest();
  const h2 = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(h1, h2);
}

function isAllowedOrigin(originOrReferer, req) {
  if (!originOrReferer) return true;
  try {
    const u = new URL(originOrReferer);
    return u.host === req.get('host') && u.protocol === `${req.protocol}:`;
  } catch {
    return false;
  }
}

function guardAction(req, res, actionKey, cooldownMs) {
  res.setHeader('Cache-Control', 'no-store');
  if (!isAdminSocketRequest(req)) {
    if (!adminToken) {
      res.status(403).json({ ok: false, error: 'Use the private SSH dashboard to run administrative actions' });
      return false;
    }
    if (!req.secure && !['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(req.socket.remoteAddress)) {
      res.status(403).json({ ok: false, error: 'Administrator actions require HTTPS' });
      return false;
    }
    const authorization = req.get('Authorization') || '';
    if (!authorization.startsWith('Bearer ') || !safeTokenCompare(authorization.slice(7), adminToken)) {
      res.status(401).json({ ok: false, error: 'An administrator token is required' });
      return false;
    }
  }
  if (req.get('X-Dashboard-Action') !== '1') {
    res.status(403).json({ ok: false, error: 'Missing required X-Dashboard-Action header' });
    return false;
  }
  const origin = req.get('Origin') || req.get('Referer');
  if (!isAllowedOrigin(origin, req)) {
    res.status(403).json({ ok: false, error: 'Disallowed origin' });
    return false;
  }
  const now = Date.now();
  const prev = actionLastRun.get(actionKey) || 0;
  if (now - prev < cooldownMs) {
    const retryAfterSec = Math.max(1, Math.ceil((cooldownMs - (now - prev)) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      ok: false,
      error: `Cooldown active. Retry in ${retryAfterSec}s`,
      retryAfterSec,
    });
    return false;
  }
  actionLastRun.set(actionKey, now);
  return true;
}

function isAdminSocketRequest(req) {
  return adminConnections.has(req.socket);
}

const parseRange = normalizeTelemetryRange;

async function getSystemBundle(range = '1h', playback = null, jfIndex = null) {
  const glances = getGlancesSnapshot(range);
  const storage = await getStorageData(glances.temps);
  const gpu = {
    ...glances.gpu,
    activeHwTranscodes: playback?.activeHwTranscodes ?? 0,
    hwDecodeCodecs: jfIndex?.encoding?.hwDecodeCodecs ?? glances.gpu.hwDecodeCodecs,
    hwEncodeEnabled: jfIndex?.encoding?.hwEncodeEnabled ?? glances.gpu.hwEncodeEnabled,
  };
  return {
    telemetryStatus: glances.telemetryStatus,
    cpu: glances.cpu,
    memory: glances.memory,
    uptime: glances.uptime,
    network: glances.network,
    diskIo: glances.diskIo,
    gpu,
    drives: storage.drives,
    backups: storage.backups,
    history: glances.history,
    historyMeta: glances.historyMeta,
  };
}

function buildDownloadsBundle({ qbit, arr, network }) {
  const available = qbit !== null;
  const qItems = (qbit?.torrents || []).map((t) => ({
    id: t.id,
    title: t.title,
    category: t.category,
    progressPct: t.progressPct,
    sizeBytes: t.sizeBytes,
    remainingBytes: t.remainingBytes,
    dlSpeedBps: t.dlSpeedBps,
    ulSpeedBps: t.ulSpeedBps,
    etaSec: t.etaSec,
    seeds: t.seeds,
    peers: t.peers,
    state: t.state,
    warning: null,
    source: 'qbittorrent',
  }));

  const arrQueueWarnings = [];
  for (const [source, list] of [
    ['radarr', arr?.radarr?.queue || []],
    ['sonarr', arr?.sonarr?.queue || []],
  ]) {
    for (const q of list) {
      if (qItems.some((it) => it.title === q.title)) continue;
      if (q.status || q.errorMessage) {
        arrQueueWarnings.push({
          id: `${source}:${q.id}`,
          title: q.title || 'Queued Media',
          category: source === 'radarr' ? 'movie' : 'tv',
          progressPct:
            q.size > 0 ? Math.round(((q.size - (q.sizeleft || 0)) / q.size) * 1000) / 10 : 0,
          sizeBytes: q.size || 0,
          remainingBytes: q.sizeleft || 0,
          dlSpeedBps: 0,
          ulSpeedBps: 0,
          etaSec: null,
          seeds: 0,
          peers: 0,
          state: q.trackedDownloadState || q.status || 'queued',
          warning: q.errorMessage || q.statusMessages?.[0]?.messages?.[0] || null,
          source,
        });
      }
    }
  }

  const items = [...qItems, ...arrQueueWarnings];
  return {
    available,
    activeCount: qItems.filter((item) =>
      item.progressPct !== 100 || item.sizeBytes <= 0 || item.remainingBytes > 0
    ).length,
    dlSpeedBps: available ? qbit?.dlSpeedBps ?? 0 : null,
    ulSpeedBps: available ? qbit?.ulSpeedBps ?? 0 : null,
    vpnProtected: network?.vpn?.available ? Boolean(network.vpn.connected) : null,
    error: available ? null : 'qBittorrent API unavailable',
    items,
  };
}

function formatCompactBytes(bytes) {
  if (bytes == null || !Number.isFinite(bytes)) return '';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function buildServicesBundle({ network, playback, seerr, arr, qbit, glances, containers, cloud }) {
  const containerMap = new Map((containers || []).map((c) => [c.name, c]));
  const kumaMap = new Map(
    (network?.uptimeKuma?.monitors || []).map((m) => [m.name.toLowerCase(), m])
  );

  const findKuma = (...aliases) => {
    for (const a of aliases) {
      const m = kumaMap.get(a.toLowerCase());
      if (m) return m;
    }
    return null;
  };

  const resolveStatus = (containerName, apiOnline, kumaMon = null) => {
    const c = containerMap.get(containerName);
    if (c && (c.state !== 'running' || c.rawHealth === 'unhealthy')) return 'unavailable';
    if (apiOnline === false) return 'degraded';
    if (kumaMon && kumaMon.status === 'unavailable') return 'degraded';
    if (kumaMon && kumaMon.status === 'degraded') return 'degraded';
    if (c) return c.health;
    if (apiOnline === true) return 'healthy';
    return 'unknown';
  };

  const mkShortcut = ({
    id,
    name,
    category,
    description,
    href,
    containerName,
    apiOnline,
    kumaAliases,
    kpiLabel,
    kpiValue,
    icon,
    explicitStatus = null,
  }) => {
    const c = containerName ? containerMap.get(containerName) : null;
    const km = kumaAliases?.length ? findKuma(...kumaAliases) : null;
    return {
      id,
      name,
      category,
      description,
      href,
      status: explicitStatus || resolveStatus(containerName, apiOnline, km),
      kpiLabel,
      kpiValue,
      uptime24hPct: km?.uptime24hPct ?? null,
      latencyMs: km?.latestPingMs ?? null,
      restarts: c ? c.restartCount : null,
      icon,
    };
  };

  const shortcuts = [
    mkShortcut({
      id: 'jellyfin',
      name: 'Jellyfin',
      category: 'media',
      description: 'Media Streaming Server',
      href: PUBLIC_URLS.jellyfin,
      containerName: 'jellyfin',
      apiOnline: Boolean(playback?.available),
      kumaAliases: ['Jellyfin'],
      kpiLabel: 'Library',
      kpiValue: playback?.available
        ? `${playback.counts.movies ?? 0}M · ${playback.counts.episodes ?? 0}E`
        : 'Unavailable',
      icon: 'tv',
    }),
    mkShortcut({
      id: 'seerr',
      name: 'Seerr',
      category: 'media',
      description: 'Requests & Discovery',
      href: PUBLIC_URLS.seerr,
      containerName: 'seerr',
      apiOnline: Boolean(seerr?.online),
      kumaAliases: ['Seerr'],
      kpiLabel: 'Pending / Approved',
      kpiValue: seerr?.online
        ? `${seerr.counts.pending} / ${seerr.counts.approved}`
        : 'Unavailable',
      icon: 'sparkles',
    }),
    mkShortcut({
      id: 'radarr',
      name: 'Radarr',
      category: 'automation',
      description: 'Movies Automation',
      href: PUBLIC_URLS.radarr,
      containerName: 'radarr',
      apiOnline: Boolean(arr?.radarr?.online),
      kumaAliases: ['Radarr'],
      kpiLabel: 'Available',
      kpiValue: arr?.radarr?.online ? `${arr.radarr.have}/${arr.radarr.total}` : 'Unavailable',
      icon: 'film',
    }),
    mkShortcut({
      id: 'sonarr',
      name: 'Sonarr',
      category: 'automation',
      description: 'TV Shows Automation',
      href: PUBLIC_URLS.sonarr,
      containerName: 'sonarr',
      apiOnline: Boolean(arr?.sonarr?.online),
      kumaAliases: ['Sonarr'],
      kpiLabel: 'Series',
      kpiValue: arr?.sonarr?.online ? `${arr.sonarr.total} tracked` : 'Unavailable',
      icon: 'clapperboard',
    }),
    mkShortcut({
      id: 'prowlarr',
      name: 'Prowlarr',
      category: 'automation',
      description: 'Indexer Manager',
      href: PUBLIC_URLS.prowlarr,
      containerName: 'prowlarr',
      apiOnline: Boolean(arr?.prowlarr?.online),
      kumaAliases: ['Prowlarr'],
      kpiLabel: 'Grabs / Queries',
      kpiValue: arr?.prowlarr?.online
        ? `${arr.prowlarr.grabs} / ${arr.prowlarr.queries}`
        : 'Unavailable',
      icon: 'search',
    }),
    mkShortcut({
      id: 'qbittorrent',
      name: 'qBittorrent',
      category: 'automation',
      description: 'NordVPN Torrent Client',
      href: PUBLIC_URLS.qbittorrent,
      containerName: 'qbittorrent',
      apiOnline: Boolean(qbit?.online),
      kumaAliases: ['qBittorrent (NordVPN)'],
      kpiLabel: 'Active',
      kpiValue: qbit?.online ? `${qbit.torrents.length} torrents` : 'API Unavailable',
      icon: 'download',
    }),
    mkShortcut({
      id: 'adguard',
      name: 'AdGuard Home',
      category: 'network',
      description: 'DNS Ad & Tracker Block',
      href: PUBLIC_URLS.adguard,
      containerName: 'adguard',
      apiOnline: Boolean(network?.adguardOnline),
      kumaAliases: ['AdGuard Home'],
      kpiLabel: 'Blocked',
      kpiValue: network?.adguardOnline
        ? `${network.adguard.blockedPct}% (${network.adguard.blocked})`
        : 'Unavailable',
      icon: 'shield',
    }),
    mkShortcut({
      id: 'uptime-kuma',
      name: 'Uptime Kuma',
      category: 'network',
      description: 'Endpoint Monitoring',
      href: PUBLIC_URLS.uptimeKuma,
      containerName: 'uptime-kuma',
      apiOnline: Boolean(network?.uptimeKumaOnline),
      kumaAliases: [],
      explicitStatus: !network?.uptimeKuma?.available
        ? 'unavailable'
        : (network.uptimeKuma.down || 0) > 0 || (network.uptimeKuma.degraded || 0) > 0
          ? 'degraded'
          : 'healthy',
      kpiLabel: 'Monitors',
      kpiValue: network?.uptimeKuma?.available
        ? `${network.uptimeKuma.up}/${network.uptimeKuma.total} UP`
        : 'Unavailable',
      icon: 'activity',
    }),
    mkShortcut({
      id: 'gluetun',
      name: 'Gluetun (NordVPN)',
      category: 'network',
      description: 'WireGuard VPN Killswitch',
      href: null,
      containerName: 'gluetun',
      apiOnline: Boolean(network?.vpn?.connected),
      kumaAliases: ['Gluetun (NordVPN Health)'],
      explicitStatus: network?.vpn?.connected ? 'healthy' : 'unavailable',
      kpiLabel: 'Exit',
      kpiValue: network?.vpn?.connected
        ? `${network.vpn.city || 'UK'} (${network.vpn.ip})`
        : 'Disconnected',
      icon: 'lock',
    }),
    mkShortcut({
      id: 'glances',
      name: 'Glances',
      category: 'system',
      description: 'Hardware Telemetry API',
      href: PUBLIC_URLS.glances,
      containerName: 'glances',
      apiOnline: Boolean(glances?.telemetryStatus?.available),
      kumaAliases: [],
      kpiLabel: 'Sensors',
      kpiValue: glances?.telemetryStatus?.available ? 'API v4 live' : 'Stale / Offline',
      icon: 'cpu',
    }),
    mkShortcut({
      id: 'dockge',
      name: 'Dockge',
      category: 'system',
      description: 'Docker Compose Manager',
      href: PUBLIC_URLS.dockge,
      containerName: 'dockge',
      apiOnline: true,
      kumaAliases: ['Dockge'],
      kpiLabel: 'Containers',
      kpiValue: `${(containers || []).filter((c) => c.state === 'running').length}/${containers?.length ?? 0} up`,
      icon: 'boxes',
    }),
    mkShortcut({
      id: 'host',
      name: 'Host Portal',
      category: 'system',
      description: 'Server Web Console',
      href: PUBLIC_URLS.hostPortal,
      containerName: null,
      apiOnline: null,
      kumaAliases: ['Host Portal', 'Host'],
      explicitStatus: findKuma('Host Portal')?.status || findKuma('Host')?.status || 'unknown',
      kpiLabel: 'Host',
      kpiValue: HOST_INFO.lanIp,
      icon: 'server',
    }),
    mkShortcut({
      id: 'tailscale',
      name: 'Tailscale',
      category: 'system',
      description: 'Remote Mesh VPN',
      href: PUBLIC_URLS.tailscale,
      containerName: 'tailscale',
      apiOnline: null,
      kumaAliases: [],
      kpiLabel: 'Tailnet IP',
      kpiValue: HOST_INFO.tailscaleIp || 'Tailnet VPN',
      icon: 'globe',
    }),
    mkShortcut({
      id: 'bazarr',
      name: 'Bazarr',
      category: 'automation',
      description: 'Automatic Subtitles',
      href: PUBLIC_URLS.bazarr,
      containerName: 'bazarr',
      apiOnline: cloud?.bazarr?.online ?? null,
      kumaAliases: ['Bazarr'],
      kpiLabel: 'Missing Subs',
      kpiValue: cloud?.bazarr?.online
        ? `${cloud.bazarr.missingMovies ?? 0}M · ${cloud.bazarr.missingEpisodes ?? 0}E`
        : 'Subtitle Sync',
      icon: 'subtitles',
    }),
    mkShortcut({
      id: 'immich',
      name: 'Immich',
      category: 'media',
      description: 'Private Photo & Video Cloud',
      href: PUBLIC_URLS.immich,
      containerName: 'immich-server',
      apiOnline: cloud?.immich?.online ?? null,
      kumaAliases: ['Immich'],
      kpiLabel: 'Library',
      kpiValue: cloud?.immich?.online
        ? `${cloud.immich.photos ?? 0}P · ${cloud.immich.videos ?? 0}V (${formatCompactBytes(cloud.immich.usageBytes)})`
        : 'Photo Library',
      icon: 'image',
    }),
    mkShortcut({
      id: 'syncthing',
      name: 'Syncthing',
      category: 'system',
      description: 'Cross-Device File Sync',
      href: PUBLIC_URLS.syncthing,
      containerName: 'syncthing',
      apiOnline: cloud?.syncthing?.online ?? null,
      kumaAliases: ['Syncthing'],
      kpiLabel: 'Mesh',
      kpiValue: cloud?.syncthing?.online
        ? `${cloud.syncthing.connectedPeers ?? 0}/${cloud.syncthing.totalPeers ?? 0} peers live`
        : 'Peer Mesh',
      icon: 'refresh',
    }),
    mkShortcut({
      id: 'vaultwarden',
      name: 'Vaultwarden',
      category: 'system',
      description: 'Self-Hosted Password Vault',
      href: PUBLIC_URLS.vaultwarden,
      containerName: 'vaultwarden',
      apiOnline: null,
      kumaAliases: ['Vaultwarden'],
      kpiLabel: 'Access',
      kpiValue: 'Tailscale HTTPS',
      icon: 'lock',
    }),
  ];

  const runtimeSec = getRuntimeSecurityMeta();
  const hpContainer = containerMap.get('homepage');
  const qbitMode = containerMap.get('qbittorrent')?.networkMode;
  const gluetunId = containerMap.get('gluetun')?.id;

  return {
    vpn: network?.vpn || {
      available: false,
      connected: false,
      ip: null,
      country: null,
      region: null,
      city: null,
      org: null,
    },
    adguard: network?.adguard || {
      available: false,
      queries: null,
      blocked: null,
      blockedPct: null,
      avgLatencyMs: null,
    },
    uptimeKuma: {
      available: Boolean(network?.uptimeKuma?.available),
      up: network?.uptimeKuma?.up ?? null,
      down: network?.uptimeKuma?.down ?? null,
      degraded: network?.uptimeKuma?.degraded ?? null,
      total: network?.uptimeKuma?.total ?? null,
      avgUptimePct: network?.uptimeKuma?.avgUptimePct ?? null,
      monitors: network?.uptimeKuma?.monitors || [],
      incidents: network?.uptimeKuma?.incidents || [],
    },
    containers: containers || [],
    shortcuts,
    security: {
      webhookAuthEnabled: runtimeSec.webhookAuthEnabled,
      actionAuthConfigured: Boolean(adminToken || adminSocket),
      actionOriginProtected: true,
      actionRateLimitEnabled: true,
      vpnNamespaceShared: qbitMode && gluetunId ? qbitMode.startsWith(`container:${gluetunId}`) : null,
      vpnExitCountry: network?.vpn?.country || null,
      qbitSeedingDisabled: qbit?.seedingDisabled ?? null,
      secretsReadOnly: hpContainer?.secretMountsReadOnly ?? null,
      nonRootCapabilitiesDropped: hpContainer?.capabilitiesDropped ?? null,
      dashboardMemLimitMiB: hpContainer?.memLimitBytes
        ? Math.round(hpContainer.memLimitBytes / (1024 * 1024))
        : 256,
    },
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

app.get('/api/admin/status', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ sshAuthorized: isAdminSocketRequest(req), tokenConfigured: Boolean(adminToken) });
});

app.get('/api/overview', async (req, res) => {
  const range = parseRange(req.query.range);
  const [recR, pbR, jfIdxR, arrR, qbitR, seerrR, netR, dockR, cloudR] = await Promise.allSettled([
    getRecentMedia(),
    getPlayback(),
    getLibraryIndex(),
    getArrData(),
    getQbittorrentData(),
    getSeerrData(),
    getNetworkServicesData(),
    getDockerContainers(),
    getCloudData(),
  ]);

  const playback =
    pbR.status === 'fulfilled'
      ? pbR.value
      : { available: false, activeCount: 0, activeHwTranscodes: 0, counts: { movies: null, series: null, episodes: null }, sessions: [] };
  const jfIndex = jfIdxR.status === 'fulfilled' ? jfIdxR.value : null;
  const system = await getSystemBundle(range, playback, jfIndex);
  const mediaRecent = recR.status === 'fulfilled' ? recR.value : [];
  const arr = arrR.status === 'fulfilled' ? arrR.value : null;
  const qbit = qbitR.status === 'fulfilled' ? qbitR.value : null;
  const seerr = seerrR.status === 'fulfilled' ? seerrR.value : null;
  const network = netR.status === 'fulfilled' ? netR.value : null;
  const containers = dockR.status === 'fulfilled' ? dockR.value : [];
  const cloud = cloudR.status === 'fulfilled' ? cloudR.value : null;
  const webhooks = getPersistedWebhookEvents(100);
  const reconcileStatus = getReconcileStatus();

  const pipeline = buildMediaPipeline({ seerr, arr, qbit, jellyfinIndex: jfIndex, webhooks });
  const { libraryStats } = buildUpcomingAndMissing({ arr, seerr, jellyfinIndex: jfIndex, reconcileStatus });

  res.json({
    generatedAt: new Date().toISOString(),
    system,
    mediaRecent,
    playback,
    downloads: buildDownloadsBundle({ qbit, arr, network }),
    pipeline,
    libraryStats,
    activity: buildUnifiedActivity({ seerr, arr, qbit, webhooks }),
    services: buildServicesBundle({ network, playback, seerr, arr, qbit, glances: system, containers, cloud }),
    alerts: buildAlerts({ system, network, arr, seerr, qbit, containers, reconcileStatus }),
  });
});

app.get('/api/live', async (req, res) => {
  const range = parseRange(req.query.range);
  const [pbR, qbitR, arrR, netR] = await Promise.allSettled([
    getPlayback(),
    getQbittorrentData(),
    getArrData(),
    getNetworkServicesData(),
  ]);
  const playback =
    pbR.status === 'fulfilled'
      ? pbR.value
      : { available: false, activeCount: 0, activeHwTranscodes: 0, counts: { movies: null, series: null, episodes: null }, sessions: [] };
  const system = await getSystemBundle(range, playback, null);
  res.json({
    generatedAt: new Date().toISOString(),
    system,
    playback,
    downloads: buildDownloadsBundle({
      qbit: qbitR.status === 'fulfilled' ? qbitR.value : null,
      arr: arrR.status === 'fulfilled' ? arrR.value : null,
      network: netR.status === 'fulfilled' ? netR.value : null,
    }),
  });
});

app.get('/api/summary', async (_req, res) => {
  const [pbR, jfIdxR, arrR, qbitR, seerrR, netR, dockR] = await Promise.allSettled([
    getPlayback(),
    getLibraryIndex(),
    getArrData(),
    getQbittorrentData(),
    getSeerrData(),
    getNetworkServicesData(),
    getDockerContainers(),
  ]);

  const playback =
    pbR.status === 'fulfilled'
      ? pbR.value
      : { available: false, activeCount: 0, activeHwTranscodes: 0, counts: { movies: null, series: null, episodes: null }, sessions: [] };
  const jfIndex = jfIdxR.status === 'fulfilled' ? jfIdxR.value : null;
  const arr = arrR.status === 'fulfilled' ? arrR.value : null;
  const qbit = qbitR.status === 'fulfilled' ? qbitR.value : null;
  const seerr = seerrR.status === 'fulfilled' ? seerrR.value : null;
  const network = netR.status === 'fulfilled' ? netR.value : null;
  const containers = dockR.status === 'fulfilled' ? dockR.value : [];
  const system = await getSystemBundle('1h', playback, jfIndex);
  const webhooks = getPersistedWebhookEvents(100);
  const reconcileStatus = getReconcileStatus();

  const pipeline = buildMediaPipeline({ seerr, arr, qbit, jellyfinIndex: jfIndex, webhooks });
  const { libraryStats } = buildUpcomingAndMissing({ arr, seerr, jellyfinIndex: jfIndex, reconcileStatus });

  res.json({
    generatedAt: new Date().toISOString(),
    pipeline,
    libraryStats,
    activity: buildUnifiedActivity({ seerr, arr, qbit, webhooks }),
    services: buildServicesBundle({ network, playback, seerr, arr, qbit, glances: system, containers }),
    alerts: buildAlerts({ system, network, arr, seerr, qbit, containers, reconcileStatus }),
  });
});

app.get('/api/system', async (req, res) => {
  const range = parseRange(req.query.range);
  res.json(await getSystemBundle(range));
});

app.get('/api/system/history', (req, res) => {
  const range = parseRange(req.query.range);
  res.json(getGlancesHistory(range));
});

app.get('/api/media/catalog', async (_req, res) => {
  const [recR, jfIdxR, arrR, qbitR, seerrR] = await Promise.allSettled([
    getRecentMedia(),
    getLibraryIndex(),
    getArrData(),
    getQbittorrentData(),
    getSeerrData(),
  ]);
  const jfIndex = jfIdxR.status === 'fulfilled' ? jfIdxR.value : null;
  const arr = arrR.status === 'fulfilled' ? arrR.value : null;
  const qbit = qbitR.status === 'fulfilled' ? qbitR.value : null;
  const seerr = seerrR.status === 'fulfilled' ? seerrR.value : null;
  const webhooks = getPersistedWebhookEvents(100);
  const reconcileStatus = getReconcileStatus();

  const pipeline = buildMediaPipeline({ seerr, arr, qbit, jellyfinIndex: jfIndex, webhooks });
  const { upcoming, missing, requests, libraryStats } = buildUpcomingAndMissing({
    arr,
    seerr,
    jellyfinIndex: jfIndex,
    reconcileStatus,
  });

  res.json({
    generatedAt: new Date().toISOString(),
    pipeline,
    upcoming,
    missing,
    requests,
    libraryStats,
    recent: recR.status === 'fulfilled' ? recR.value : [],
  });
});

app.get('/api/media/recent', async (_req, res) => {
  try {
    res.json(await getRecentMedia());
  } catch {
    res.json([]);
  }
});

app.get('/api/media/library', async (req, res) => {
  const { q, type, page } = req.query;
  if ((q !== undefined && (typeof q !== 'string' || q.length > 120)) ||
      (type !== undefined && type !== 'Movie' && type !== 'Episode') ||
      (page !== undefined && (typeof page !== 'string' || !/^[1-9]\d{0,4}$/.test(page)))) {
    return res.status(400).json({ error: 'Invalid library search filters' });
  }
  try {
    const { searchableItems } = await getLibraryIndex();
    const terms = String(q || '').toLowerCase().match(/\S+/g) || [];
    const offset = (Number(page || 1) - 1) * 25;
    const results = searchableItems.filter((item) => {
      if (type && item.type !== type) return false;
      if (!terms.length) return true;
      const subtitleTerms = item.subtitles?.flatMap((track) => [track.language, track.codec]) || [];
      const text = [item.title, item.series, item.year, item.resolution, item.videoCodec,
        item.audioCodec, item.hdr, ...subtitleTerms,
      ].join(' ').toLowerCase();
      return terms.every((term) => text.includes(term));
    });
    return res.json({ total: results.length, items: results.slice(offset, offset + 25) });
  } catch {
    return res.status(503).json({ error: 'Jellyfin library is unavailable' });
  }
});

app.get('/api/media/image/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const type = typeof req.query.type === 'string' ? req.query.type : 'Primary';
    const maxWidth = typeof req.query.maxWidth === 'string' ? req.query.maxWidth : '420';
    const img = await fetchMediaImage(id, type, maxWidth);
    if (img.status !== 200 || !img.buffer) {
      return res.status(img.status || 404).end();
    }
    res.setHeader('Content-Type', img.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(img.buffer);
  } catch {
    return res.status(404).end();
  }
});

app.get('/api/media/playback', async (_req, res) => {
  try {
    res.json(await getPlayback());
  } catch {
    res.json({
      available: false,
      activeCount: 0,
      activeHwTranscodes: 0,
      counts: { movies: null, series: null, episodes: null },
      sessions: [],
    });
  }
});

app.get('/api/downloads', async (_req, res) => {
  const [qbitR, arrR, netR] = await Promise.allSettled([
    getQbittorrentData(),
    getArrData(),
    getNetworkServicesData(),
  ]);
  res.json(
    buildDownloadsBundle({
      qbit: qbitR.status === 'fulfilled' ? qbitR.value : null,
      arr: arrR.status === 'fulfilled' ? arrR.value : null,
      network: netR.status === 'fulfilled' ? netR.value : null,
    })
  );
});

app.get('/api/activity', async (_req, res) => {
  const [seerrR, arrR, qbitR] = await Promise.allSettled([
    getSeerrData(),
    getArrData(),
    getQbittorrentData(),
  ]);
  res.json(
    buildUnifiedActivity({
      seerr: seerrR.status === 'fulfilled' ? seerrR.value : null,
      arr: arrR.status === 'fulfilled' ? arrR.value : null,
      qbit: qbitR.status === 'fulfilled' ? qbitR.value : null,
    })
  );
});

app.get('/api/services', async (_req, res) => {
  const [netR, pbR, seerrR, arrR, qbitR, dockR] = await Promise.allSettled([
    getNetworkServicesData(),
    getPlayback(),
    getSeerrData(),
    getArrData(),
    getQbittorrentData(),
    getDockerContainers(),
  ]);
  const glances = getGlancesSnapshot('1h');
  res.json(
    buildServicesBundle({
      network: netR.status === 'fulfilled' ? netR.value : null,
      playback: pbR.status === 'fulfilled' ? pbR.value : null,
      seerr: seerrR.status === 'fulfilled' ? seerrR.value : null,
      arr: arrR.status === 'fulfilled' ? arrR.value : null,
      qbit: qbitR.status === 'fulfilled' ? qbitR.value : null,
      glances,
      containers: dockR.status === 'fulfilled' ? dockR.value : [],
    })
  );
});

app.get('/api/alerts', async (_req, res) => {
  const [netR, arrR, seerrR, qbitR, dockR] = await Promise.allSettled([
    getNetworkServicesData(),
    getArrData(),
    getSeerrData(),
    getQbittorrentData(),
    getDockerContainers(),
  ]);
  const system = await getSystemBundle('1h');
  res.json(
    buildAlerts({
      system,
      network: netR.status === 'fulfilled' ? netR.value : null,
      arr: arrR.status === 'fulfilled' ? arrR.value : null,
      seerr: seerrR.status === 'fulfilled' ? seerrR.value : null,
      qbit: qbitR.status === 'fulfilled' ? qbitR.value : null,
      containers: dockR.status === 'fulfilled' ? dockR.value : [],
      reconcileStatus: getReconcileStatus(),
    })
  );
});

app.post('/api/webhooks/arr', async (req, res) => {
  const { webhookSecret } = getSecrets();
  if (!webhookSecret) {
    return res.status(503).json({ ok: false, error: 'Webhook authentication is not configured' });
  }
  if (webhookSecret) {
    const authHeader = req.get('Authorization') || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const token = req.get('X-Webhook-Token') || bearer;
    if (!safeTokenCompare(token, webhookSecret)) {
      return res.status(401).json({ ok: false, error: 'Unauthorized webhook token' });
    }
  }

  const payload = req.body || {};
  const eventType = String(payload.eventType || 'Unknown');
  const isMovie = Boolean(payload.movie || payload.movieFile);
  const isSeries = Boolean(payload.series || payload.episodes || payload.episodeFiles);
  const source = isSeries && !isMovie ? 'Sonarr' : 'Radarr';
  const title = payload.movie?.title
    ? `${payload.movie.title}${payload.movie.year ? ` (${payload.movie.year})` : ''}`
    : payload.series?.title || payload.release?.releaseTitle || `Webhook ${eventType}`;

  const paths = [];
  if (payload.movieFile?.path) paths.push(payload.movieFile.path);
  else if (payload.movie?.folderPath) paths.push(payload.movie.folderPath);
  if (Array.isArray(payload.episodeFiles)) {
    for (const ef of payload.episodeFiles) {
      if (ef?.path) paths.push(ef.path);
    }
  } else if (payload.series?.path) {
    paths.push(payload.series.path);
  }

  let category = 'import';
  let severity = 'success';
  if (eventType === 'Grab') {
    category = 'download';
    severity = 'info';
  } else if (eventType.includes('Delete') || eventType === 'Health' || eventType === 'HealthRestored') {
    category = eventType.includes('Delete') || eventType === 'Health' ? 'failure' : 'import';
    severity = eventType === 'Health' ? 'warning' : 'info';
  } else if (eventType === 'Test') {
    category = 'request';
    severity = 'info';
  }

  if (eventType !== 'Test') {
    recordWebhookEvent({
      id: `webhook:${source}:${eventType}:${Date.now()}:${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      category,
      source,
      title,
      detail: paths[0] ? `${eventType}: ${paths[0]}` : `${source} webhook (${eventType})`,
      status: eventType,
      severity,
      href: source === 'Radarr' ? PUBLIC_URLS.radarr : PUBLIC_URLS.sonarr,
      tmdbId: payload.movie?.tmdbId ?? null,
      tvdbId: payload.series?.tvdbId ?? null,
    });
  }

  const libraryEvents = new Set([
    'Download',
    'Upgrade',
    'Rename',
    'MovieDelete',
    'MovieFileDelete',
    'SeriesDelete',
    'EpisodeFileDelete',
  ]);

  let syncJobId = null;
  if (libraryEvents.has(eventType)) {
    const updateType = eventType.includes('Delete')
      ? 'Deleted'
      : eventType === 'Upgrade' || eventType === 'Rename'
        ? 'Modified'
        : 'Created';
    syncJobId = enqueueMediaSync({ source, eventType, paths, updateType });
    cache.invalidatePrefix('arr:');
    cache.invalidatePrefix('jellyfin:');
  }

  return res.json({
    ok: true,
    eventType,
    source,
    title,
    syncJobId,
  });
});

app.post('/api/webhooks/diun', (req, res) => {
  const { webhookSecret } = getSecrets();
  if (!webhookSecret) {
    return res.status(503).json({ ok: false, error: 'Webhook authentication is not configured' });
  }
  if (!safeTokenCompare(req.get('X-Webhook-Token'), webhookSecret)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized webhook token' });
  }
  const { status, image, digest } = req.body || {};
  if (status !== 'update') return res.status(204).end();
  if (typeof image !== 'string' || !/^[\w./:@-]{1,255}$/.test(image) ||
      typeof digest !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(digest)) {
    return res.status(400).json({ ok: false, error: 'Invalid image or digest' });
  }
  recordWebhookEvent({
    id: `diun:${image}:${digest}`,
    timestamp: new Date().toISOString(),
    category: 'system',
    source: 'DIUN',
    title: 'Container image update available',
    detail: image,
    status: 'Update available',
    severity: 'info',
  });
  return res.status(204).end();
});

app.post('/api/actions/refresh-library', async (req, res) => {
  if (!guardAction(req, res, 'refresh-library', 15_000)) return;
  try {
    await triggerLibraryRefresh();
    const seerrSynced = await triggerRecentScan();
    return res.json({ ok: true, seerrSynced });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err?.message || 'Jellyfin refresh failed' });
  }
});

app.post('/api/actions/reconcile', async (req, res) => {
  if (!guardAction(req, res, 'reconcile', 20_000)) return;
  try {
    const result = await runReconciliation({ force: true });
    return res.json({ ok: true, ...result });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err?.message || 'Reconciliation failed' });
  }
});

app.use(express.static(WEB_DIST_DIR, { maxAge: '1h', index: false }));

app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api/')) {
    return next();
  }
  return res.sendFile(path.join(WEB_DIST_DIR, 'index.html'));
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`homelab-dashboard listening on :${PORT}`);
});

if (adminSocket) {
  const directory = fs.statSync(path.dirname(adminSocket));
  if (directory.uid !== process.getuid() || (directory.mode & 0o007) !== 0 ||
      (directory.mode & 0o020) !== 0) {
    throw new Error('Dashboard administrator socket requires a private, operator-controlled directory');
  }
  const existing = fs.lstatSync(adminSocket, { throwIfNoEntry: false });
  if (existing && !existing.isSocket()) throw new Error('Invalid dashboard administrator socket path');
  if (existing) fs.unlinkSync(adminSocket);
  const adminServer = app.listen(adminSocket, () => {
    // Access is restricted by the enclosing directory's UID-specific host ACL.
    fs.chmodSync(adminSocket, 0o666);
  });
  adminServer.on('connection', (socket) => adminConnections.add(socket));
  adminServer.on('error', (error) => {
    console.error('Private dashboard socket failed to start:', error.code);
    process.exit(1);
  });
}
