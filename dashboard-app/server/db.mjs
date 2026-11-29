import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { STATE_DB_PATH } from './config.mjs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const FIELDS = [
  'cpu', 'mem', 'cpu_temp', 'ssd_temp', 'hdd2tb_temp', 'hdd500gb_temp',
  'rx_bps', 'tx_bps', 'disk_read_bps', 'disk_write_bps', 'gpu_pct',
];
const FIELD_LIST = FIELDS.join(', ');
const AVERAGES = FIELDS.map((field) => `AVG(${field}) AS ${field}`).join(', ');
const WINDOW_MS = { '1h': HOUR, '24h': DAY, '7d': 7 * DAY, '30d': 30 * DAY, '90d': 90 * DAY };
const TIERS = [
  { table: 'telemetry_raw', ts: 'ts', interval: 1, retention: 2 * HOUR },
  { table: 'telemetry_1m', ts: 'bucket_ts', interval: MINUTE, retention: 30 * HOUR },
  { table: 'telemetry_15m', ts: 'bucket_ts', interval: 15 * MINUTE, retention: 8 * DAY },
  { table: 'telemetry_1h', ts: 'bucket_ts', interval: HOUR, retention: 32 * DAY },
  { table: 'telemetry_6h', ts: 'bucket_ts', interval: 6 * HOUR, retention: 92 * DAY },
];

let db = null;
let activeDbPath = STATE_DB_PATH;
let lastRollupAt = 0;
let lastPruneAt = 0;

function openDatabase() {
  if (db) return db;

  const candidates = [STATE_DB_PATH, path.join(os.tmpdir(), 'homelab-dashboard.db')];
  let lastErr = null;
  for (const target of candidates) {
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const instance = new DatabaseSync(target);
      instance.exec(`
        PRAGMA journal_mode = WAL;
        PRAGMA busy_timeout = 3000;
        PRAGMA synchronous = NORMAL;
        CREATE TABLE IF NOT EXISTS telemetry_raw (
          ts INTEGER PRIMARY KEY,
          cpu REAL,
          mem REAL,
          cpu_temp REAL,
          ssd_temp REAL,
          hdd2tb_temp REAL,
          hdd500gb_temp REAL,
          rx_bps REAL,
          tx_bps REAL,
          disk_read_bps REAL,
          disk_write_bps REAL,
          gpu_pct REAL
        );
        CREATE TABLE IF NOT EXISTS telemetry_1m (
          bucket_ts INTEGER PRIMARY KEY,
          cpu REAL,
          mem REAL,
          cpu_temp REAL,
          ssd_temp REAL,
          hdd2tb_temp REAL,
          hdd500gb_temp REAL,
          rx_bps REAL,
          tx_bps REAL,
          disk_read_bps REAL,
          disk_write_bps REAL,
          gpu_pct REAL,
          samples INTEGER NOT NULL DEFAULT 1
        );
        CREATE TABLE IF NOT EXISTS telemetry_15m (
          bucket_ts INTEGER PRIMARY KEY,
          cpu REAL,
          mem REAL,
          cpu_temp REAL,
          ssd_temp REAL,
          hdd2tb_temp REAL,
          hdd500gb_temp REAL,
          rx_bps REAL,
          tx_bps REAL,
          disk_read_bps REAL,
          disk_write_bps REAL,
          gpu_pct REAL,
          samples INTEGER NOT NULL DEFAULT 1
        );
        CREATE TABLE IF NOT EXISTS sync_jobs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          created_at INTEGER NOT NULL,
          next_run_at INTEGER NOT NULL,
          attempts INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL,
          source TEXT NOT NULL,
          event_type TEXT NOT NULL,
          paths_json TEXT NOT NULL,
          update_type TEXT NOT NULL,
          jellyfin_notified INTEGER NOT NULL DEFAULT 0,
          last_error TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_sync_jobs_due ON sync_jobs(status, next_run_at);
        CREATE INDEX IF NOT EXISTS idx_sync_jobs_created ON sync_jobs(created_at);
        CREATE TABLE IF NOT EXISTS webhook_events (
          id TEXT PRIMARY KEY,
          ts TEXT NOT NULL,
          category TEXT NOT NULL,
          source TEXT NOT NULL,
          title TEXT NOT NULL,
          detail TEXT NOT NULL,
          status TEXT NOT NULL,
          severity TEXT NOT NULL,
          href TEXT,
          tmdb_id INTEGER,
          tvdb_id INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_webhook_ts ON webhook_events(ts DESC);
        CREATE TABLE IF NOT EXISTS reconcile_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          ts TEXT NOT NULL,
          canonical_key TEXT NOT NULL,
          title TEXT NOT NULL,
          action TEXT NOT NULL,
          detail TEXT
        );
        CREATE TABLE IF NOT EXISTS meta_kv (
          k TEXT PRIMARY KEY,
          v TEXT NOT NULL
        );
      `);
      const jobColumns = instance.prepare('PRAGMA table_info(sync_jobs)').all();
      if (!jobColumns.some(({ name }) => name === 'jellyfin_notified')) {
        instance.exec('ALTER TABLE sync_jobs ADD COLUMN jellyfin_notified INTEGER NOT NULL DEFAULT 0');
      }
      for (const tier of TIERS.slice(3)) {
        instance.exec(`
          CREATE TABLE IF NOT EXISTS ${tier.table} (
            bucket_ts INTEGER PRIMARY KEY,
            ${FIELDS.map((field) => `${field} REAL`).join(', ')},
            samples INTEGER NOT NULL DEFAULT 1
          )
        `);
      }
      db = instance;
      activeDbPath = target;
      return db;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Failed to open state SQLite database');
}

function numOrNull(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function roundOpt(v, digits = 1) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const m = 10 ** digits;
  return Math.round(v * m) / m;
}

export function insertTelemetrySample(sample) {
  const conn = openDatabase();
  const ts = Number(sample?.ts) || Date.now();
  conn
    .prepare(
      `INSERT OR REPLACE INTO telemetry_raw
       (ts, cpu, mem, cpu_temp, ssd_temp, hdd2tb_temp, hdd500gb_temp, rx_bps, tx_bps, disk_read_bps, disk_write_bps, gpu_pct)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      ts,
      numOrNull(sample.cpu),
      numOrNull(sample.mem),
      numOrNull(sample.cpuTemp),
      numOrNull(sample.ssdTemp),
      numOrNull(sample.hdd2tbTemp),
      numOrNull(sample.hdd500gbTemp),
      numOrNull(sample.rxBps),
      numOrNull(sample.txBps),
      numOrNull(sample.diskReadBps),
      numOrNull(sample.diskWriteBps),
      numOrNull(sample.gpuPct)
    );

  const now = Date.now();
  if (now - lastRollupAt >= 60_000) {
    lastRollupAt = now;
    try {
      rollupTelemetry();
      if (now - lastPruneAt >= 15 * MINUTE) {
        pruneTelemetryAndLogs();
        lastPruneAt = now;
      }
    } catch {
      // keep telemetry ingestion non-fatal
    }
  }
}

export function rollupTelemetry() {
  const conn = openDatabase();
  const now = Date.now();
  for (let index = 1; index < TIERS.length; index++) {
    const source = TIERS[index - 1];
    const target = TIERS[index];
    const end = Math.floor(now / target.interval) * target.interval;
    const earliest = Math.floor((now - target.retention) / target.interval) * target.interval;
    const latest = conn.prepare(`SELECT MAX(bucket_ts) AS ts FROM ${target.table}`).get().ts;
    const start = latest === null ? earliest : Math.max(earliest, latest + target.interval);
    if (start >= end) continue;

    // Append completed buckets, backfilling from available history on upgrade.
    conn.prepare(`
      INSERT INTO ${target.table} (bucket_ts, ${FIELD_LIST}, samples)
      SELECT (${source.ts} / ${target.interval}) * ${target.interval} AS bucket,
             ${AVERAGES}, ${source.interval === 1 ? 'COUNT(*)' : 'SUM(samples)'}
      FROM ${source.table}
      WHERE ${source.ts} >= ? AND ${source.ts} < ?
      GROUP BY bucket
    `).run(start, end);
  }
}

export function pruneTelemetryAndLogs() {
  const conn = openDatabase();
  const now = Date.now();
  for (const tier of TIERS) {
    conn.prepare(`DELETE FROM ${tier.table} WHERE ${tier.ts} < ?`).run(now - tier.retention);
  }
  conn
    .prepare(
      `DELETE FROM webhook_events WHERE id NOT IN (SELECT id FROM webhook_events ORDER BY ts DESC LIMIT 150)`
    )
    .run();
  conn
    .prepare(
      `DELETE FROM reconcile_log WHERE id NOT IN (SELECT id FROM reconcile_log ORDER BY id DESC LIMIT 100)`
    )
    .run();
  conn
    .prepare(
      `DELETE FROM sync_jobs WHERE status IN ('done', 'dead') AND id NOT IN (SELECT id FROM sync_jobs ORDER BY id DESC LIMIT 200)`
    )
    .run();
}

function mapHistoryRow(r) {
  return {
    ts: Number(r.ts ?? r.bucket_ts),
    cpu: roundOpt(r.cpu, 1),
    mem: roundOpt(r.mem, 1),
    cpuTemp: roundOpt(r.cpu_temp, 1),
    ssdTemp: roundOpt(r.ssd_temp, 1),
    hdd2tbTemp: roundOpt(r.hdd2tb_temp, 1),
    hdd500gbTemp: roundOpt(r.hdd500gb_temp, 1),
    rxBps: roundOpt(r.rx_bps, 0),
    txBps: roundOpt(r.tx_bps, 0),
    diskReadBps: roundOpt(r.disk_read_bps, 0),
    diskWriteBps: roundOpt(r.disk_write_bps, 0),
    gpuPct: roundOpt(r.gpu_pct, 1),
  };
}

function downsample(points, maxPoints) {
  if (points.length <= maxPoints) return points;
  const out = [];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    out.push(points[Math.round(i * step)]);
  }
  return out;
}

function getDbSizeBytes() {
  let total = 0;
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      total += fs.statSync(`${activeDbPath}${suffix}`).size;
    } catch {
      // ignore missing file
    }
  }
  return total;
}

export function normalizeTelemetryRange(range) {
  return typeof range === 'string' && Object.hasOwn(WINDOW_MS, range) ? range : '1h';
}

function queryRollupHistory(conn, range, cutoff) {
  const { tier, interval } = {
    '24h': { tier: 1, interval: 10 * MINUTE },
    '7d': { tier: 2, interval: HOUR },
    '30d': { tier: 3, interval: 4 * HOUR },
    '90d': { tier: 4, interval: 12 * HOUR },
  }[range];
  const sources = [];
  const starts = [];
  let start = cutoff;

  // Read each period at one resolution. Finer tiers provide the latest tail.
  for (const source of TIERS.slice(0, tier + 1).reverse()) {
    sources.push(`SELECT ${source.ts} AS ts, ${FIELD_LIST} FROM ${source.table} WHERE ${source.ts} >= ?`);
    starts.push(start);
    const latest = conn.prepare(`SELECT MAX(${source.ts}) AS ts FROM ${source.table}`).get().ts;
    if (latest !== null && latest >= start) start = latest + source.interval;
  }

  return conn.prepare(`
    SELECT MIN(ts) AS ts, ${AVERAGES}
    FROM (${sources.join(' UNION ALL ')})
    GROUP BY (ts / ${interval})
    ORDER BY 1
  `).all(...starts).map(mapHistoryRow);
}

export function queryTelemetryHistory(range = '1h') {
  const conn = openDatabase();
  const safeRange = normalizeTelemetryRange(range);
  const cutoff = Date.now() - WINDOW_MS[safeRange];
  const history = safeRange === '1h'
    ? downsample(conn
        .prepare('SELECT * FROM telemetry_raw WHERE ts >= ? ORDER BY ts ASC')
        .all(cutoff)
        .map(mapHistoryRow), 120)
    : queryRollupHistory(conn, safeRange, cutoff);

  const candidates = TIERS.map(({ table, ts }) =>
    conn.prepare(`SELECT MIN(${ts}) AS ts FROM ${table}`).get().ts
  ).filter((ts) => typeof ts === 'number' && ts > 0);
  const earliestTs = candidates.length ? Math.min(...candidates) : null;

  return {
    range: safeRange,
    history,
    historyMeta: {
      range: safeRange,
      sampleCount: history.length,
      persistedSince: earliestTs ? new Date(earliestTs).toISOString() : null,
      dbSizeBytes: getDbSizeBytes(),
    },
  };
}

export function enqueueSyncJob({ source, eventType, paths = [], updateType = 'Created' }) {
  const conn = openDatabase();
  const now = Date.now();
  const pathsJson = JSON.stringify([...new Set(paths)].sort());
  const existing = paths.length > 0 && conn.prepare(`
    SELECT id FROM sync_jobs
    WHERE source = ? AND event_type = ? AND paths_json = ? AND update_type = ?
      AND (created_at >= ? OR status IN ('pending', 'retry'))
    ORDER BY id DESC
    LIMIT 1
  `).get(String(source), String(eventType), pathsJson, String(updateType), now - MINUTE);
  if (existing) return Number(existing.id);
  const res = conn
    .prepare(
      `INSERT INTO sync_jobs (created_at, next_run_at, attempts, status, source, event_type, paths_json, update_type)
       VALUES (?, ?, 0, 'pending', ?, ?, ?, ?)`
    )
    .run(now, now, String(source), String(eventType), pathsJson, String(updateType));
  return Number(res.lastInsertRowid);
}

export function getDueSyncJobs(limit = 5) {
  const conn = openDatabase();
  const now = Date.now();
  return conn
    .prepare(
      `SELECT * FROM sync_jobs
       WHERE status IN ('pending', 'retry') AND next_run_at <= ?
       ORDER BY created_at ASC
       LIMIT ?`
    )
    .all(now, limit)
    .map((r) => ({
      ...r,
      paths: JSON.parse(r.paths_json || '[]'),
    }));
}

export function markSyncJobDone(id) {
  const conn = openDatabase();
  conn.prepare("UPDATE sync_jobs SET status = 'done', last_error = NULL WHERE id = ?").run(id);
}

export function markSyncJobJellyfinNotified(id) {
  openDatabase().prepare('UPDATE sync_jobs SET jellyfin_notified = 1 WHERE id = ?').run(id);
}

export function markSyncJobRetry(id, attempts, nextRunAt, errorMsg, dead = false) {
  const conn = openDatabase();
  conn
    .prepare('UPDATE sync_jobs SET attempts = ?, next_run_at = ?, status = ?, last_error = ? WHERE id = ?')
    .run(attempts, nextRunAt, dead ? 'dead' : 'retry', String(errorMsg || 'Sync failed').slice(0, 400), id);
}

export function getSyncQueueStats() {
  const conn = openDatabase();
  const row = conn
    .prepare("SELECT COUNT(*) AS cnt FROM sync_jobs WHERE status IN ('pending', 'retry')")
    .get();
  return { pendingSyncJobs: Number(row?.cnt || 0) };
}

export function insertWebhookEvent(evt) {
  const conn = openDatabase();
  conn
    .prepare(
      `INSERT OR REPLACE INTO webhook_events
       (id, ts, category, source, title, detail, status, severity, href, tmdb_id, tvdb_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      evt.id,
      evt.timestamp,
      evt.category,
      evt.source,
      evt.title,
      evt.detail,
      evt.status,
      evt.severity,
      evt.href || null,
      evt.tmdbId ?? null,
      evt.tvdbId ?? null
    );
}

export function getRecentWebhookEvents(limit = 100) {
  const conn = openDatabase();
  return conn
    .prepare('SELECT * FROM webhook_events ORDER BY ts DESC LIMIT ?')
    .all(limit)
    .map((r) => ({
      id: r.id,
      timestamp: r.ts,
      category: r.category,
      source: r.source,
      title: r.title,
      detail: r.detail,
      status: r.status,
      severity: r.severity,
      href: r.href || null,
      tmdbId: r.tmdb_id ?? null,
      tvdbId: r.tvdb_id ?? null,
    }));
}

export function insertReconcileLog({ canonicalKey, title, action, detail }) {
  const conn = openDatabase();
  conn
    .prepare(
      `INSERT INTO reconcile_log (ts, canonical_key, title, action, detail)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(new Date().toISOString(), canonicalKey, title, action, detail || null);
}

export function getMetaValue(k) {
  const conn = openDatabase();
  const row = conn.prepare('SELECT v FROM meta_kv WHERE k = ?').get(k);
  return row ? row.v : null;
}

export function setMetaValue(k, v) {
  const conn = openDatabase();
  conn.prepare('INSERT OR REPLACE INTO meta_kv (k, v) VALUES (?, ?)').run(k, String(v));
}

export function initDatabase() {
  openDatabase();
}
