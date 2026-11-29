import fs from 'node:fs';

const SERVICES_YAML_PATH = process.env.SERVICES_YAML_PATH || '/secrets/homepage/services.yaml';
const CLOUD_TOKENS_PATH = process.env.CLOUD_TOKENS_PATH || '/secrets/homepage/cloud-tokens.json';
const GLUETUN_TOML_PATH = process.env.GLUETUN_TOML_PATH || '/secrets/gluetun/config.toml';
const WEBHOOK_SECRET_PATH = process.env.WEBHOOK_SECRET_PATH || '/secrets/homepage/webhook.secret';

export const KUMA_DB_PATH = process.env.KUMA_DB_PATH || '/secrets/kuma/kuma.db';
export const BACKUP_VERIFY_PATH = process.env.BACKUP_VERIFY_PATH || '/data/state/backup-verify.json';
export const STATE_DB_PATH = process.env.STATE_DB_PATH || '/data/state/controlplane.db';
export const DRI_RENDER_PATH = process.env.DRI_RENDER_PATH || '/dev/dri/renderD128';
export const JELLYFIN_ENCODING_XML = process.env.JELLYFIN_ENCODING_XML || '/secrets/jellyfin-encoding.xml';

function unquoteScalar(raw) {
  const s = String(raw || '').trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      return JSON.parse(s);
    } catch {
      return s.slice(1, -1);
    }
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  return s;
}

function parseServicesYaml(filePath) {
  const result = {};
  if (!fs.existsSync(filePath)) return result;
  const content = fs.readFileSync(filePath, 'utf8');
  let currentService = null;
  for (const line of content.split(/\r?\n/)) {
    const svcMatch = line.match(/^    -\s+([^:]+):\s*$/);
    if (svcMatch) {
      currentService = svcMatch[1].trim();
      result[currentService] = result[currentService] || {};
      continue;
    }
    const kvMatch = line.match(/^\s+(key|username|password):\s*(.+?)\s*$/);
    if (kvMatch && currentService) {
      result[currentService][kvMatch[1]] = unquoteScalar(kvMatch[2]);
    }
  }
  return result;
}

function parseGluetunToml(filePath) {
  if (!fs.existsSync(filePath)) return '';
  const content = fs.readFileSync(filePath, 'utf8');
  const match = content.match(/^apikey\s*=\s*"([^"]+)"/m);
  return match ? match[1] : '';
}

function readWebhookSecret() {
  try {
    if (fs.existsSync(WEBHOOK_SECRET_PATH)) {
      const val = fs.readFileSync(WEBHOOK_SECRET_PATH, 'utf8').trim();
      if (val) return val;
    }
  } catch {
    // ignore unreadable file
  }
  return String(process.env.WEBHOOK_SECRET || '').trim();
}

function readCloudTokens() {
  try {
    if (fs.existsSync(CLOUD_TOKENS_PATH)) {
      return JSON.parse(fs.readFileSync(CLOUD_TOKENS_PATH, 'utf8'));
    }
  } catch {
    // ignore unreadable or missing file
  }
  return {};
}

let cachedSecrets = null;

export function getSecrets() {
  if (cachedSecrets) return cachedSecrets;
  const svc = parseServicesYaml(SERVICES_YAML_PATH);
  const cloud = readCloudTokens();
  const gluetunKey = svc['Gluetun (NordVPN)']?.key || parseGluetunToml(GLUETUN_TOML_PATH);
  cachedSecrets = {
    jellyfinKey: svc.Jellyfin?.key || '',
    seerrKey: svc.Seerr?.key || '',
    radarrKey: svc.Radarr?.key || '',
    sonarrKey: svc.Sonarr?.key || '',
    prowlarrKey: svc.Prowlarr?.key || '',
    qbittorrentUser: svc.qBittorrent?.username || 'admin',
    qbittorrentPass: svc.qBittorrent?.password || '',
    adguardUser: svc['AdGuard Home']?.username || process.env.ADGUARD_USER || 'admin',
    adguardPass: svc['AdGuard Home']?.password || '',
    gluetunKey,
    immichKey: cloud.immichApiKey || '',
    syncthingKey: cloud.syncthingApiKey || '',
    bazarrKey: cloud.bazarrApiKey || '',
    webhookSecret: readWebhookSecret(),
  };
  return cachedSecrets;
}

export function getRuntimeSecurityMeta() {
  const { webhookSecret } = getSecrets();
  return {
    webhookAuthEnabled: Boolean(webhookSecret),
  };
}

export const HOST_INFO = {
  lanIp: process.env.HOST_LAN_IP || '192.0.2.10',
  tailscaleIp: process.env.HOST_TAILSCALE_IP || '',
  cpuModel: process.env.HOST_CPU_MODEL || 'Host CPU',
  gpuName: process.env.HOST_GPU_NAME || 'Integrated GPU',
  netIface: process.env.HOST_NET_IFACE || 'eth0',
  cpuTempSensor: process.env.GLANCES_CPU_TEMP_SENSOR || 'Package id 0',
  ssdTempSensor: process.env.GLANCES_SSD_TEMP_SENSOR || 'drivetemp 0',
  hddMediaTempSensor: process.env.GLANCES_HDD_MEDIA_TEMP_SENSOR || 'drivetemp 2',
  hddBackupTempSensor: process.env.GLANCES_HDD_BACKUP_TEMP_SENSOR || 'drivetemp 1',
  backupSchedule: process.env.BACKUP_SCHEDULE_LABEL || 'Daily at 03:30',
};

export const ENDPOINTS = {
  glances: process.env.GLANCES_URL || 'http://host.docker.internal:61208',
  jellyfin: process.env.JELLYFIN_URL || 'http://jellyfin:8096',
  seerr: process.env.SEERR_URL || 'http://seerr:5055',
  radarr: process.env.RADARR_URL || 'http://radarr:7878',
  sonarr: process.env.SONARR_URL || 'http://sonarr:8989',
  prowlarr: process.env.PROWLARR_URL || 'http://prowlarr:9696',
  bazarr: process.env.BAZARR_URL || 'http://bazarr:6767',
  qbittorrent: process.env.QBITTORRENT_URL || 'http://gluetun:8080',
  adguard: process.env.ADGUARD_URL || 'http://adguard:3001',
  uptimeKuma: process.env.UPTIME_KUMA_URL || 'http://uptime-kuma:3001',
  gluetun: process.env.GLUETUN_URL || 'http://gluetun:8000',
  immich: process.env.IMMICH_URL || 'http://immich-server:2283',
  syncthing: process.env.SYNCTHING_URL || 'http://syncthing:8384',
};

export const PUBLIC_URLS = {
  jellyfin: process.env.PUBLIC_JELLYFIN_URL || 'http://localhost:8096',
  seerr: process.env.PUBLIC_SEERR_URL || 'http://localhost:5055',
  radarr: process.env.PUBLIC_RADARR_URL || 'http://localhost:7878',
  sonarr: process.env.PUBLIC_SONARR_URL || 'http://localhost:8989',
  prowlarr: process.env.PUBLIC_PROWLARR_URL || 'http://localhost:9696',
  bazarr: process.env.PUBLIC_BAZARR_URL || 'http://localhost:6767',
  qbittorrent: process.env.PUBLIC_QBITTORRENT_URL || 'http://localhost:8080',
  adguard: process.env.PUBLIC_ADGUARD_URL || 'http://localhost:3001',
  uptimeKuma: process.env.PUBLIC_UPTIME_KUMA_URL || 'http://localhost:3002',
  dockge: process.env.PUBLIC_DOCKGE_URL || 'http://localhost:5001',
  glances: process.env.PUBLIC_GLANCES_URL || 'http://localhost:61208',
  hostPortal: process.env.PUBLIC_HOST_PORTAL_URL || 'http://localhost',
  tailscale: process.env.PUBLIC_TAILSCALE_URL || 'https://login.tailscale.com/admin/machines',
  immich: process.env.PUBLIC_IMMICH_URL || 'http://localhost:2283',
  syncthing: process.env.PUBLIC_SYNCTHING_URL || 'http://localhost:8384',
  vaultwarden: process.env.PUBLIC_VAULTWARDEN_URL || 'https://vault.example.com',
};
