import { cache } from '../cache.mjs';
import { ENDPOINTS, getSecrets } from '../config.mjs';

let sidCookie = '';
let loginInFlight = null;

function extractSidCookie(res) {
  const setCookies =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [res.headers.get('set-cookie')].filter(Boolean);
  for (const sc of setCookies) {
    const pair = String(sc).split(';')[0].trim();
    if (/^(?:QBT_)?SID[^=]*=.+/i.test(pair)) {
      return pair;
    }
  }
  return '';
}

async function performLogin() {
  const { qbittorrentUser, qbittorrentPass } = getSecrets();
  const body = new URLSearchParams({
    username: qbittorrentUser,
    password: qbittorrentPass,
  });
  const res = await fetch(`${ENDPOINTS.qbittorrent}/api/v2/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: ENDPOINTS.qbittorrent,
      Referer: `${ENDPOINTS.qbittorrent}/`,
    },
    body: body.toString(),
    signal: AbortSignal.timeout(5000),
  });
  if (res.status !== 200 && res.status !== 204) {
    throw new Error(`qBittorrent login HTTP ${res.status}`);
  }
  const cookie = extractSidCookie(res);
  if (!cookie) {
    throw new Error('qBittorrent login succeeded without session cookie');
  }
  sidCookie = cookie;
  return sidCookie;
}

async function ensureSession(force = false) {
  if (!force && sidCookie) return sidCookie;
  if (force) sidCookie = '';
  if (!loginInFlight) {
    loginInFlight = performLogin().finally(() => {
      loginInFlight = null;
    });
  }
  return loginInFlight;
}

async function qbitGet(path) {
  const cookie = await ensureSession(false);
  let res = await fetch(`${ENDPOINTS.qbittorrent}${path}`, {
    headers: {
      Cookie: cookie,
      Origin: ENDPOINTS.qbittorrent,
      Referer: `${ENDPOINTS.qbittorrent}/`,
    },
    signal: AbortSignal.timeout(5000),
  });
  if (res.status === 403 || res.status === 401) {
    const freshCookie = await ensureSession(true);
    res = await fetch(`${ENDPOINTS.qbittorrent}${path}`, {
      headers: {
        Cookie: freshCookie,
        Origin: ENDPOINTS.qbittorrent,
        Referer: `${ENDPOINTS.qbittorrent}/`,
      },
      signal: AbortSignal.timeout(5000),
    });
  }
  if (!res.ok) {
    if (res.status === 403 || res.status === 401) {
      sidCookie = '';
    }
    throw new Error(`qBittorrent ${path} HTTP ${res.status}`);
  }
  return res.json();
}

export async function getQbittorrentData() {
  return cache.getOrFetch(
    'qbit:info',
    5000,
    async () => {
      const [torrents, transfer, seedingDisabled] = await Promise.all([
        qbitGet('/api/v2/torrents/info'),
        qbitGet('/api/v2/transfer/info'),
        cache.getOrFetch('qbit:seeding-policy', 60_000, async () => {
          const p = await qbitGet('/api/v2/app/preferences');
          if (typeof p?.max_ratio_enabled !== 'boolean' || typeof p?.max_seeding_time_enabled !== 'boolean') return null;
          return p.max_ratio_enabled && p.max_seeding_time_enabled &&
            p.max_ratio === 0 && p.max_seeding_time === 0 && p.max_ratio_act === 0;
        }).catch(() => null),
      ]);
      const list = Array.isArray(torrents) ? torrents : [];
      return {
        online: true,
        seedingDisabled,
        dlSpeedBps: (transfer?.dl_info_speed || 0) * 8,
        ulSpeedBps: (transfer?.up_info_speed || 0) * 8,
        dlSpeedBytes: transfer?.dl_info_speed || 0,
        ulSpeedBytes: transfer?.up_info_speed || 0,
        torrents: list.map((t) => {
          const cat = String(t.category || '').toLowerCase();
          const category = cat.includes('movie') ? 'movie' : cat.includes('tv') ? 'tv' : 'other';
          const eta = typeof t.eta === 'number' && t.eta >= 0 && t.eta < 8640000 ? t.eta : null;
          return {
            id: t.hash,
            title: t.name,
            category,
            progressPct: Math.round((t.progress || 0) * 1000) / 10,
            sizeBytes: t.total_size || t.size || 0,
            remainingBytes: t.amount_left || 0,
            dlSpeedBps: (t.dlspeed || 0) * 8,
            ulSpeedBps: (t.upspeed || 0) * 8,
            dlSpeedBytes: t.dlspeed || 0,
            etaSec: eta,
            seeds: t.num_seeds || 0,
            peers: t.num_leechs || 0,
            state: t.state || 'unknown',
            addedOn: t.added_on ? new Date(t.added_on * 1000).toISOString() : new Date().toISOString(),
            completionOn: t.completion_on > 0 ? new Date(t.completion_on * 1000).toISOString() : null,
          };
        }),
      };
    },
    { staleMaxMs: 15000 }
  );
}
