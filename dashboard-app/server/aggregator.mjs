import { PUBLIC_URLS } from './config.mjs';
import { getRecentWebhookEvents, insertWebhookEvent } from './db.mjs';
import { normalizeTitle } from './clients/jellyfin.mjs';

export function recordWebhookEvent(evt) {
  insertWebhookEvent(evt);
}

export function getPersistedWebhookEvents(limit = 100) {
  return getRecentWebhookEvents(limit);
}

function mapSeerrStatus(req) {
  if (req.requestStatus === 3) return { category: 'failure', status: 'Declined', severity: 'error' };
  if (req.requestStatus === 4) return { category: 'failure', status: 'Failed', severity: 'error' };
  if (req.requestStatus === 1) return { category: 'request', status: 'Pending Approval', severity: 'warning' };
  if (req.mediaStatus === 5) return { category: 'import', status: 'Available', severity: 'success' };
  if (req.mediaStatus === 4) return { category: 'import', status: 'Partial', severity: 'info' };
  return { category: 'request', status: 'Approved', severity: 'info' };
}

function mapArrHistoryEvent(app, rec) {
  const ev = String(rec.eventType || '');
  const title =
    app === 'Radarr'
      ? rec.movie?.title
        ? `${rec.movie.title}${rec.movie.year ? ` (${rec.movie.year})` : ''}`
        : rec.sourceTitle || 'Movie Event'
      : rec.series?.title
        ? `${rec.series.title}${
            rec.episode
              ? ` · S${String(rec.episode.seasonNumber || 0).padStart(2, '0')}E${String(
                  rec.episode.episodeNumber || 0
                ).padStart(2, '0')}`
              : ''
          }`
        : rec.sourceTitle || 'Series Event';

  const quality = rec.quality?.quality?.name || '';
  const href = app === 'Radarr' ? PUBLIC_URLS.radarr : PUBLIC_URLS.sonarr;
  const tmdbId = app === 'Radarr' ? rec.movie?.tmdbId ?? null : rec.series?.tmdbId ?? null;
  const tvdbId = app === 'Sonarr' ? rec.series?.tvdbId ?? null : null;

  if (ev === 'downloadFolderImported' || ev === 'movieFileImported' || ev === 'episodeFileImported') {
    return {
      id: `${app.toLowerCase()}:hist:${rec.id}`,
      timestamp: rec.date,
      category: 'import',
      source: app,
      title,
      detail: `${quality ? `${quality} · ` : ''}Imported into library folder`,
      status: 'Imported',
      severity: 'success',
      href,
      tmdbId,
      tvdbId,
    };
  }
  if (ev === 'grabbed') {
    const indexer = rec.data?.indexer || 'Indexer';
    return {
      id: `${app.toLowerCase()}:hist:${rec.id}`,
      timestamp: rec.date,
      category: 'download',
      source: app,
      title,
      detail: `${quality ? `${quality} · ` : ''}Grabbed via ${indexer}`,
      status: 'Grabbed',
      severity: 'info',
      href,
      tmdbId,
      tvdbId,
    };
  }
  if (ev === 'downloadFailed' || ev === 'downloadIgnored') {
    return {
      id: `${app.toLowerCase()}:hist:${rec.id}`,
      timestamp: rec.date,
      category: 'failure',
      source: app,
      title,
      detail: rec.data?.message || rec.sourceTitle || 'Download failed',
      status: 'Failed',
      severity: 'error',
      href,
      tmdbId,
      tvdbId,
    };
  }
  return {
    id: `${app.toLowerCase()}:hist:${rec.id}`,
    timestamp: rec.date,
    category: ev.toLowerCase().includes('delete') ? 'failure' : 'import',
    source: app,
    title,
    detail: rec.sourceTitle || ev,
    status: ev || 'Event',
    severity: ev.toLowerCase().includes('delete') ? 'warning' : 'info',
    href,
    tmdbId,
    tvdbId,
  };
}

function dedupeActivityList(items) {
  const sorted = [...items].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );
  const seenIds = new Set();
  const kept = [];

  for (const it of sorted) {
    if (seenIds.has(it.id)) continue;
    seenIds.add(it.id);

    const itTs = Date.parse(it.timestamp) || 0;
    const normTitle = normalizeTitle(it.title.replace(/\(\d{4}\)/g, ''));
    const isDuplicateNearby = kept.some((existing) => {
      if (existing.category !== it.category) return false;
      const exTs = Date.parse(existing.timestamp) || 0;
      if (Math.abs(exTs - itTs) > 120_000) return false;
      const exNorm = normalizeTitle(existing.title.replace(/\(\d{4}\)/g, ''));
      if (existing.tmdbId && it.tmdbId && existing.tmdbId === it.tmdbId) return true;
      return exNorm === normTitle && existing.source === it.source;
    });

    if (!isDuplicateNearby) {
      kept.push(it);
    }
  }

  return kept.map(({ tmdbId: _t, tvdbId: _v, ...pub }) => pub);
}

export function buildUnifiedActivity({ seerr, arr, qbit, webhooks = null }) {
  const items = [];
  const whList = Array.isArray(webhooks) ? webhooks : getRecentWebhookEvents(80);
  for (const w of whList) {
    items.push(w);
  }

  // Dedupe Seerr duplicate requests for the same tmdbId when keeping activity concise
  const seenSeerrTmdb = new Set();
  for (const r of seerr?.requests || []) {
    if (r.tmdbId) {
      const k = `${r.mediaType}:${r.tmdbId}:${r.requestStatus}`;
      if (seenSeerrTmdb.has(k)) continue;
      seenSeerrTmdb.add(k);
    }
    const st = mapSeerrStatus(r);
    items.push({
      id: `seerr:req:${r.id}`,
      timestamp: r.createdAt || new Date().toISOString(),
      category: st.category,
      source: 'Seerr',
      title: r.title,
      detail: `Requested by ${r.requestedBy} (${r.mediaType === 'tv' ? 'TV Series' : 'Movie'})`,
      status: st.status,
      severity: st.severity,
      href: PUBLIC_URLS.seerr,
      tmdbId: r.tmdbId ?? null,
      tvdbId: r.tvdbId ?? null,
    });
  }

  for (const rec of arr?.radarr?.history || []) {
    items.push(mapArrHistoryEvent('Radarr', rec));
  }
  for (const rec of arr?.sonarr?.history || []) {
    items.push(mapArrHistoryEvent('Sonarr', rec));
  }

  for (const app of ['Radarr', 'Sonarr']) {
    const qList = app === 'Radarr' ? arr?.radarr?.queue || [] : arr?.sonarr?.queue || [];
    for (const q of qList) {
      const isBad =
        q.trackedDownloadStatus === 'warning' ||
        q.trackedDownloadStatus === 'error' ||
        q.errorMessage;
      if (isBad) {
        items.push({
          id: `${app.toLowerCase()}:queue:${q.id}`,
          timestamp: q.added || new Date().toISOString(),
          category: 'failure',
          source: app,
          title: q.title || 'Queued Release',
          detail:
            q.errorMessage ||
            q.statusMessages?.[0]?.messages?.[0] ||
            q.trackedDownloadState ||
            'Needs attention',
          status: 'Blocked',
          severity: q.trackedDownloadStatus === 'error' ? 'error' : 'warning',
          href: app === 'Radarr' ? PUBLIC_URLS.radarr : PUBLIC_URLS.sonarr,
          tmdbId: q.movie?.tmdbId ?? null,
          tvdbId: q.series?.tvdbId ?? null,
        });
      }
    }
  }

  for (const t of qbit?.torrents || []) {
    const isActive = t.progressPct < 100 || String(t.state).includes('DL');
    if (isActive) {
      items.push({
        id: `qbit:${t.id}`,
        timestamp: t.addedOn || new Date().toISOString(),
        category: 'download',
        source: 'qBittorrent',
        title: t.title,
        detail: `${t.progressPct}% · ${t.seeds} seeds · category ${t.category}`,
        status: t.state === 'downloading' ? 'Downloading' : String(t.state),
        severity: 'info',
        href: PUBLIC_URLS.qbittorrent,
        tmdbId: null,
        tvdbId: null,
      });
    }
  }

  return dedupeActivityList(items).slice(0, 50);
}

function makeEmptyStage() {
  return { status: 'pending', at: null, detail: null };
}

function buildQualityMismatchNote(reported, specs) {
  if (!specs) return null;
  const notes = [];
  if (reported) {
    const repLower = reported.toLowerCase();
    if (repLower === 'unknown' || repLower === 'br-disk') {
      notes.push(
        `Radarr reports "${reported}" — probed stream is ${specs.resolution || 'video'} ${specs.videoCodec || ''}`.trim()
      );
    } else if (specs.resolution === '4K' && repLower.includes('1080')) {
      notes.push(`Radarr "${reported}" vs probed 4K stream`);
    } else if (specs.resolution === '1080p' && repLower.includes('2160')) {
      notes.push(`Radarr "${reported}" vs probed 1080p stream`);
    }
  }
  if (specs.hwTranscodeFriendly === false && specs.videoCodec) {
    notes.push(
      `${specs.videoCodec}${specs.bitDepth ? ` ${specs.bitDepth}-bit` : ''} uses software (CPU) transcoding`
    );
  }
  return notes.length ? notes.join(' · ') : null;
}

export function buildMediaPipeline({ seerr, arr, qbit, jellyfinIndex, webhooks = null }) {
  const groups = new Map();
  const whList = Array.isArray(webhooks) ? webhooks : getRecentWebhookEvents(100);

  function ensureGroup(key, init) {
    if (!groups.has(key)) {
      groups.set(key, {
        canonicalKey: key,
        mediaType: init.mediaType,
        title: init.title,
        year: init.year ?? null,
        tmdbId: init.tmdbId ?? null,
        tvdbId: init.tvdbId ?? null,
        radarrMovie: null,
        sonarrSeries: null,
        seerrRequests: [],
        arrHistory: [],
        queueItems: [],
        torrents: [],
        webhookHits: [],
      });
    }
    const g = groups.get(key);
    if (!g.year && init.year) g.year = init.year;
    if (!g.tmdbId && init.tmdbId) g.tmdbId = init.tmdbId;
    if (!g.tvdbId && init.tvdbId) g.tvdbId = init.tvdbId;
    if (init.title && init.title.length > g.title.length && !init.title.startsWith('TMDB #')) {
      g.title = init.title;
    }
    return g;
  }

  for (const m of arr?.radarr?.movies || []) {
    const key = m.tmdbId ? `movie:tmdb:${m.tmdbId}` : `movie:title:${normalizeTitle(m.title)}:${m.year || ''}`;
    const g = ensureGroup(key, {
      mediaType: 'movie',
      title: m.title,
      year: m.year,
      tmdbId: m.tmdbId,
    });
    g.radarrMovie = m;
  }

  for (const s of arr?.sonarr?.series || []) {
    const key = s.tvdbId ? `tv:tvdb:${s.tvdbId}` : `tv:title:${normalizeTitle(s.title)}`;
    const g = ensureGroup(key, {
      mediaType: 'tv',
      title: s.title,
      year: s.year,
      tmdbId: s.tmdbId ?? null,
      tvdbId: s.tvdbId,
    });
    g.sonarrSeries = s;
  }

  for (const r of seerr?.requests || []) {
    let key = null;
    if (r.mediaType === 'movie' && r.tmdbId) key = `movie:tmdb:${r.tmdbId}`;
    else if (r.mediaType === 'tv' && r.tvdbId) key = `tv:tvdb:${r.tvdbId}`;
    else {
      // Match existing group by tmdbId or title
      for (const [k, existing] of groups.entries()) {
        if (
          (r.tmdbId && existing.tmdbId === r.tmdbId) ||
          normalizeTitle(existing.title) === normalizeTitle(r.rawTitle || r.title)
        ) {
          key = k;
          break;
        }
      }
      if (!key) {
        key = `${r.mediaType}:tmdb:${r.tmdbId || normalizeTitle(r.title)}`;
      }
    }
    const g = ensureGroup(key, {
      mediaType: r.mediaType,
      title: r.rawTitle || r.title.replace(/\s*\(\d{4}\)$/, ''),
      year: r.year,
      tmdbId: r.tmdbId,
      tvdbId: r.tvdbId,
    });
    g.seerrRequests.push(r);
  }

  for (const rec of arr?.radarr?.history || []) {
    const tmdb = rec.movie?.tmdbId;
    const key = tmdb
      ? `movie:tmdb:${tmdb}`
      : `movie:title:${normalizeTitle(rec.movie?.title || rec.sourceTitle)}:${rec.movie?.year || ''}`;
    const g = groups.get(key);
    if (g) g.arrHistory.push({ app: 'Radarr', rec });
  }

  for (const rec of arr?.sonarr?.history || []) {
    const tvdb = rec.series?.tvdbId;
    const key = tvdb
      ? `tv:tvdb:${tvdb}`
      : `tv:title:${normalizeTitle(rec.series?.title || rec.sourceTitle)}`;
    const g = groups.get(key);
    if (g) g.arrHistory.push({ app: 'Sonarr', rec });
  }

  for (const [app, qList] of [
    ['Radarr', arr?.radarr?.queue || []],
    ['Sonarr', arr?.sonarr?.queue || []],
  ]) {
    for (const q of qList) {
      const tmdb = q.movie?.tmdbId;
      const tvdb = q.series?.tvdbId;
      let target = null;
      if (tmdb) target = groups.get(`movie:tmdb:${tmdb}`);
      if (!target && tvdb) target = groups.get(`tv:tvdb:${tvdb}`);
      if (target) target.queueItems.push({ app, q });
    }
  }

  for (const t of qbit?.torrents || []) {
    const normT = normalizeTitle(t.title);
    for (const g of groups.values()) {
      const normG = normalizeTitle(g.title);
      if (normG && normT.includes(normG)) {
        g.torrents.push(t);
        break;
      }
    }
  }

  for (const w of whList) {
    for (const g of groups.values()) {
      const hitTmdb = w.tmdbId && g.tmdbId && w.tmdbId === g.tmdbId;
      const hitTvdb = w.tvdbId && g.tvdbId && w.tvdbId === g.tvdbId;
      const hitName =
        normalizeTitle(w.title.replace(/\(\d{4}\)/g, '')) === normalizeTitle(g.title);
      if (hitTmdb || hitTvdb || hitName) {
        g.webhookHits.push(w);
        break;
      }
    }
  }

  const pipeline = [];
  for (const g of groups.values()) {
    // Match against Jellyfin actual library index
    let jfMatch = null;
    if (jellyfinIndex?.online) {
      if (g.mediaType === 'movie') {
        jfMatch =
          (g.tmdbId && jellyfinIndex.moviesByTmdb.get(g.tmdbId)) ||
          (g.radarrMovie?.movieFile?.path && jellyfinIndex.byPath.get(g.radarrMovie.movieFile.path)) ||
          jellyfinIndex.moviesByTitleYear.get(`${normalizeTitle(g.title)}:${g.year || ''}`) ||
          null;
      } else {
        jfMatch =
          (g.tvdbId && jellyfinIndex.seriesByTvdb.get(g.tvdbId)) ||
          (g.tmdbId && jellyfinIndex.seriesByTmdb.get(g.tmdbId)) ||
          jellyfinIndex.seriesByTitle.get(normalizeTitle(g.title)) ||
          null;
      }
    }

    const jellyfinVerified = Boolean(jfMatch);
    const hasArrFile =
      g.mediaType === 'movie'
        ? Boolean(g.radarrMovie?.hasFile)
        : Boolean((g.sonarrSeries?.statistics?.episodeFileCount || 0) > 0);

    // Stage 1: Requested
    const requested = makeEmptyStage();
    const sortedReqs = [...g.seerrRequests].sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
    );
    const bestReq =
      sortedReqs.find((r) => r.requestStatus !== 3 && r.requestStatus !== 4) || sortedReqs[0];
    if (bestReq) {
      requested.status =
        bestReq.requestStatus === 3 || bestReq.requestStatus === 4
          ? 'failed'
          : bestReq.requestStatus === 1
            ? 'active'
            : 'done';
      requested.at = bestReq.createdAt;
      const dupNote = sortedReqs.length > 1 ? ` (${sortedReqs.length} requests merged)` : '';
      requested.detail = `${bestReq.requestStatusLabel} by ${bestReq.requestedBy}${dupNote}`;
    } else if (g.radarrMovie || g.sonarrSeries) {
      requested.status = 'skipped';
      requested.at = g.radarrMovie?.added || g.sonarrSeries?.added || null;
      requested.detail = `Tracked directly in ${g.mediaType === 'movie' ? 'Radarr' : 'Sonarr'}`;
    }

    // Events chronologically built for expandable detail
    const rawEvents = [];
    for (const r of sortedReqs) {
      const st = mapSeerrStatus(r);
      rawEvents.push({
        id: `seerr:req:${r.id}`,
        timestamp: r.createdAt || new Date().toISOString(),
        category: st.category,
        source: 'Seerr',
        title: r.title,
        detail: `${r.requestStatusLabel} by ${r.requestedBy}`,
        status: st.status,
        severity: st.severity,
        href: PUBLIC_URLS.seerr,
        tmdbId: r.tmdbId ?? null,
        tvdbId: r.tvdbId ?? null,
      });
    }
    for (const { app, rec } of g.arrHistory) {
      rawEvents.push(mapArrHistoryEvent(app, rec));
    }
    for (const w of g.webhookHits) {
      rawEvents.push(w);
    }

    // Stage 2: Searched / Grabbed
    const searched = makeEmptyStage();
    const grabEvt = g.arrHistory.find((h) => h.rec.eventType === 'grabbed');
    if (grabEvt) {
      searched.status = 'done';
      searched.at = grabEvt.rec.date;
      searched.detail = grabEvt.rec.data?.indexer
        ? `Grabbed via ${grabEvt.rec.data.indexer}`
        : 'Release grabbed';
    } else if (hasArrFile || jellyfinVerified || g.queueItems.length > 0 || g.torrents.length > 0) {
      searched.status = 'done';
      searched.detail = 'Matched & sourced';
    } else if (bestReq?.requestStatus === 1) {
      searched.status = 'pending';
      searched.detail = 'Waiting approval';
    } else if (g.radarrMovie?.monitored || g.sonarrSeries?.monitored) {
      searched.status = 'active';
      searched.detail = 'Monitored for release';
    }

    // Stage 3: Downloaded
    const downloaded = makeEmptyStage();
    const activeTorrent =
      g.torrents.find((t) => t.progressPct < 100 || String(t.state).includes('DL')) ||
      g.torrents[0] ||
      null;
    const failedHist = g.arrHistory.find(
      (h) => h.rec.eventType === 'downloadFailed' || h.rec.eventType === 'downloadIgnored'
    );
    const badQueue = g.queueItems.find(
      ({ q }) => q.trackedDownloadStatus === 'warning' || q.trackedDownloadStatus === 'error' || q.errorMessage
    );

    let activeDownload = null;
    if (activeTorrent && activeTorrent.progressPct < 100) {
      downloaded.status = 'active';
      downloaded.at = activeTorrent.addedOn;
      downloaded.detail = `${activeTorrent.progressPct.toFixed(1)}% · ${activeTorrent.seeds} seeds`;
      activeDownload = {
        progressPct: activeTorrent.progressPct,
        dlSpeedBps: activeTorrent.dlSpeedBps,
        etaSec: activeTorrent.etaSec,
        state: activeTorrent.state,
      };
    } else if (g.queueItems.length > 0 && !badQueue) {
      const q0 = g.queueItems[0].q;
      const pct =
        q0.size > 0 ? Math.round(((q0.size - (q0.sizeleft || 0)) / q0.size) * 1000) / 10 : 0;
      downloaded.status = pct >= 100 ? 'done' : 'active';
      downloaded.at = q0.added || null;
      downloaded.detail = `${pct.toFixed(1)}% · ${q0.trackedDownloadState || q0.status || 'Queued'}`;
      activeDownload = {
        progressPct: pct,
        dlSpeedBps: 0,
        etaSec: null,
        state: q0.trackedDownloadState || q0.status || 'queued',
      };
    } else if (hasArrFile || jellyfinVerified || g.arrHistory.some((h) => h.rec.eventType?.includes('Imported'))) {
      downloaded.status = 'done';
      downloaded.at = activeTorrent?.completionOn || grabEvt?.rec.date || null;
      downloaded.detail = 'Download completed';
    } else if (failedHist && !hasArrFile) {
      downloaded.status = 'failed';
      downloaded.at = failedHist.rec.date;
      downloaded.detail = failedHist.rec.data?.message || 'Download failed';
    } else if (badQueue) {
      downloaded.status = 'failed';
      downloaded.at = badQueue.q.added || null;
      downloaded.detail = badQueue.q.errorMessage || badQueue.q.statusMessages?.[0]?.messages?.[0] || 'Queue error';
    }

    // Stage 4: Imported
    const imported = makeEmptyStage();
    const importEvt = g.arrHistory.find((h) =>
      ['downloadFolderImported', 'movieFileImported', 'episodeFileImported'].includes(h.rec.eventType)
    );
    if (hasArrFile || importEvt) {
      imported.status = 'done';
      imported.at = importEvt?.rec.date || g.radarrMovie?.movieFile?.dateAdded || null;
      imported.detail = g.mediaType === 'movie'
        ? g.radarrMovie?.movieFile?.relativePath || 'Imported to /data/media/movies'
        : `${g.sonarrSeries?.statistics?.episodeFileCount || 1} episode file(s) imported`;
    } else if (badQueue) {
      imported.status = 'failed';
      imported.at = badQueue.q.added || null;
      imported.detail = badQueue.q.statusMessages?.[0]?.messages?.[0] || badQueue.q.errorMessage || 'Import blocked';
    } else if (downloaded.status === 'active') {
      imported.status = 'pending';
      imported.detail = 'Waiting for download';
    }

    // Stage 5: Jellyfin Verified
    const jellyfin = makeEmptyStage();
    if (jellyfinVerified) {
      jellyfin.status = 'done';
      jellyfin.at = jfMatch.dateCreated || null;
      const epCount =
        g.mediaType === 'tv' ? jellyfinIndex.episodeCountBySeriesId.get(jfMatch.id) || 0 : null;
      jellyfin.detail =
        g.mediaType === 'tv'
          ? `Indexed in Jellyfin (${epCount} episodes)`
          : 'Verified playable in Jellyfin';
    } else if (hasArrFile) {
      jellyfin.status = jellyfinIndex?.online === false ? 'failed' : 'active';
      jellyfin.detail =
        jellyfinIndex?.online === false
          ? 'Jellyfin unreachable for verification'
          : 'File on disk — awaiting Jellyfin index';
    } else {
      jellyfin.status = 'pending';
      jellyfin.detail = 'Not in Jellyfin yet';
    }

    const reportedQuality = g.radarrMovie?.movieFile?.quality?.quality?.name || null;
    const specs = jfMatch?.specs || null;
    const quality = {
      reported: reportedQuality,
      resolution: specs?.resolution || null,
      videoCodec: specs?.videoCodec || null,
      bitDepth: specs?.bitDepth ?? null,
      hdr: specs?.hdr || null,
      audioCodec: specs?.audioCodec || null,
      fileSizeBytes: specs?.fileSizeBytes ?? g.radarrMovie?.movieFile?.size ?? null,
      hwTranscodeFriendly: specs?.hwTranscodeFriendly ?? null,
      mismatchNote: buildQualityMismatchNote(reportedQuality, specs),
    };

    const events = dedupeActivityList(rawEvents);
    const timestamps = [
      events[0]?.timestamp,
      jfMatch?.dateCreated,
      g.radarrMovie?.movieFile?.dateAdded,
      bestReq?.updatedAt,
      bestReq?.createdAt,
      g.radarrMovie?.added,
      g.sonarrSeries?.added,
    ]
      .filter(Boolean)
      .map((t) => Date.parse(t))
      .filter(Number.isFinite);
    const latestAt = timestamps.length
      ? new Date(Math.max(...timestamps)).toISOString()
      : new Date().toISOString();

    let overallState = 'missing';
    if (
      downloaded.status === 'failed' ||
      imported.status === 'failed' ||
      requested.status === 'failed'
    ) {
      overallState = 'failed';
    } else if (activeDownload) {
      overallState = 'downloading';
    } else if (jellyfinVerified) {
      overallState = 'available';
    } else if (hasArrFile) {
      overallState = 'importing';
    } else if (bestReq) {
      overallState = 'requested';
    }

    pipeline.push({
      canonicalKey: g.canonicalKey,
      mediaType: g.mediaType,
      title: g.title,
      year: g.year,
      tmdbId: g.tmdbId,
      tvdbId: g.tvdbId,
      posterUrl: jfMatch?.posterUrl || null,
      overallState,
      latestAt,
      stages: { requested, searched, downloaded, imported, jellyfin },
      jellyfinVerified,
      jellyfinId: jfMatch?.id || null,
      jellyfinWatchUrl: jfMatch?.watchUrl || null,
      arrUrl: g.radarrMovie ? PUBLIC_URLS.radarr : g.sonarrSeries ? PUBLIC_URLS.sonarr : null,
      seerrUrl: bestReq ? PUBLIC_URLS.seerr : null,
      quality,
      activeDownload,
      events: events.slice(0, 12),
    });
  }

  const priority = {
    failed: 0,
    downloading: 1,
    importing: 2,
    requested: 3,
    missing: 4,
    available: 5,
  };
  pipeline.sort((a, b) => {
    const pDiff = (priority[a.overallState] ?? 9) - (priority[b.overallState] ?? 9);
    if (pDiff !== 0) return pDiff;
    return Date.parse(b.latestAt) - Date.parse(a.latestAt);
  });

  return pipeline;
}

export function buildUpcomingAndMissing({ arr, seerr, jellyfinIndex, reconcileStatus }) {
  const now = Date.now();
  const upcoming = [];
  const seenUpcoming = new Set();

  for (const m of [...(arr?.radarr?.calendar || []), ...(arr?.radarr?.movies || [])]) {
    if (m.hasFile) continue;
    const candidates = [
      { type: 'digital', date: m.digitalRelease },
      { type: 'physical', date: m.physicalRelease },
      { type: 'inCinemas', date: m.inCinemas },
    ].filter((c) => c.date && Date.parse(c.date) >= now - 7 * 86400_000);
    if (!candidates.length) continue;
    candidates.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    const chosen = candidates[0];
    const id = `radarr:up:${m.id}`;
    if (seenUpcoming.has(id)) continue;
    seenUpcoming.add(id);
    upcoming.push({
      id,
      mediaType: 'movie',
      title: m.title,
      subtitle: m.status || null,
      year: m.year || null,
      releaseDate: chosen.date,
      releaseType: chosen.type,
      monitored: Boolean(m.monitored),
      hasFile: Boolean(m.hasFile),
      href: PUBLIC_URLS.radarr,
    });
  }

  for (const ep of arr?.sonarr?.calendar || []) {
    if (!ep.airDateUtc) continue;
    const id = `sonarr:up:${ep.id}`;
    if (seenUpcoming.has(id)) continue;
    seenUpcoming.add(id);
    upcoming.push({
      id,
      mediaType: 'tv',
      title: ep.series?.title || 'Episode',
      subtitle: `S${String(ep.seasonNumber || 0).padStart(2, '0')}E${String(
        ep.episodeNumber || 0
      ).padStart(2, '0')} · ${ep.title || ''}`,
      year: ep.series?.year || null,
      releaseDate: ep.airDateUtc,
      releaseType: 'airDate',
      monitored: Boolean(ep.monitored),
      hasFile: Boolean(ep.hasFile),
      href: PUBLIC_URLS.sonarr,
    });
  }
  upcoming.sort((a, b) => Date.parse(a.releaseDate) - Date.parse(b.releaseDate));

  const missing = [];
  const radProfiles = arr?.radarr?.profiles || {};
  for (const m of arr?.radarr?.movies || []) {
    if (m.monitored && !m.hasFile) {
      missing.push({
        id: `radarr:miss:${m.id}`,
        mediaType: 'movie',
        title: m.title,
        subtitle: m.status || null,
        year: m.year || null,
        monitored: true,
        status: m.status || 'announced',
        releaseDate: m.digitalRelease || m.inCinemas || null,
        qualityProfile: radProfiles[m.qualityProfileId] || null,
        href: PUBLIC_URLS.radarr,
      });
    }
  }

  const sonProfiles = arr?.sonarr?.profiles || {};
  for (const ep of arr?.sonarr?.missingEpisodes || []) {
    missing.push({
      id: `sonarr:miss:${ep.id}`,
      mediaType: 'tv',
      title: ep.series?.title || 'TV Series',
      subtitle: `S${String(ep.seasonNumber || 0).padStart(2, '0')}E${String(
        ep.episodeNumber || 0
      ).padStart(2, '0')} · ${ep.title || ''}`,
      year: ep.series?.year || null,
      monitored: Boolean(ep.monitored),
      status: 'missing',
      releaseDate: ep.airDateUtc || null,
      qualityProfile: ep.series?.qualityProfileId ? sonProfiles[ep.series.qualityProfileId] || null : null,
      href: PUBLIC_URLS.sonarr,
    });
  }

  const requests = (seerr?.requests || []).map((r) => {
    const verified = Boolean(
      jellyfinIndex?.online &&
        ((r.mediaType === 'movie' && r.tmdbId && jellyfinIndex.moviesByTmdb.has(r.tmdbId)) ||
          (r.mediaType === 'tv' && r.tvdbId && jellyfinIndex.seriesByTvdb.has(r.tvdbId)) ||
          (r.jellyfinMediaId && jellyfinIndex.byPath.size >= 0 && r.mediaStatus === 5))
    );
    return {
      id: r.id,
      mediaType: r.mediaType,
      title: r.rawTitle || r.title,
      year: r.year ?? null,
      tmdbId: r.tmdbId ?? null,
      requestStatus: r.requestStatus,
      requestStatusLabel: r.requestStatusLabel,
      mediaStatus: r.mediaStatus,
      mediaStatusLabel: r.mediaStatusLabel,
      jellyfinVerified: verified,
      requestedBy: r.requestedBy,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      href: PUBLIC_URLS.seerr,
    };
  });

  const libraryStats = {
    movies: jellyfinIndex?.counts?.movies ?? (arr?.radarr?.have || 0),
    series: jellyfinIndex?.counts?.series ?? (arr?.sonarr?.total || 0),
    episodes: jellyfinIndex?.counts?.episodes ?? 0,
    totalSizeBytes: jellyfinIndex?.stats?.totalSizeBytes ?? 0,
    byResolution: jellyfinIndex?.stats?.byResolution ?? {},
    byCodec: jellyfinIndex?.stats?.byCodec ?? {},
    hwFriendlyCount: jellyfinIndex?.stats?.hwFriendlyCount ?? 0,
    swTranscodeCount: jellyfinIndex?.stats?.swTranscodeCount ?? 0,
    missingMonitored: missing.length,
    upcomingCount: upcoming.length,
    pendingRequests: seerr?.counts?.pending || 0,
    syncDriftCount: reconcileStatus?.syncDriftCount || 0,
    lastReconcileAt: reconcileStatus?.lastReconcileAt || null,
    pendingSyncJobs: reconcileStatus?.pendingSyncJobs || 0,
  };

  return { upcoming, missing, requests, libraryStats };
}

export function buildAlerts({ system, network, arr, seerr, qbit, containers, reconcileStatus }) {
  const alerts = [];

  for (const c of containers || []) {
    if (c.state !== 'running' || c.rawHealth === 'unhealthy') {
      alerts.push({
        id: `docker:${c.name}`,
        severity: 'critical',
        title: `Container ${c.name} ${c.rawHealth === 'unhealthy' ? 'unhealthy' : c.state}`,
        detail: c.status || 'Inspect container logs in Dockge',
        actionLabel: 'Open Dockge',
        actionHref: PUBLIC_URLS.dockge,
      });
    } else if (c.restartCount > 0) {
      alerts.push({
        id: `docker:restart:${c.name}`,
        severity: 'warning',
        title: `Container ${c.name} restarted ${c.restartCount} time(s)`,
        detail: `Current status: ${c.status}`,
        actionLabel: 'Open Dockge',
        actionHref: PUBLIC_URLS.dockge,
      });
    }
  }

  if (network?.uptimeKuma?.available === false) {
    alerts.push({
      id: 'kuma:unreachable',
      severity: 'warning',
      title: 'Uptime Kuma telemetry unavailable',
      detail: 'Could not query Uptime Kuma status API.',
      actionLabel: 'Open Uptime Kuma',
      actionHref: PUBLIC_URLS.uptimeKuma,
    });
  } else {
    if ((network?.uptimeKuma?.down || 0) > 0) {
      alerts.push({
        id: 'kuma:down',
        severity: 'critical',
        title: `${network.uptimeKuma.down} service monitor(s) down`,
        detail: (network.uptimeKuma.downNames || []).join(', ') || 'Check Uptime Kuma',
        actionLabel: 'Open Uptime Kuma',
        actionHref: PUBLIC_URLS.uptimeKuma,
      });
    } else if ((network?.uptimeKuma?.degraded || 0) > 0) {
      alerts.push({
        id: 'kuma:degraded',
        severity: 'warning',
        title: `${network.uptimeKuma.degraded} service monitor(s) retrying`,
        detail: (network.uptimeKuma.downNames || []).join(', '),
        actionLabel: 'Open Uptime Kuma',
        actionHref: PUBLIC_URLS.uptimeKuma,
      });
    }
  }

  if (!network?.vpn?.connected) {
    alerts.push({
      id: 'vpn:disconnected',
      severity: 'critical',
      title: 'Gluetun NordVPN disconnected',
      detail: 'Public VPN IP could not be verified. Check qBittorrent/Gluetun stack.',
      actionLabel: 'Open Dockge',
      actionHref: PUBLIC_URLS.dockge,
    });
  } else if (network.vpn.country && !network.vpn.country.toLowerCase().includes('united kingdom')) {
    alerts.push({
      id: 'vpn:region',
      severity: 'warning',
      title: `VPN exit outside UK (${network.vpn.country})`,
      detail: 'Expected United Kingdom NordVPN WireGuard endpoint.',
      actionLabel: 'Open Dockge',
      actionHref: PUBLIC_URLS.dockge,
    });
  }

  if (qbit === null) {
    alerts.push({
      id: 'qbit:unreachable',
      severity: 'warning',
      title: 'qBittorrent API unreachable',
      detail: 'Torrent queue & transfer speed telemetry unavailable.',
      actionLabel: 'Open qBittorrent',
      actionHref: PUBLIC_URLS.qbittorrent,
    });
  }

  if (system?.telemetryStatus?.available === false) {
    alerts.push({
      id: 'glances:stale',
      severity: 'warning',
      title: 'Host telemetry (Glances) unavailable or stale',
      detail: system.telemetryStatus.lastSampleAt
        ? `Last sample ${system.telemetryStatus.staleSec}s ago.`
        : 'No Glances samples collected yet.',
      actionLabel: 'Open Glances',
      actionHref: PUBLIC_URLS.glances,
    });
  }

  if ((reconcileStatus?.syncDriftCount || 0) > 0) {
    alerts.push({
      id: 'media:drift',
      severity: 'warning',
      title: `${reconcileStatus.syncDriftCount} imported media item(s) missing in Jellyfin`,
      detail: 'Auto-reconciler queued targeted library sync.',
      actionLabel: 'Open Jellyfin',
      actionHref: PUBLIC_URLS.jellyfin,
    });
  }

  for (const h of arr?.health || []) {
    alerts.push({
      id: `arr:health:${h.app}:${h.source || h.message}`,
      severity: h.type === 'error' ? 'critical' : 'warning',
      title: `${h.app}: ${h.message}`,
      detail: h.source || 'Reported by *arr health check',
      actionLabel: `Open ${h.app}`,
      actionHref:
        h.app === 'Radarr'
          ? PUBLIC_URLS.radarr
          : h.app === 'Sonarr'
            ? PUBLIC_URLS.sonarr
            : PUBLIC_URLS.prowlarr,
    });
  }

  for (const [app, qList] of [
    ['Radarr', arr?.radarr?.queue || []],
    ['Sonarr', arr?.sonarr?.queue || []],
  ]) {
    for (const q of qList) {
      if (q.trackedDownloadStatus === 'warning' || q.trackedDownloadStatus === 'error') {
        alerts.push({
          id: `arr:q:${app}:${q.id}`,
          severity: q.trackedDownloadStatus === 'error' ? 'critical' : 'warning',
          title: `${app} import warning: ${q.title}`,
          detail:
            q.statusMessages?.[0]?.messages?.[0] ||
            q.errorMessage ||
            q.trackedDownloadState ||
            'Review queue',
          actionLabel: `Open ${app}`,
          actionHref: app === 'Radarr' ? PUBLIC_URLS.radarr : PUBLIC_URLS.sonarr,
        });
      }
    }
  }

  if (typeof system?.cpu?.tempC === 'number' && system.cpu.tempC >= 75) {
    alerts.push({
      id: 'temp:cpu',
      severity: system.cpu.tempC >= 85 ? 'critical' : 'warning',
      title: `High CPU temperature (${system.cpu.tempC}°C)`,
      detail: 'CPU package temperature above 75°C threshold.',
      actionLabel: 'Open Glances',
      actionHref: PUBLIC_URLS.glances,
    });
  }

  let anySmartStale = false;
  for (const d of system?.drives || []) {
    if (d.smartStale) anySmartStale = true;
    if (!d.available) {
      alerts.push({
        id: `mount:${d.id}`,
        severity: 'critical',
        title: `Drive mount unavailable: ${d.label}`,
        detail: `${d.mount} did not respond to statfs.`,
        actionLabel: 'Open Host Portal',
        actionHref: PUBLIC_URLS.hostPortal,
      });
    }
    if (d.smartPassed === false) {
      alerts.push({
        id: `smart:${d.id}`,
        severity: 'critical',
        title: `SMART failure on ${d.label}`,
        detail: `${d.model} reported SMART failure. Back up data immediately.`,
        actionLabel: 'Open Host Portal',
        actionHref: PUBLIC_URLS.hostPortal,
      });
    }
    if ((d.reallocated ?? 0) > 0 || (d.pending ?? 0) > 0 || (d.uncorrectable ?? 0) > 0) {
      alerts.push({
        id: `smart:sectors:${d.id}`,
        severity: 'critical',
        title: `Bad sectors detected on ${d.label}`,
        detail: `Reallocated: ${d.reallocated ?? 0}, Pending: ${d.pending ?? 0}, Uncorrectable: ${d.uncorrectable ?? 0}`,
        actionLabel: 'Open Host Portal',
        actionHref: PUBLIC_URLS.hostPortal,
      });
    }
    if (typeof d.tempC === 'number' && d.tempC >= 48) {
      alerts.push({
        id: `temp:${d.id}`,
        severity: d.tempC >= 55 ? 'critical' : 'warning',
        title: `Warm drive ${d.label} (${d.tempC}°C)`,
        detail: `${d.model} temperature exceeds 48°C.`,
        actionLabel: 'Open Glances',
        actionHref: PUBLIC_URLS.glances,
      });
    }
    if (typeof d.percent === 'number' && d.percent >= 85) {
      alerts.push({
        id: `disk:${d.id}`,
        severity: d.percent >= 92 ? 'critical' : 'warning',
        title: `${d.label} is ${d.percent}% full`,
        detail: 'Free up space or tune Radarr/Sonarr limits.',
        actionLabel: 'Open Radarr',
        actionHref: PUBLIC_URLS.radarr,
      });
    }
  }

  if (anySmartStale) {
    alerts.push({
      id: 'smart:stale',
      severity: 'warning',
      title: 'SMART drive telemetry is stale (>90m)',
      detail: 'Check smart-status timer on host.',
      actionLabel: 'Open Host Portal',
      actionHref: PUBLIC_URLS.hostPortal,
    });
  }

  if (!system?.backups?.count) {
    alerts.push({
      id: 'backup:missing',
      severity: 'warning',
      title: 'No config backups found',
      detail: 'Expected nightly archives in configured backup directory (/mnt/backups).',
      actionLabel: 'Open Host Portal',
      actionHref: PUBLIC_URLS.hostPortal,
    });
  } else if (typeof system.backups.ageHours === 'number' && system.backups.ageHours > 30) {
    alerts.push({
      id: 'backup:stale',
      severity: 'warning',
      title: `Nightly backup is ${system.backups.ageHours}h old`,
      detail: 'Nightly config backup timer may have missed its scheduled run.',
      actionLabel: 'Open Host Portal',
      actionHref: PUBLIC_URLS.hostPortal,
    });
  }
  if (system?.backups?.lastVerifiedOk === false) {
    alerts.push({
      id: 'backup:verify-failed',
      severity: 'critical',
      title: 'Backup integrity verification failed',
      detail: system.backups.lastVerifiedDetails || 'Check latest archive in configured backup directory (/mnt/backups).',
      actionLabel: 'Open Host Portal',
      actionHref: PUBLIC_URLS.hostPortal,
    });
  }

  if ((seerr?.counts?.pending || 0) > 0) {
    alerts.push({
      id: 'seerr:pending',
      severity: 'info',
      title: `${seerr.counts.pending} pending media request(s) in Seerr`,
      detail: 'Review and approve requests to start automatic downloads.',
      actionLabel: 'Open Seerr',
      actionHref: PUBLIC_URLS.seerr,
    });
  }

  return alerts;
}
