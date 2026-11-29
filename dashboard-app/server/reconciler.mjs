import { cache } from './cache.mjs';
import { getArrData } from './clients/arr.mjs';
import { getLibraryIndex, notifyMediaUpdated, normalizeTitle } from './clients/jellyfin.mjs';
import { triggerRecentScan } from './clients/seerr.mjs';
import {
  enqueueSyncJob,
  getDueSyncJobs,
  getMetaValue,
  getSyncQueueStats,
  insertReconcileLog,
  markSyncJobDone,
  markSyncJobJellyfinNotified,
  markSyncJobRetry,
  setMetaValue,
} from './db.mjs';

const RETRY_BACKOFF_MS = [10_000, 30_000, 90_000, 180_000, 300_000];
const MAX_ATTEMPTS = RETRY_BACKOFF_MS.length + 1;
const PATH_COOLDOWN_MS = 10 * 60 * 1000;

let queueTimer = null;
let reconcileTimer = null;
let initialTimer = null;
let processingQueue = false;
let reconcilingNow = false;

const recentEnqueuedPaths = new Map();
let lastReconcileAt = null;
let lastSyncDriftCount = 0;

export async function processSyncQueue() {
  if (processingQueue) return;
  processingQueue = true;
  try {
    const due = getDueSyncJobs(5);
    for (const job of due) {
      const nextAttempt = (job.attempts || 0) + 1;
      try {
        if (!job.jellyfin_notified) {
          await notifyMediaUpdated(job.paths, job.update_type || 'Created');
          markSyncJobJellyfinNotified(job.id);
          cache.invalidatePrefix('arr:');
        }
        if (!await triggerRecentScan()) throw new Error('Seerr recent scan failed');
        markSyncJobDone(job.id);
      } catch (err) {
        const isDead = nextAttempt >= MAX_ATTEMPTS;
        const delay = RETRY_BACKOFF_MS[Math.min(nextAttempt - 1, RETRY_BACKOFF_MS.length - 1)];
        markSyncJobRetry(
          job.id,
          nextAttempt,
          Date.now() + delay,
          err?.message || 'Jellyfin sync failed',
          isDead
        );
      }
    }
  } finally {
    processingQueue = false;
  }
}

export function enqueueMediaSync({ source, eventType, paths = [], updateType = 'Created' }) {
  const cleanPaths = Array.isArray(paths)
    ? paths.filter((p) => typeof p === 'string' && p.startsWith('/'))
    : [];
  const jobId = enqueueSyncJob({
    source,
    eventType,
    paths: cleanPaths,
    updateType,
  });
  // Run right away in background without blocking webhook response indefinitely if awaited
  processSyncQueue().catch(() => {});
  return jobId;
}

export async function runReconciliation({ force = false } = {}) {
  if (reconcilingNow) {
    return getReconcileStatus();
  }
  reconcilingNow = true;
  try {
    if (force) {
      cache.invalidatePrefix('jellyfin:');
      cache.invalidatePrefix('arr:');
    }

    const [arrR, jfR] = await Promise.allSettled([getArrData(), getLibraryIndex()]);
    if (jfR.status !== 'fulfilled' || !jfR.value?.online) {
      return getReconcileStatus();
    }

    const arr = arrR.status === 'fulfilled' ? arrR.value : null;
    const jf = jfR.value;
    const now = Date.now();
    const driftItems = [];

    for (const m of arr?.radarr?.movies || []) {
      if (!m.hasFile) continue;
      const mfPath = m.movieFile?.path || m.path || null;
      const matched =
        (m.tmdbId && jf.moviesByTmdb.has(m.tmdbId)) ||
        (mfPath && jf.byPath.has(mfPath)) ||
        jf.moviesByTitleYear.has(`${normalizeTitle(m.title)}:${m.year || ''}`);
      if (!matched) {
        driftItems.push({
          canonicalKey: `movie:tmdb:${m.tmdbId || m.id}`,
          title: `${m.title}${m.year ? ` (${m.year})` : ''}`,
          source: 'Radarr',
          path: mfPath,
        });
      }
    }

    for (const ef of arr?.sonarr?.episodeFiles || []) {
      if (!ef.path) continue;
      if (!jf.byPath.has(ef.path)) {
        driftItems.push({
          canonicalKey: `tv:tvdb:${ef.tvdbId || ef.seriesId}`,
          title: ef.seriesTitle || 'TV Series',
          source: 'Sonarr',
          path: ef.path,
        });
      }
    }

    let triggered = 0;
    for (const item of driftItems) {
      const cooldownKey = item.path || item.canonicalKey;
      const prevAt = recentEnqueuedPaths.get(cooldownKey) || 0;
      if (force || now - prevAt >= PATH_COOLDOWN_MS) {
        recentEnqueuedPaths.set(cooldownKey, now);
        enqueueSyncJob({
          source: 'Reconciler',
          eventType: 'DriftSync',
          paths: item.path ? [item.path] : [],
          updateType: 'Created',
        });
        insertReconcileLog({
          canonicalKey: item.canonicalKey,
          title: item.title,
          action: 'enqueue_sync',
          detail: item.path || 'Full library refresh queued',
        });
        triggered += 1;
      }
    }

    if (triggered > 0) {
      await processSyncQueue();
    }

    lastSyncDriftCount = driftItems.length;
    lastReconcileAt = new Date().toISOString();
    setMetaValue('lastReconcileAt', lastReconcileAt);
    setMetaValue('lastSyncDriftCount', String(lastSyncDriftCount));

    return {
      ...getReconcileStatus(),
      triggered,
    };
  } finally {
    reconcilingNow = false;
  }
}

export function getReconcileStatus() {
  const { pendingSyncJobs } = getSyncQueueStats();
  if (!lastReconcileAt) {
    lastReconcileAt = getMetaValue('lastReconcileAt');
    const savedDrift = getMetaValue('lastSyncDriftCount');
    if (savedDrift !== null) lastSyncDriftCount = Number(savedDrift) || 0;
  }
  return {
    lastReconcileAt,
    syncDriftCount: lastSyncDriftCount,
    pendingSyncJobs,
  };
}

export function startReconciler() {
  if (!queueTimer) {
    queueTimer = setInterval(() => {
      processSyncQueue().catch(() => {});
    }, 10_000);
    queueTimer.unref();
  }
  if (!initialTimer) {
    initialTimer = setTimeout(() => {
      runReconciliation().catch(() => {});
    }, 30_000);
    initialTimer.unref();
  }
  if (!reconcileTimer) {
    reconcileTimer = setInterval(() => {
      runReconciliation().catch(() => {});
    }, 180_000);
    reconcileTimer.unref();
  }
}
