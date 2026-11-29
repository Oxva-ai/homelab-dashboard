import http from 'node:http';
import { cache } from '../cache.mjs';

const DOCKER_SOCK = process.env.DOCKER_SOCKET || '/var/run/docker.sock';
const DOCKER_HOST = process.env.DOCKER_HOST;
const dockerProxy = DOCKER_HOST
  ? new URL(DOCKER_HOST.replace(/^tcp:/, 'http:'))
  : null;
if (dockerProxy && (dockerProxy.protocol !== 'http:' || dockerProxy.username || dockerProxy.password)) {
  throw new Error('DOCKER_HOST must identify a private HTTP socket proxy');
}

function dockerGetJson(reqPath, timeoutMs = 4500) {
  if (!reqPath.startsWith('/containers/')) {
    return Promise.reject(new Error('Disallowed Docker socket path'));
  }
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        ...(dockerProxy
          ? { hostname: dockerProxy.hostname, port: dockerProxy.port || 2375 }
          : { socketPath: DOCKER_SOCK }),
        path: reqPath,
        method: 'GET',
        timeout: timeoutMs,
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 400) {
            return reject(new Error(`Docker HTTP ${res.statusCode}`));
          }
          try {
            resolve(JSON.parse(raw));
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('Docker socket timeout'));
    });
    req.end();
  });
}

function parseRawHealth(statusText = '', inspectHealth = null) {
  if (inspectHealth?.Status) {
    const h = String(inspectHealth.Status).toLowerCase();
    if (h === 'healthy' || h === 'unhealthy' || h === 'starting') return h;
  }
  const s = String(statusText).toLowerCase();
  if (s.includes('(unhealthy)')) return 'unhealthy';
  if (s.includes('health: starting')) return 'starting';
  if (s.includes('(healthy)')) return 'healthy';
  return 'none';
}

function mapHealthState(state, rawHealth, failingStreak = 0) {
  if (state !== 'running' || rawHealth === 'unhealthy') return 'unavailable';
  if (rawHealth === 'starting' || failingStreak > 0) return 'degraded';
  if (rawHealth === 'healthy') return 'healthy';
  if (state === 'running') return 'running';
  return 'unknown';
}

async function mapLimit(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const idx = cursor++;
      try {
        results[idx] = await worker(items[idx], idx);
      } catch {
        results[idx] = null;
      }
    }
  }
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, () => run());
  await Promise.all(runners);
  return results;
}

function computeStats(stats, hostMemLimit) {
  if (!stats || !stats.memory_stats) {
    return {
      cpuPct: null,
      memUsedBytes: null,
      memLimitBytes: hostMemLimit > 0 ? hostMemLimit : null,
      memPct: null,
      netRxBytes: null,
      netTxBytes: null,
      blockReadBytes: null,
      blockWriteBytes: null,
    };
  }

  let cpuPct = null;
  const cpuTotal = stats.cpu_stats?.cpu_usage?.total_usage;
  const preCpuTotal = stats.precpu_stats?.cpu_usage?.total_usage;
  const sysCpu = stats.cpu_stats?.system_cpu_usage;
  const preSysCpu = stats.precpu_stats?.system_cpu_usage;
  if (
    typeof cpuTotal === 'number' &&
    typeof preCpuTotal === 'number' &&
    typeof sysCpu === 'number' &&
    typeof preSysCpu === 'number'
  ) {
    const cpuDelta = cpuTotal - preCpuTotal;
    const sysDelta = sysCpu - preSysCpu;
    const onlineCpus =
      stats.cpu_stats?.online_cpus ||
      stats.cpu_stats?.cpu_usage?.percpu_usage?.length ||
      4;
    if (sysDelta > 0 && cpuDelta >= 0) {
      cpuPct = Math.round((cpuDelta / sysDelta) * onlineCpus * 10000) / 100;
    }
  }

  const memUsage = stats.memory_stats?.usage;
  const inactiveFile =
    stats.memory_stats?.stats?.inactive_file ??
    stats.memory_stats?.stats?.total_inactive_file ??
    stats.memory_stats?.stats?.cache ??
    0;
  const memUsedBytes = typeof memUsage === 'number' ? Math.max(0, memUsage - inactiveFile) : null;
  const memLimitBytes =
    hostMemLimit > 0
      ? hostMemLimit
      : typeof stats.memory_stats?.limit === 'number' && stats.memory_stats.limit > 0
        ? stats.memory_stats.limit
        : null;
  const memPct =
    memUsedBytes !== null && memLimitBytes
      ? Math.round((memUsedBytes / memLimitBytes) * 1000) / 10
      : null;

  let netRxBytes = null;
  let netTxBytes = null;
  if (stats.networks && typeof stats.networks === 'object') {
    netRxBytes = 0;
    netTxBytes = 0;
    for (const iface of Object.values(stats.networks)) {
      netRxBytes += Number(iface?.rx_bytes || 0);
      netTxBytes += Number(iface?.tx_bytes || 0);
    }
  }

  let blockReadBytes = null;
  let blockWriteBytes = null;
  const ioList = stats.blkio_stats?.io_service_bytes_recursive;
  if (Array.isArray(ioList)) {
    blockReadBytes = 0;
    blockWriteBytes = 0;
    for (const entry of ioList) {
      const op = String(entry?.op || '').toLowerCase();
      if (op === 'read') blockReadBytes += Number(entry?.value || 0);
      else if (op === 'write') blockWriteBytes += Number(entry?.value || 0);
    }
  }

  return {
    cpuPct,
    memUsedBytes,
    memLimitBytes,
    memPct,
    netRxBytes,
    netTxBytes,
    blockReadBytes,
    blockWriteBytes,
  };
}

let latestInspectMap = new Map();
let latestStatsMap = new Map();
let lastInspectAt = 0;
let pollInFlight = false;
let pollTimer = null;

async function refreshDockerTelemetry() {
  if (pollInFlight) return;
  pollInFlight = true;
  try {
    const rows = await dockerGetJson('/containers/json?all=1', 4000);
    if (!Array.isArray(rows)) return;

    const now = Date.now();
    if (now - lastInspectAt > 25000 || latestInspectMap.size === 0) {
      const inspected = await mapLimit(rows, 6, (c) =>
        dockerGetJson(`/containers/${c.Id}/json`, 3500)
      );
      const nextInspectMap = new Map();
      for (let i = 0; i < rows.length; i++) {
        const entry = inspected[i] || latestInspectMap.get(rows[i].Id);
        if (entry) nextInspectMap.set(rows[i].Id, entry);
      }
      latestInspectMap = nextInspectMap;
      lastInspectAt = Date.now();
    }

    const runningRows = rows.filter((c) => String(c.State || '').toLowerCase() === 'running');
    const statList = await mapLimit(runningRows, 13, (c) =>
      dockerGetJson(`/containers/${c.Id}/stats?stream=false`, 5000)
    );
    const nextStatsMap = new Map();
    for (let i = 0; i < runningRows.length; i++) {
      const entry = statList[i] || latestStatsMap.get(runningRows[i].Id);
      if (entry) nextStatsMap.set(runningRows[i].Id, entry);
    }
    latestStatsMap = nextStatsMap;
  } finally {
    pollInFlight = false;
  }
}

export function startDockerPolling() {
  if (pollTimer) return;
  refreshDockerTelemetry().catch(() => {});
  pollTimer = setInterval(() => {
    refreshDockerTelemetry().catch(() => {});
  }, 15000);
  pollTimer.unref?.();
}

export async function getDockerContainers() {
  return cache.getOrFetch('docker:containers', 6000, async () => {
    const rows = await dockerGetJson('/containers/json?all=1', 3500);
    if (!Array.isArray(rows)) return [];

    if (latestInspectMap.size === 0 && !pollInFlight) {
      refreshDockerTelemetry().catch(() => {});
    }

    const inspectMap = latestInspectMap;
    const statsMap = latestStatsMap;

    return rows
      .map((c) => {
        const name = String((c.Names && c.Names[0]) || '').replace(/^\//, '');
        const state = String(c.State || 'unknown').toLowerCase();
        const status = String(c.Status || '');
        const ins = inspectMap.get(c.Id);
        const st = statsMap.get(c.Id);
        const rawHealth = parseRawHealth(status, ins?.State?.Health);
        const failingStreak = Number(ins?.State?.Health?.FailingStreak || 0);
        const hostMemLimit = Number(ins?.HostConfig?.Memory || 0);
        const metrics = computeStats(st, hostMemLimit);

        return {
          id: String(c.Id || name).slice(0, 12),
          name,
          state,
          status,
          health: mapHealthState(state, rawHealth, failingStreak),
          rawHealth,
          image: String(c.Image || ''),
          ...metrics,
          restartCount: Number(ins?.RestartCount || 0),
          startedAt: ins?.State?.StartedAt || null,
          restartPolicy: ins?.HostConfig?.RestartPolicy?.Name || null,
          networkMode: ins?.HostConfig?.NetworkMode ?? null,
          secretMountsReadOnly: ins
            ? (ins.Mounts || []).some((mount) => mount.Destination.startsWith('/secrets/')) &&
              (ins.Mounts || []).filter((mount) => mount.Destination.startsWith('/secrets/')).every((mount) => mount.RW === false)
            : null,
          capabilitiesDropped: ins ? Boolean(ins.HostConfig?.CapDrop?.includes('ALL')) : null,
          failingStreak,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  });
}
