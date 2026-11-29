import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { cache } from '../cache.mjs';
import { ENDPOINTS, KUMA_DB_PATH, getSecrets } from '../config.mjs';

const SNAP_DIR = path.join(os.tmpdir(), 'kuma-ro-snap');
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function parseKumaTimeToIso(raw) {
  if (!raw) return new Date().toISOString();
  const s = String(raw).trim();
  if (s.endsWith('Z') || s.includes('T')) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
  }
  // Uptime Kuma SQLite stores UTC timestamps as 'YYYY-MM-DD HH:MM:SS.SSS'
  const iso = `${s.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function mapKumaStatus(statusNum) {
  if (statusNum === 1) return 'healthy';
  if (statusNum === 2) return 'degraded';
  if (statusNum === 0) return 'unavailable';
  return 'unknown';
}

function readKumaDbSnapshot() {
  if (!fs.existsSync(KUMA_DB_PATH)) return null;
  let db = null;
  try {
    fs.mkdirSync(SNAP_DIR, { recursive: true });
    const snapMain = path.join(SNAP_DIR, 'kuma.db');
    fs.copyFileSync(KUMA_DB_PATH, snapMain);
    for (const suffix of ['-wal', '-shm']) {
      const src = `${KUMA_DB_PATH}${suffix}`;
      const dst = `${snapMain}${suffix}`;
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, dst);
      } else if (fs.existsSync(dst)) {
        fs.rmSync(dst, { force: true });
      }
    }

    db = new DatabaseSync(snapMain, { readOnly: true });
    const monitors = db
      .prepare(
        'SELECT id, name, type, url, hostname, port, docker_container, active FROM monitor WHERE active = 1 ORDER BY id ASC'
      )
      .all();

    const hbStmt = db.prepare(
      'SELECT status, time, ping, msg FROM heartbeat WHERE monitor_id = ? ORDER BY id DESC LIMIT 50'
    );
    const uptimeStmt = db.prepare(
      "SELECT COUNT(*) AS total, SUM(CASE WHEN status = 1 THEN 1 ELSE 0 END) AS up_cnt FROM heartbeat WHERE monitor_id = ? AND time >= datetime('now', '-24 hours')"
    );

    const monitorDetails = monitors.map((m) => {
      const recentDesc = hbStmt.all(m.id);
      const heartbeats = recentDesc.reverse().map((b) => ({
        time: parseKumaTimeToIso(b.time),
        status: b.status === 0 || b.status === 1 || b.status === 2 || b.status === 3 ? b.status : 0,
        ping: typeof b.ping === 'number' && Number.isFinite(b.ping) ? Math.round(b.ping) : null,
        msg: b.msg ? String(b.msg) : null,
      }));
      const upRow = uptimeStmt.get(m.id);
      const total24 = Number(upRow?.total || 0);
      const up24 = Number(upRow?.up_cnt || 0);
      const uptime24hPct = total24 > 0 ? Math.round((up24 / total24) * 10000) / 100 : null;
      const pings = heartbeats.map((h) => h.ping).filter((p) => typeof p === 'number');
      const avgPingMs = pings.length
        ? Math.round((pings.reduce((a, b) => a + b, 0) / pings.length) * 10) / 10
        : null;
      const latest = heartbeats.length ? heartbeats[heartbeats.length - 1] : null;

      return {
        id: m.id,
        name: m.name,
        type: m.type,
        target: m.url || (m.docker_container ? `docker://${m.docker_container}` : m.hostname || null),
        status: latest ? mapKumaStatus(latest.status) : 'unknown',
        uptime24hPct,
        avgPingMs,
        latestPingMs: latest?.ping ?? null,
        latestCheckedAt: latest?.time ?? null,
        heartbeats,
      };
    });

    // Build real grouped outage incidents over the last 7 days
    const rows7d = db
      .prepare(
        `SELECT h.id, h.monitor_id, m.name, h.status, h.time, h.msg
         FROM heartbeat h
         JOIN monitor m ON m.id = h.monitor_id
         WHERE m.active = 1 AND h.time >= datetime('now', '-7 days')
         ORDER BY h.monitor_id ASC, h.time ASC`
      )
      .all();

    const incidents = [];
    const byMon = new Map();
    for (const r of rows7d) {
      if (!byMon.has(r.monitor_id)) byMon.set(r.monitor_id, []);
      byMon.get(r.monitor_id).push(r);
    }

    const cutoffMs = Date.now() - SEVEN_DAYS_MS;
    for (const [monitorId, rows] of byMon.entries()) {
      let cur = null;
      for (const r of rows) {
        const iso = parseKumaTimeToIso(r.time);
        const tsMs = Date.parse(iso);
        if (r.status === 0 || r.status === 2) {
          if (!cur) {
            cur = {
              id: `inc:${monitorId}:${r.id}`,
              monitorId,
              monitorName: r.name,
              startedAt: iso,
              startedMs: tsMs,
              lastNonUpMs: tsMs,
              hasDown: r.status === 0,
              downCount: 1,
              errorMsg: r.msg || 'Connection failed',
            };
          } else {
            cur.lastNonUpMs = tsMs;
            cur.downCount += 1;
            if (r.status === 0) cur.hasDown = true;
            if (r.msg && (!cur.errorMsg || cur.errorMsg === 'Connection failed')) {
              cur.errorMsg = r.msg;
            }
          }
        } else if (r.status === 1 && cur) {
          if ((cur.hasDown || cur.downCount >= 2) && cur.startedMs >= cutoffMs) {
            incidents.push({
              id: cur.id,
              monitorId: cur.monitorId,
              monitorName: cur.monitorName,
              startedAt: cur.startedAt,
              resolvedAt: iso,
              durationSec: Math.max(1, Math.round((tsMs - cur.startedMs) / 1000)),
              downCount: cur.downCount,
              errorMsg: cur.errorMsg,
              ongoing: false,
            });
          }
          cur = null;
        }
      }
      if (cur && (cur.hasDown || cur.downCount >= 2) && cur.startedMs >= cutoffMs) {
        incidents.push({
          id: cur.id,
          monitorId: cur.monitorId,
          monitorName: cur.monitorName,
          startedAt: cur.startedAt,
          resolvedAt: null,
          durationSec: Math.max(1, Math.round((Date.now() - cur.startedMs) / 1000)),
          downCount: cur.downCount,
          errorMsg: cur.errorMsg,
          ongoing: true,
        });
      }
    }

    incidents.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
    return { monitors: monitorDetails, incidents: incidents.slice(0, 40) };
  } catch {
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors
    }
  }
}

async function getKumaHistoryCached() {
  return cache.getOrFetch('kuma:db:history', 30000, async () => readKumaDbSnapshot());
}

export async function getNetworkServicesData() {
  return cache.getOrFetch('net:services', 10000, async () => {
    const { adguardUser, adguardPass, gluetunKey } = getSecrets();
    const basicAuth = Buffer.from(`${adguardUser}:${adguardPass}`).toString('base64');

    const [agRes, ukPageRes, ukHbRes, gluRes, dbSnap] = await Promise.allSettled([
      fetch(`${ENDPOINTS.adguard}/control/stats`, {
        headers: { Authorization: `Basic ${basicAuth}` },
        signal: AbortSignal.timeout(4000),
      }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`AdGuard HTTP ${r.status}`)))),
      fetch(`${ENDPOINTS.uptimeKuma}/api/status-page/homelab`, {
        signal: AbortSignal.timeout(4000),
      }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Kuma page HTTP ${r.status}`)))),
      fetch(`${ENDPOINTS.uptimeKuma}/api/status-page/heartbeat/homelab`, {
        signal: AbortSignal.timeout(4000),
      }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Kuma hb HTTP ${r.status}`)))),
      fetch(`${ENDPOINTS.gluetun}/v1/publicip/ip`, {
        headers: gluetunKey ? { 'X-API-Key': gluetunKey } : {},
        signal: AbortSignal.timeout(4000),
      }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Gluetun HTTP ${r.status}`)))),
      getKumaHistoryCached(),
    ]);

    const agOnline = agRes.status === 'fulfilled';
    const ag = agOnline ? agRes.value : null;
    const queries = agOnline ? ag?.num_dns_queries ?? 0 : null;
    const blocked = agOnline ? ag?.num_blocked_filtering ?? 0 : null;
    const blockedPct =
      agOnline && queries > 0 ? Math.round((blocked / queries) * 1000) / 10 : agOnline ? 0 : null;
    const avgLatencyMs = agOnline
      ? Math.round((ag?.avg_processing_time || 0) * 1000 * 100) / 100
      : null;

    const ukHttpOnline = ukPageRes.status === 'fulfilled' && ukHbRes.status === 'fulfilled';
    const ukPage = ukPageRes.status === 'fulfilled' ? ukPageRes.value : null;
    const ukHb = ukHbRes.status === 'fulfilled' ? ukHbRes.value : null;
    const dbData = dbSnap.status === 'fulfilled' ? dbSnap.value : null;

    // Prefer public Kuma API for live status, enriched by SQLite history (messages & incidents)
    let monitors = [];
    const publicMonitors = (ukPage?.publicGroupList || []).flatMap((g) => g.monitorList || []);
    const hbMap = ukHb?.heartbeatList || {};
    const upList = ukHb?.uptimeList || {};
    const dbMonById = new Map((dbData?.monitors || []).map((m) => [m.id, m]));

    if (ukHttpOnline && publicMonitors.length > 0) {
      monitors = publicMonitors.map((m) => {
        const dbMon = dbMonById.get(m.id);
        if (dbMon && dbMon.heartbeats.length > 0) {
          // Merge latest public heartbeat status if newer than 30s DB snapshot
          const pubBeats = hbMap[String(m.id)] || [];
          const pubLatest = pubBeats.length ? pubBeats[pubBeats.length - 1] : null;
          const upVal = upList[`${m.id}_24`];
          const apiUptime =
            typeof upVal === 'number' ? Math.round(upVal * 10000) / 100 : dbMon.uptime24hPct;
          const pubTimeIso = pubLatest?.time ? parseKumaTimeToIso(pubLatest.time) : null;
          const usePubLatest =
            pubLatest &&
            (!dbMon.latestCheckedAt ||
              (pubTimeIso && Date.parse(pubTimeIso) > Date.parse(dbMon.latestCheckedAt)));
          return {
            ...dbMon,
            status: usePubLatest ? mapKumaStatus(pubLatest.status) : dbMon.status,
            latestPingMs: usePubLatest
              ? typeof pubLatest.ping === 'number'
                ? Math.round(pubLatest.ping)
                : null
              : dbMon.latestPingMs,
            latestCheckedAt: usePubLatest ? pubTimeIso : dbMon.latestCheckedAt,
            uptime24hPct: apiUptime,
          };
        }

        const beats = (hbMap[String(m.id)] || []).map((b) => ({
          time: parseKumaTimeToIso(b.time),
          status: b.status === 0 || b.status === 1 || b.status === 2 || b.status === 3 ? b.status : 0,
          ping: typeof b.ping === 'number' ? Math.round(b.ping) : null,
          msg: b.msg || null,
        }));
        const latest = beats.length ? beats[beats.length - 1] : null;
        const pings = beats.map((b) => b.ping).filter((p) => typeof p === 'number');
        const upVal = upList[`${m.id}_24`];
        return {
          id: m.id,
          name: m.name,
          type: m.type || 'http',
          target: null,
          status: latest ? mapKumaStatus(latest.status) : 'unknown',
          uptime24hPct: typeof upVal === 'number' ? Math.round(upVal * 10000) / 100 : null,
          avgPingMs: pings.length
            ? Math.round((pings.reduce((a, b) => a + b, 0) / pings.length) * 10) / 10
            : null,
          latestPingMs: latest?.ping ?? null,
          latestCheckedAt: latest?.time ?? null,
          heartbeats: beats,
        };
      });
    } else if (dbData?.monitors?.length) {
      monitors = dbData.monitors;
    }

    const kumaAvailable = ukHttpOnline || Boolean(dbData?.monitors?.length);
    let up = null;
    let down = null;
    let degraded = null;
    const downNames = [];
    let avgUptimePct = null;

    if (kumaAvailable) {
      up = 0;
      down = 0;
      degraded = 0;
      const uptimes = [];
      for (const m of monitors) {
        if (m.status === 'healthy' || m.status === 'running') up += 1;
        else if (m.status === 'degraded') {
          degraded += 1;
          downNames.push(`${m.name} (retry)`);
        } else if (m.status === 'unavailable') {
          down += 1;
          downNames.push(m.name);
        }
        if (typeof m.uptime24hPct === 'number') uptimes.push(m.uptime24hPct);
      }
      avgUptimePct = uptimes.length
        ? Math.round((uptimes.reduce((a, b) => a + b, 0) / uptimes.length) * 100) / 100
        : null;
    }

    const gluOnline = gluRes.status === 'fulfilled';
    const glu = gluOnline ? gluRes.value : null;

    return {
      adguardOnline: agOnline,
      adguard: {
        available: agOnline,
        queries,
        blocked,
        blockedPct,
        avgLatencyMs,
      },
      uptimeKumaOnline: ukHttpOnline,
      uptimeKuma: {
        available: kumaAvailable,
        up,
        down,
        degraded,
        total: kumaAvailable ? monitors.length : null,
        avgUptimePct,
        downNames,
        monitors,
        incidents: dbData?.incidents || [],
      },
      vpn: {
        available: gluOnline,
        connected: Boolean(glu?.public_ip),
        ip: glu?.public_ip || null,
        country: glu?.country || null,
        region: glu?.region || null,
        city: glu?.city || null,
        org: glu?.organization || null,
      },
    };
  });
}
