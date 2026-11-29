import { cache } from '../cache.mjs';
import { ENDPOINTS, PUBLIC_URLS, getSecrets } from '../config.mjs';

function authHeaders() {
  const { jellyfinKey } = getSecrets();
  return {
    Authorization: `MediaBrowser Token="${jellyfinKey}"`,
  };
}

async function jfFetch(reqPath, { method = 'GET', body } = {}) {
  const headers = { ...authHeaders() };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${ENDPOINTS.jellyfin}${reqPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) {
    throw new Error(`Jellyfin ${reqPath} HTTP ${res.status}`);
  }
  const ct = res.headers.get('content-type') || '';
  if (res.status === 204 || !ct.includes('json')) return null;
  return res.json();
}

export function normalizeVideoCodec(raw) {
  const s = String(raw || '').toLowerCase();
  if (!s) return null;
  if (s.includes('264') || s === 'avc') return 'H.264';
  if (s.includes('hevc') || s.includes('265')) return 'HEVC';
  if (s.includes('av1')) return 'AV1';
  if (s.includes('vp9')) return 'VP9';
  if (s.includes('mpeg4')) return 'MPEG4';
  if (s.includes('mpeg2')) return 'MPEG2';
  return s.toUpperCase();
}

function detectResolutionFromStream(videoStream, filePath) {
  const w = videoStream?.Width || 0;
  const h = videoStream?.Height || 0;
  if (w >= 3800 || h >= 2100) return '4K';
  if (w >= 1900 || h >= 1000) return '1080p';
  if (w >= 1200 || h >= 700) return '720p';
  if (w > 0) return 'SD';
  const p = String(filePath || '');
  if (/2160p|4k|uhd/i.test(p)) return '4K';
  if (/1080p/i.test(p)) return '1080p';
  if (/720p/i.test(p)) return '720p';
  return null;
}

export function extractMediaSpecs(item) {
  const ms = item?.MediaSources?.[0] || null;
  const streams = Array.isArray(ms?.MediaStreams) ? ms.MediaStreams : [];
  const v = streams.find((s) => s?.Type === 'Video') || null;
  const a = streams.find((s) => s?.Type === 'Audio') || null;

  const resolution = detectResolutionFromStream(v, item?.Path);
  const videoCodec = normalizeVideoCodec(v?.Codec);
  const bitDepth = typeof v?.BitDepth === 'number' ? v.BitDepth : null;
  const rangeType = String(v?.VideoRangeType || v?.VideoRange || '').trim();
  const hdr = rangeType && rangeType.toUpperCase() !== 'SDR' ? rangeType : null;
  const audioCodec = a?.Codec ? String(a.Codec).toUpperCase() : null;
  const fileSizeBytes = typeof ms?.Size === 'number' && ms.Size > 0 ? ms.Size : null;
  const hwTranscodeFriendly =
    videoCodec !== null ? videoCodec === 'H.264' && (bitDepth ?? 8) <= 8 : null;

  return {
    resolution,
    videoCodec,
    bitDepth,
    hdr,
    audioCodec,
    fileSizeBytes,
    hwTranscodeFriendly,
  };
}

export function normalizeTitle(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/['’`:.,!?&-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function getRecentMedia() {
  return cache.getOrFetch('jellyfin:recent', 35000, async () => {
    const data = await jfFetch(
      '/Items?Recursive=true&IncludeItemTypes=Movie,Episode&SortBy=DateCreated&SortOrder=Descending&Limit=12&Fields=Overview,ProductionYear,CommunityRating,RunTimeTicks,Genres,DateCreated,MediaSources,Path,SeriesName,SeriesId,ParentIndexNumber,IndexNumber'
    );
    const items = Array.isArray(data?.Items) ? data.Items : [];
    return items.map((item) => {
      const hasPrimary = Boolean(item.ImageTags?.Primary);
      const imageId = hasPrimary ? item.Id : item.SeriesId || null;
      const posterUrl = imageId ? `/api/media/image/${imageId}?type=Primary` : null;
      const hasBackdrop = Array.isArray(item.BackdropImageTags) && item.BackdropImageTags.length > 0;
      const backdropUrl = hasBackdrop
        ? `/api/media/image/${item.Id}?type=Backdrop`
        : item.ImageTags?.Thumb
          ? `/api/media/image/${item.Id}?type=Thumb`
          : null;

      let title = item.Name || 'Untitled';
      if (item.Type === 'Episode' && item.SeriesName) {
        const s = String(item.ParentIndexNumber || 0).padStart(2, '0');
        const e = String(item.IndexNumber || 0).padStart(2, '0');
        title = `${item.SeriesName} · S${s}E${e}`;
      }

      const specs = extractMediaSpecs(item);
      return {
        id: item.Id,
        title,
        type: item.Type === 'Episode' ? 'Episode' : item.Type === 'Series' ? 'Series' : 'Movie',
        year: typeof item.ProductionYear === 'number' ? item.ProductionYear : null,
        rating:
          typeof item.CommunityRating === 'number' ? Math.round(item.CommunityRating * 10) / 10 : null,
        runtimeMin: item.RunTimeTicks ? Math.round(item.RunTimeTicks / 600000000) : null,
        genres: Array.isArray(item.Genres) ? item.Genres.slice(0, 3) : [],
        ...specs,
        dateAdded: item.DateCreated || new Date().toISOString(),
        posterUrl,
        backdropUrl,
        watchUrl: `${PUBLIC_URLS.jellyfin}/web/index.html#!/details?id=${item.Id}`,
      };
    });
  });
}

export async function getLibraryIndex() {
  return cache.getOrFetch('jellyfin:libraryIndex', 30000, async () => {
    const [itemsRaw, countsRaw, encRaw] = await Promise.allSettled([
      jfFetch(
        '/Items?Recursive=true&IncludeItemTypes=Movie,Series,Episode&Fields=ProviderIds,MediaSources,Path,DateCreated,ProductionYear,SeriesName,SeriesId,ParentIndexNumber,IndexNumber'
      ),
      jfFetch('/Items/Counts'),
      jfFetch('/System/Configuration/Encoding'),
    ]);

    if (itemsRaw.status === 'rejected') {
      throw itemsRaw.reason;
    }

    const items = Array.isArray(itemsRaw.value?.Items) ? itemsRaw.value.Items : [];
    const counts = countsRaw.status === 'fulfilled' ? countsRaw.value : null;
    const encoding = encRaw.status === 'fulfilled' ? encRaw.value : null;

    const moviesByTmdb = new Map();
    const moviesByTitleYear = new Map();
    const seriesByTvdb = new Map();
    const seriesByTmdb = new Map();
    const seriesByTitle = new Map();
    const byPath = new Map();
    const episodeCountBySeriesId = new Map();
    const searchableItems = [];

    const byResolution = {};
    const byCodec = {};
    let totalSizeBytes = 0;
    let hwFriendlyCount = 0;
    let swTranscodeCount = 0;

    for (const item of items) {
      const itemPath = item.Path ? String(item.Path) : null;
      const tmdbId = item.ProviderIds?.Tmdb ? Number(item.ProviderIds.Tmdb) : null;
      const tvdbId = item.ProviderIds?.Tvdb ? Number(item.ProviderIds.Tvdb) : null;
      const specs = item.Type !== 'Series' ? extractMediaSpecs(item) : null;
      const posterId = item.ImageTags?.Primary ? item.Id : item.SeriesId || null;

      const entry = {
        id: item.Id,
        name: item.Name,
        type: item.Type,
        year: typeof item.ProductionYear === 'number' ? item.ProductionYear : null,
        tmdbId,
        tvdbId,
        path: itemPath,
        dateCreated: item.DateCreated || null,
        posterUrl: posterId ? `/api/media/image/${posterId}?type=Primary` : null,
        watchUrl: `${PUBLIC_URLS.jellyfin}/web/index.html#!/details?id=${item.Id}`,
        specs,
      };
      if (item.Type === 'Movie' || item.Type === 'Episode') {
        const streams = item.MediaSources?.[0]?.MediaStreams || item.MediaStreams;
        const subtitles = Array.isArray(streams)
          ? streams.filter((stream) => stream.Type === 'Subtitle').map((stream) => ({
              language: stream.Language || null,
              codec: stream.Codec || null,
              external: Boolean(stream.IsExternal),
            }))
          : null;
        searchableItems.push({
          id: entry.id,
          title: entry.name || 'Untitled',
          type: entry.type,
          year: entry.year,
          series: item.SeriesName || null,
          season: item.ParentIndexNumber ?? null,
          episode: item.IndexNumber ?? null,
          watchUrl: entry.watchUrl,
          videoCodec: specs?.videoCodec ?? null,
          audioCodec: specs?.audioCodec ?? null,
          resolution: specs?.resolution ?? null,
          bitDepth: specs?.bitDepth ?? null,
          hdr: specs?.hdr ?? null,
          sizeBytes: specs?.fileSizeBytes ?? null,
          subtitles,
        });
      }

      if (itemPath) {
        byPath.set(itemPath, entry);
      }

      if (item.Type === 'Movie') {
        if (tmdbId) moviesByTmdb.set(tmdbId, entry);
        if (item.Name) {
          moviesByTitleYear.set(
            `${normalizeTitle(item.Name)}:${entry.year || ''}`,
            entry
          );
        }
      } else if (item.Type === 'Series') {
        if (tvdbId) seriesByTvdb.set(tvdbId, entry);
        if (tmdbId) seriesByTmdb.set(tmdbId, entry);
        if (item.Name) seriesByTitle.set(normalizeTitle(item.Name), entry);
      } else if (item.Type === 'Episode' && item.SeriesId) {
        episodeCountBySeriesId.set(
          item.SeriesId,
          (episodeCountBySeriesId.get(item.SeriesId) || 0) + 1
        );
      }

      if (specs) {
        if (specs.fileSizeBytes) totalSizeBytes += specs.fileSizeBytes;
        if (specs.resolution) {
          byResolution[specs.resolution] = (byResolution[specs.resolution] || 0) + 1;
        }
        if (specs.videoCodec) {
          byCodec[specs.videoCodec] = (byCodec[specs.videoCodec] || 0) + 1;
        }
        if (specs.hwTranscodeFriendly === true) hwFriendlyCount += 1;
        else if (specs.hwTranscodeFriendly === false) swTranscodeCount += 1;
      }
    }

    return {
      online: true,
      counts: {
        movies: counts?.MovieCount ?? moviesByTmdb.size,
        series: counts?.SeriesCount ?? seriesByTitle.size,
        episodes: counts?.EpisodeCount ?? items.filter((i) => i.Type === 'Episode').length,
      },
      encoding: {
        hwDecodeCodecs: Array.isArray(encoding?.HardwareDecodingCodecs)
          ? encoding.HardwareDecodingCodecs
          : ['h264'],
        hwEncodeEnabled:
          typeof encoding?.EnableHardwareEncoding === 'boolean'
            ? encoding.EnableHardwareEncoding
            : true,
      },
      stats: {
        totalSizeBytes,
        byResolution,
        byCodec,
        hwFriendlyCount,
        swTranscodeCount,
      },
      moviesByTmdb,
      moviesByTitleYear,
      seriesByTvdb,
      seriesByTmdb,
      seriesByTitle,
      byPath,
      episodeCountBySeriesId,
      searchableItems: searchableItems.sort((a, b) =>
        (a.series || a.title || '').localeCompare(b.series || b.title || '') ||
        (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0) ||
        String(a.id).localeCompare(String(b.id))
      ),
    };
  });
}

export async function getPlayback() {
  return cache.getOrFetch('jellyfin:playback', 4000, async () => {
    const [countsRaw, sessionsRaw] = await Promise.all([
      jfFetch('/Items/Counts'),
      jfFetch('/Sessions'),
    ]);

    const rawList = Array.isArray(sessionsRaw) ? sessionsRaw : [];
    const sessions = rawList
      .filter((s) => s?.NowPlayingItem)
      .map((s) => {
        const item = s.NowPlayingItem;
        const posTicks = s.PlayState?.PositionTicks || 0;
        const runTicks = item.RunTimeTicks || 0;
        const positionSec = Math.floor(posTicks / 10000000);
        const durationSec = Math.floor(runTicks / 10000000);
        const remainingSec = Math.max(0, durationSec - positionSec);
        const progressPct =
          durationSec > 0 ? Math.min(100, Math.round((positionSec / durationSec) * 1000) / 10) : 0;

        let playMethod = 'DirectPlay';
        if (s.TranscodingInfo) {
          playMethod = s.TranscodingInfo.IsVideoDirect ? 'DirectStream' : 'Transcode';
        } else if (s.PlayState?.PlayMethod === 'Transcode') {
          playMethod = 'Transcode';
        } else if (s.PlayState?.PlayMethod === 'DirectStream') {
          playMethod = 'DirectStream';
        }

        const imageId = item.ImageTags?.Primary ? item.Id : item.SeriesId || null;
        let title = item.Name || 'Unknown';
        let subtitle = item.ProductionYear ? String(item.ProductionYear) : null;
        if (item.Type === 'Episode' && item.SeriesName) {
          title = item.SeriesName;
          const se = `S${String(item.ParentIndexNumber || 0).padStart(2, '0')}E${String(
            item.IndexNumber || 0
          ).padStart(2, '0')}`;
          subtitle = `${se} · ${item.Name}`;
        }

        const ti = s.TranscodingInfo || null;
        const isHardwareTranscode = Boolean(
          ti && !ti.IsVideoDirect && (ti.VideoDecoderIsHardware || ti.VideoEncoderIsHardware)
        );

        return {
          id: s.Id || item.Id,
          title,
          subtitle,
          user: s.UserName || 'User',
          device: s.DeviceName || 'Device',
          client: s.Client || 'Jellyfin',
          isPaused: Boolean(s.PlayState?.IsPaused),
          progressPct,
          positionSec,
          durationSec,
          remainingSec,
          playMethod,
          videoCodec:
            normalizeVideoCodec(
              ti?.VideoCodec || item.MediaStreams?.find((m) => m.Type === 'Video')?.Codec
            ) || null,
          isHardwareTranscode,
          hwAccelType: ti?.HardwareAccelerationType || null,
          transcodeReasons: Array.isArray(ti?.TranscodeReasons) ? ti.TranscodeReasons : [],
          transcodeFps: typeof ti?.Framerate === 'number' ? Math.round(ti.Framerate * 10) / 10 : null,
          transcodeBitrate: typeof ti?.Bitrate === 'number' ? ti.Bitrate : null,
          posterUrl: imageId ? `/api/media/image/${imageId}?type=Primary` : null,
        };
      });

    return {
      available: true,
      activeCount: sessions.length,
      activeHwTranscodes: sessions.filter((s) => s.isHardwareTranscode).length,
      counts: {
        movies: countsRaw?.MovieCount ?? null,
        series: countsRaw?.SeriesCount ?? null,
        episodes: countsRaw?.EpisodeCount ?? null,
      },
      sessions,
    };
  });
}

export async function fetchMediaImage(id, type = 'Primary', maxWidth = 400) {
  if (!/^[a-zA-Z0-9-]+$/.test(id)) {
    throw new Error('Invalid media ID');
  }
  const allowedTypes = new Set(['Primary', 'Backdrop', 'Thumb']);
  const safeType = allowedTypes.has(type) ? type : 'Primary';
  const width = Math.min(1600, Math.max(100, Number(maxWidth) || 400));

  const res = await fetch(
    `${ENDPOINTS.jellyfin}/Items/${id}/Images/${safeType}?maxWidth=${width}&quality=85`,
    {
      headers: authHeaders(),
      signal: AbortSignal.timeout(6000),
    }
  );
  if (!res.ok) {
    return { status: res.status, buffer: null, contentType: 'image/jpeg' };
  }
  const ab = await res.arrayBuffer();
  return {
    status: 200,
    buffer: Buffer.from(ab),
    contentType: res.headers.get('content-type') || 'image/jpeg',
  };
}

export async function notifyMediaUpdated(paths = [], updateType = 'Created') {
  const cleanPaths = paths.filter((p) => typeof p === 'string' && p.startsWith('/'));
  if (cleanPaths.length > 0) {
    try {
      await jfFetch('/Library/Media/Updated', {
        method: 'POST',
        body: {
          Updates: cleanPaths.map((Path) => ({ Path, UpdateType: updateType })),
        },
      });
      cache.invalidatePrefix('jellyfin:');
      return { mode: 'targeted', paths: cleanPaths };
    } catch {
      // Fallback to library refresh below
    }
  }
  await jfFetch('/Library/Refresh', { method: 'POST' });
  cache.invalidatePrefix('jellyfin:');
  return { mode: 'refresh', paths: cleanPaths };
}

export async function triggerLibraryRefresh() {
  await jfFetch('/Library/Refresh', { method: 'POST' });
  cache.invalidatePrefix('jellyfin:');
  return { ok: true };
}
