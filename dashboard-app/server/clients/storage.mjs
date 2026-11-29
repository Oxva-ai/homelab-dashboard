import fs from 'node:fs/promises';
import path from 'node:path';
import { cache } from '../cache.mjs';
import { BACKUP_VERIFY_PATH, HOST_INFO } from '../config.mjs';

const DRIVE_DEFS = [
  {
    id: 'ssd',
    label: 'System SSD',
    mount: '/mnt/ssd',
    device: process.env.SSD_DEVICE || '/dev/sda1',
    fsType: process.env.SSD_FS_TYPE || 'ext4',
    fallbackModel: 'System SSD',
  },
  {
    id: 'hdd2tb',
    label: 'Media Drive',
    mount: '/mnt/hdd2tb',
    device: process.env.MEDIA_DEVICE || '/dev/sdc',
    fsType: process.env.MEDIA_FS_TYPE || 'btrfs',
    fallbackModel: 'Media Drive',
  },
  {
    id: 'hdd500gb',
    label: 'Backup Drive',
    mount: '/mnt/hdd500gb',
    device: process.env.BACKUP_DEVICE || '/dev/sdb',
    fsType: process.env.BACKUP_FS_TYPE || 'btrfs',
    fallbackModel: 'Backup Drive',
  },
];

const SMART_JSON_PATH = process.env.SMART_STATUS_PATH || '/data/smart-status.json';
const BACKUPS_DIR = process.env.BACKUPS_DIR || '/mnt/backups';
const SMART_STALE_MS = 90 * 60 * 1000;

async function readSmartPayload() {
  try {
    const raw = await fs.readFile(SMART_JSON_PATH, 'utf8');
    const data = JSON.parse(raw);
    const map = new Map();
    for (const d of data?.drives || []) {
      if (d?.mount) map.set(d.mount, d);
    }
    const updatedAt = typeof data?.updatedAt === 'string' ? data.updatedAt : null;
    const updatedMs = updatedAt ? Date.parse(updatedAt) : NaN;
    const smartStale = !Number.isFinite(updatedMs) || Date.now() - updatedMs > SMART_STALE_MS;
    return { map, updatedAt, smartStale };
  } catch {
    return { map: new Map(), updatedAt: null, smartStale: true };
  }
}

async function readBackupVerifyMeta() {
  try {
    const raw = await fs.readFile(BACKUP_VERIFY_PATH, 'utf8');
    const data = JSON.parse(raw);
    return {
      lastVerifiedAt: typeof data?.verifiedAt === 'string' ? data.verifiedAt : null,
      lastVerifiedOk: typeof data?.ok === 'boolean' ? data.ok : null,
      lastVerifiedArchive: typeof data?.archive === 'string' ? data.archive : null,
      lastVerifiedDetails: typeof data?.details === 'string' ? data.details : null,
    };
  } catch {
    return {
      lastVerifiedAt: null,
      lastVerifiedOk: null,
      lastVerifiedArchive: null,
      lastVerifiedDetails: null,
    };
  }
}

export async function getStorageData(liveTemps = {}) {
  return cache.getOrFetch('storage:info', 15000, async () => {
    const [smartInfo, backups] = await Promise.all([readSmartPayload(), getBackupSummary()]);

    const drives = await Promise.all(
      DRIVE_DEFS.map(async (def) => {
        let available = false;
        let totalBytes = null;
        let freeBytes = null;
        let usedBytes = null;
        let percent = null;
        try {
          const st = await fs.statfs(def.mount);
          const total = Number(st.bsize) * Number(st.blocks);
          if (total > 0) {
            available = true;
            totalBytes = total;
            freeBytes = Number(st.bsize) * Number(st.bavail);
            const totalFreeRaw = Number(st.bsize) * Number(st.bfree);
            usedBytes = Math.max(0, total - totalFreeRaw);
            percent = Math.round((usedBytes / total) * 1000) / 10;
          }
        } catch {
          available = false;
        }
        const smart = smartInfo.map.get(def.mount);
        const liveTemp =
          def.id === 'ssd'
            ? liveTemps.ssdTemp
            : def.id === 'hdd2tb'
              ? liveTemps.hdd2tbTemp
              : liveTemps.hdd500gbTemp;

        return {
          id: def.id,
          label: def.label,
          mount: def.mount,
          device: def.device,
          fsType: def.fsType,
          model: smart?.model || def.fallbackModel,
          available,
          usedBytes,
          freeBytes,
          totalBytes,
          percent,
          tempC: liveTemp ?? (typeof smart?.tempC === 'number' ? smart.tempC : null),
          smartPassed: typeof smart?.passed === 'boolean' ? smart.passed : null,
          powerOnHours: typeof smart?.powerOnHours === 'number' ? smart.powerOnHours : null,
          powerCycles: typeof smart?.powerCycles === 'number' ? smart.powerCycles : null,
          wearPct: typeof smart?.wearPct === 'number' ? smart.wearPct : null,
          reallocated: typeof smart?.reallocated === 'number' ? smart.reallocated : null,
          pending: typeof smart?.pending === 'number' ? smart.pending : null,
          uncorrectable: typeof smart?.uncorrectable === 'number' ? smart.uncorrectable : null,
          crcErrors: typeof smart?.crcErrors === 'number' ? smart.crcErrors : null,
          tbwGb: typeof smart?.tbwGb === 'number' ? smart.tbwGb : null,
          smartUpdatedAt: smartInfo.updatedAt,
          smartStale: smartInfo.smartStale,
        };
      })
    );

    return { drives, backups };
  });
}

async function getBackupSummary() {
  const verify = await readBackupVerifyMeta();
  const schedule = `${HOST_INFO.backupSchedule} · seven verified archives retained`;
  let restore = null;
  try {
    const raw = await fs.readFile(path.join(path.dirname(BACKUP_VERIFY_PATH), 'restore-verify.json'), 'utf8');
    const entry = JSON.parse(raw);
    if (typeof entry?.ok === 'boolean' && typeof entry.verifiedAt === 'string') {
      restore = {
        ok: entry.ok,
        verifiedAt: entry.verifiedAt,
        archive: typeof entry.archive === 'string' ? entry.archive : null,
        apps: ['homepage', 'uptime-kuma'].flatMap((id) =>
          typeof entry.applications?.[id] === 'boolean' ? [{ id, ok: entry.applications[id] }] : []
        ),
      };
    }
  } catch {
    // No rehearsal result has been published.
  }
  try {
    const names = await fs.readdir(BACKUPS_DIR);
    const matching = names.filter(
      (n) => n.endsWith('.tar.gz') && (n.startsWith('appdata-') || n.startsWith('pre-'))
    );
    const entries = await Promise.all(
      matching.map(async (name) => {
        const st = await fs.stat(path.join(BACKUPS_DIR, name));
        return {
          name,
          sizeBytes: st.size,
          modifiedAt: st.mtime.toISOString(),
          mtimeMs: st.mtimeMs,
        };
      })
    );
    entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const appdataOnly = entries.filter((e) => e.name.startsWith('appdata-'));
    const latest = appdataOnly[0] || entries[0] || null;
    const ageHours = latest ? Math.round(((Date.now() - latest.mtimeMs) / 3600000) * 10) / 10 : null;
    return {
      available: true,
      count: appdataOnly.length || entries.length,
      latestFile: latest?.name || null,
      latestTime: latest?.modifiedAt || null,
      latestSizeBytes: latest?.sizeBytes ?? null,
      ageHours,
      schedule,
      restore,
      ...verify,
      recent: entries.slice(0, 7).map(({ name, sizeBytes, modifiedAt }) => ({ name, sizeBytes, modifiedAt })),
    };
  } catch {
    return {
      available: false,
      count: 0,
      latestFile: null,
      latestTime: null,
      latestSizeBytes: null,
      ageHours: null,
      schedule,
      restore,
      ...verify,
      recent: [],
    };
  }
}
