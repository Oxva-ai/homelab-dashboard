import { cache } from '../cache.mjs';
import { ENDPOINTS, getSecrets } from '../config.mjs';

export function getRequestStatusLabel(status) {
  switch (status) {
    case 1:
      return 'Pending';
    case 2:
      return 'Approved';
    case 3:
      return 'Declined';
    case 4:
      return 'Failed';
    case 5:
      return 'Completed';
    default:
      return 'Requested';
  }
}

export function getMediaStatusLabel(status) {
  switch (status) {
    case 5:
      return 'Available';
    case 4:
      return 'Partial';
    case 3:
      return 'Processing';
    case 2:
      return 'Pending';
    default:
      return 'Unknown';
  }
}

async function seerrFetch(reqPath, { method = 'GET', parseResponse = true } = {}) {
  const { seerrKey } = getSecrets();
  const res = await fetch(`${ENDPOINTS.seerr}/api/v1${reqPath}`, {
    method,
    headers: { 'X-Api-Key': seerrKey },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`Seerr ${reqPath} HTTP ${res.status}`);
  if (!parseResponse) {
    await res.body?.cancel();
    return;
  }
  return res.json();
}

async function resolveTmdbTitle(mediaType, tmdbId) {
  if (!tmdbId) return { title: 'Requested Title', year: null };
  const key = `seerr:tmdb:${mediaType}:${tmdbId}`;
  return cache
    .getOrFetch(
      key,
      24 * 60 * 60 * 1000,
      async () => {
        const ep = mediaType === 'tv' ? `/tv/${tmdbId}` : `/movie/${tmdbId}`;
        const d = await seerrFetch(ep);
        const title = d.title || d.name || `TMDB #${tmdbId}`;
        const dateStr = d.releaseDate || d.firstAirDate || '';
        const year = dateStr ? Number(dateStr.slice(0, 4)) || null : null;
        return { title, year };
      },
      { staleMaxMs: 7 * 24 * 60 * 60 * 1000 }
    )
    .catch(() => ({ title: `TMDB #${tmdbId}`, year: null }));
}

export async function getSeerrData() {
  return cache.getOrFetch('seerr:summary', 12000, async () => {
    const [counts, reqsRaw] = await Promise.all([
      seerrFetch('/request/count'),
      seerrFetch('/request?take=30&sort=added'),
    ]);
    const list = Array.isArray(reqsRaw?.results) ? reqsRaw.results : [];
    const requests = await Promise.all(
      list.map(async (r) => {
        const mediaType = r.type === 'tv' ? 'tv' : 'movie';
        const tmdbId = typeof r.media?.tmdbId === 'number' ? r.media.tmdbId : null;
        const tvdbId = typeof r.media?.tvdbId === 'number' ? r.media.tvdbId : null;
        const info = await resolveTmdbTitle(mediaType, tmdbId);
        return {
          id: r.id,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
          mediaType,
          tmdbId,
          tvdbId,
          jellyfinMediaId: r.media?.jellyfinMediaId || null,
          externalServiceId: r.media?.externalServiceId ?? null,
          requestStatus: r.status,
          requestStatusLabel: getRequestStatusLabel(r.status),
          mediaStatus: r.media?.status ?? null,
          mediaStatusLabel: getMediaStatusLabel(r.media?.status),
          rawTitle: info.title,
          year: info.year,
          title: info.year ? `${info.title} (${info.year})` : info.title,
          requestedBy:
            r.requestedBy?.jellyfinUsername ||
            r.requestedBy?.username ||
            r.modifiedBy?.jellyfinUsername ||
            r.modifiedBy?.username ||
            'User',
        };
      })
    );
    return {
      online: true,
      counts: {
        total: counts?.total || 0,
        pending: counts?.pending || 0,
        approved: counts?.approved || 0,
        processing: counts?.processing || 0,
        available: counts?.available || 0,
      },
      requests,
    };
  });
}

export async function triggerRecentScan() {
  try {
    await seerrFetch('/settings/jobs/jellyfin-recently-added-scan/run', {
      method: 'POST',
      parseResponse: false,
    });
    cache.invalidate('seerr:summary');
    return true;
  } catch {
    return false;
  }
}
