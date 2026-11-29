import { cache } from '../cache.mjs';
import { ENDPOINTS, getSecrets } from '../config.mjs';

async function fetchJson(url, headers = {}, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function getCloudData() {
  return cache.getOrFetch('cloud-services', 30_000, async () => {
    const { immichKey, syncthingKey, bazarrKey } = getSecrets();

    const [immichStats, stConns, stDevs, bazBadges] = await Promise.all([
      immichKey
        ? fetchJson(`${ENDPOINTS.immich}/api/server/statistics`, { 'x-api-key': immichKey })
        : Promise.resolve(null),
      syncthingKey
        ? fetchJson(`${ENDPOINTS.syncthing}/rest/system/connections`, { 'X-API-Key': syncthingKey })
        : Promise.resolve(null),
      syncthingKey
        ? fetchJson(`${ENDPOINTS.syncthing}/rest/config/devices`, { 'X-API-Key': syncthingKey })
        : Promise.resolve(null),
      bazarrKey
        ? fetchJson(`${ENDPOINTS.bazarr}/api/badges`, { 'X-API-KEY': bazarrKey })
        : Promise.resolve(null),
    ]);

    const immich = immichStats
      ? {
          online: true,
          photos: Number(immichStats.photos ?? 0),
          videos: Number(immichStats.videos ?? 0),
          usageBytes: Number(immichStats.usage ?? 0),
        }
      : { online: false, photos: null, videos: null, usageBytes: null };

    let syncthing = { online: false, connectedPeers: null, totalPeers: null };
    if (stConns?.connections) {
      const entries = Object.values(stConns.connections);
      const totalPeers = Array.isArray(stDevs) ? Math.max(stDevs.length - 1, entries.length) : entries.length;
      const connectedPeers = entries.filter((c) => c && c.connected).length;
      syncthing = { online: true, connectedPeers, totalPeers };
    }

    const bazarr = bazBadges
      ? {
          online: true,
          missingMovies: Number(bazBadges.movies ?? 0),
          missingEpisodes: Number(bazBadges.episodes ?? 0),
        }
      : { online: false, missingMovies: null, missingEpisodes: null };

    return { immich, syncthing, bazarr };
  });
}
