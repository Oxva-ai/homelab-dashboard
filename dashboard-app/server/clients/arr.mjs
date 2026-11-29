import { cache } from '../cache.mjs';
import { ENDPOINTS, getSecrets } from '../config.mjs';

async function arrFetch(baseUrl, apiKey, reqPath) {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    headers: { 'X-Api-Key': apiKey },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`${baseUrl}${reqPath} HTTP ${res.status}`);
  return res.json();
}

export async function getArrData() {
  return cache.getOrFetch('arr:summary', 12000, async () => {
    const { radarrKey, sonarrKey, prowlarrKey } = getSecrets();
    const nowIso = new Date().toISOString();
    const radarrCalEnd = new Date(Date.now() + 90 * 86400_000).toISOString();
    const sonarrCalEnd = new Date(Date.now() + 30 * 86400_000).toISOString();

    const [
      radMovies,
      radProfiles,
      radQueue,
      radHistory,
      radCalendar,
      radHealth,
      sonSeries,
      sonProfiles,
      sonQueue,
      sonHistory,
      sonCalendar,
      sonMissing,
      sonHealth,
      prowStats,
      prowHealth,
    ] = await Promise.allSettled([
      arrFetch(ENDPOINTS.radarr, radarrKey, '/api/v3/movie'),
      arrFetch(ENDPOINTS.radarr, radarrKey, '/api/v3/qualityprofile'),
      arrFetch(ENDPOINTS.radarr, radarrKey, '/api/v3/queue?includeMovie=true'),
      arrFetch(
        ENDPOINTS.radarr,
        radarrKey,
        '/api/v3/history?pageSize=40&sortKey=date&sortDirection=descending&includeMovie=true'
      ),
      arrFetch(
        ENDPOINTS.radarr,
        radarrKey,
        `/api/v3/calendar?start=${encodeURIComponent(nowIso)}&end=${encodeURIComponent(radarrCalEnd)}`
      ),
      arrFetch(ENDPOINTS.radarr, radarrKey, '/api/v3/health'),
      arrFetch(ENDPOINTS.sonarr, sonarrKey, '/api/v3/series'),
      arrFetch(ENDPOINTS.sonarr, sonarrKey, '/api/v3/qualityprofile'),
      arrFetch(ENDPOINTS.sonarr, sonarrKey, '/api/v3/queue?includeSeries=true&includeEpisode=true'),
      arrFetch(
        ENDPOINTS.sonarr,
        sonarrKey,
        '/api/v3/history?pageSize=40&sortKey=date&sortDirection=descending&includeSeries=true&includeEpisode=true'
      ),
      arrFetch(
        ENDPOINTS.sonarr,
        sonarrKey,
        `/api/v3/calendar?start=${encodeURIComponent(nowIso)}&end=${encodeURIComponent(sonarrCalEnd)}&includeSeries=true`
      ),
      arrFetch(
        ENDPOINTS.sonarr,
        sonarrKey,
        '/api/v3/wanted/missing?pageSize=25&sortKey=airDateUtc&sortDirection=descending&includeSeries=true'
      ),
      arrFetch(ENDPOINTS.sonarr, sonarrKey, '/api/v3/health'),
      arrFetch(ENDPOINTS.prowlarr, prowlarrKey, '/api/v1/indexerstats'),
      arrFetch(ENDPOINTS.prowlarr, prowlarrKey, '/api/v1/health'),
    ]);

    const movies = radMovies.status === 'fulfilled' && Array.isArray(radMovies.value) ? radMovies.value : [];
    const series = sonSeries.status === 'fulfilled' && Array.isArray(sonSeries.value) ? sonSeries.value : [];
    const rProfiles =
      radProfiles.status === 'fulfilled' && Array.isArray(radProfiles.value) ? radProfiles.value : [];
    const sProfiles =
      sonProfiles.status === 'fulfilled' && Array.isArray(sonProfiles.value) ? sonProfiles.value : [];

    // Fetch episode files for tracked series that actually have files on disk (max 10 series)
    const seriesWithFiles = series
      .filter((s) => (s?.statistics?.episodeFileCount || 0) > 0)
      .slice(0, 10);
    const episodeFileResults = await Promise.allSettled(
      seriesWithFiles.map((s) => arrFetch(ENDPOINTS.sonarr, sonarrKey, `/api/v3/episodefile?seriesId=${s.id}`))
    );
    const sonarrEpisodeFiles = [];
    for (let i = 0; i < seriesWithFiles.length; i++) {
      const r = episodeFileResults[i];
      if (r.status === 'fulfilled' && Array.isArray(r.value)) {
        for (const ef of r.value) {
          sonarrEpisodeFiles.push({ ...ef, seriesTitle: seriesWithFiles[i].title, tvdbId: seriesWithFiles[i].tvdbId });
        }
      }
    }

    const rQueue = radQueue.status === 'fulfilled' ? radQueue.value?.records || [] : [];
    const sQueue = sonQueue.status === 'fulfilled' ? sonQueue.value?.records || [] : [];
    const rHist = radHistory.status === 'fulfilled' ? radHistory.value?.records || [] : [];
    const sHist = sonHistory.status === 'fulfilled' ? sonHistory.value?.records || [] : [];
    const rCal = radCalendar.status === 'fulfilled' && Array.isArray(radCalendar.value) ? radCalendar.value : [];
    const sCal = sonCalendar.status === 'fulfilled' && Array.isArray(sonCalendar.value) ? sonCalendar.value : [];
    const sMiss = sonMissing.status === 'fulfilled' ? sonMissing.value?.records || [] : [];

    const health = [
      ...(radHealth.status === 'fulfilled' && Array.isArray(radHealth.value)
        ? radHealth.value.map((h) => ({ ...h, app: 'Radarr' }))
        : []),
      ...(sonHealth.status === 'fulfilled' && Array.isArray(sonHealth.value)
        ? sonHealth.value.map((h) => ({ ...h, app: 'Sonarr' }))
        : []),
      ...(prowHealth.status === 'fulfilled' && Array.isArray(prowHealth.value)
        ? prowHealth.value.map((h) => ({ ...h, app: 'Prowlarr' }))
        : []),
    ];

    const indexers = prowStats.status === 'fulfilled' ? prowStats.value?.indexers || [] : [];
    const prowSummary = indexers.reduce(
      (acc, idx) => {
        acc.queries += idx.numberOfQueries || 0;
        acc.grabs += idx.numberOfGrabs || 0;
        acc.failed += (idx.numberOfFailedQueries || 0) + (idx.numberOfFailedGrabs || 0);
        return acc;
      },
      { queries: 0, grabs: 0, failed: 0, count: indexers.length }
    );

    return {
      radarr: {
        online: radMovies.status === 'fulfilled',
        total: movies.length,
        have: movies.filter((m) => m.hasFile).length,
        missing: movies.filter((m) => m.monitored && !m.hasFile).length,
        movies,
        profiles: Object.fromEntries(rProfiles.map((p) => [p.id, p.name])),
        calendar: rCal,
        queue: rQueue,
        history: rHist,
      },
      sonarr: {
        online: sonSeries.status === 'fulfilled',
        total: series.length,
        series,
        episodeFiles: sonarrEpisodeFiles,
        profiles: Object.fromEntries(sProfiles.map((p) => [p.id, p.name])),
        calendar: sCal,
        missingEpisodes: sMiss,
        queue: sQueue,
        history: sHist,
      },
      prowlarr: {
        online: prowStats.status === 'fulfilled',
        ...prowSummary,
      },
      health,
    };
  });
}
