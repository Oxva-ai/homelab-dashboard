export type HealthState = 'healthy' | 'running' | 'degraded' | 'unavailable' | 'unknown';
export type TimeRange = '1h' | '24h' | '7d' | '30d' | '90d';
export type DashboardTab =
  | 'overview' | 'media' | 'downloads' | 'calendar' | 'activity' | 'services'
  | 'storage' | 'network' | 'backups' | 'security' | 'settings';

export interface HistoryPoint {
  ts: number;
  cpu: number | null;
  mem: number | null;
  cpuTemp: number | null;
  ssdTemp: number | null;
  hdd2tbTemp: number | null;
  hdd500gbTemp: number | null;
  rxBps: number | null;
  txBps: number | null;
  diskReadBps: number | null;
  diskWriteBps: number | null;
  gpuPct: number | null;
}

export interface PerCoreCpu {
  core: number;
  percent: number | null;
  user: number | null;
  system: number | null;
  iowait: number | null;
  tempC: number | null;
}

export interface DiskIoInfo {
  device: string;
  label: string;
  readBps: number | null;
  writeBps: number | null;
  readIops: number | null;
  writeIops: number | null;
  readLatencyMs: number | null;
  writeLatencyMs: number | null;
}

export interface GpuInfo {
  available: boolean;
  name: string;
  devicePath: string;
  vaapiReady: boolean;
  procPct: number | null;
  memPct: number | null;
  tempC: number | null;
  activeHwTranscodes: number;
  hwDecodeCodecs: string[];
  hwEncodeEnabled: boolean;
}

export interface SmartDrive {
  device: string;
  mount: string;
  label: string;
  model: string;
  serial?: string | null;
  firmware?: string | null;
  passed: boolean | null;
  tempC: number | null;
  powerOnHours: number | null;
  powerCycles?: number | null;
  reallocated: number | null;
  pending: number | null;
  uncorrectable: number | null;
  crcErrors?: number | null;
  wearPct: number | null;
  tbwGb?: number | null;
}

export interface DriveInfo {
  id: string;
  label: string;
  mount: string;
  device: string;
  fsType: string;
  model: string;
  available: boolean;
  usedBytes: number | null;
  freeBytes: number | null;
  totalBytes: number | null;
  percent: number | null;
  tempC: number | null;
  smartPassed: boolean | null;
  powerOnHours: number | null;
  powerCycles: number | null;
  wearPct: number | null;
  reallocated: number | null;
  pending: number | null;
  uncorrectable: number | null;
  crcErrors: number | null;
  tbwGb: number | null;
  smartUpdatedAt: string | null;
  smartStale: boolean;
}

export interface BackupSummary {
  available: boolean;
  count: number;
  latestFile: string | null;
  latestTime: string | null;
  latestSizeBytes: number | null;
  ageHours: number | null;
  schedule: string;
  lastVerifiedAt: string | null;
  lastVerifiedOk: boolean | null;
  lastVerifiedArchive: string | null;
  lastVerifiedDetails?: string | null;
  restore: {
    ok: boolean;
    verifiedAt: string;
    archive: string | null;
    apps: Array<{ id: string; ok: boolean }>;
  } | null;
  recent: Array<{
    name: string;
    sizeBytes: number;
    modifiedAt: string;
  }>;
}

export interface TelemetryStatus {
  available: boolean;
  lastSampleAt: string | null;
  staleSec: number | null;
}

export interface HistoryMeta {
  range: TimeRange;
  sampleCount: number;
  persistedSince: string | null;
  dbSizeBytes: number;
}

export interface SystemData {
  telemetryStatus: TelemetryStatus;
  cpu: {
    percent: number | null;
    userPct: number | null;
    systemPct: number | null;
    iowaitPct: number | null;
    tempC: number | null;
    load1: number | null;
    load5: number | null;
    load15: number | null;
    cores: number;
    model: string;
    perCore: PerCoreCpu[];
  };
  memory: {
    usedBytes: number | null;
    totalBytes: number | null;
    availableBytes: number | null;
    cachedBytes: number | null;
    percent: number | null;
    swapUsedBytes: number | null;
    swapTotalBytes: number | null;
    swapPercent: number | null;
  };
  uptime: string | null;
  network: {
    iface: string;
    rxBps: number | null;
    txBps: number | null;
    rxTotalBytes: number | null;
    txTotalBytes: number | null;
  };
  diskIo: DiskIoInfo[];
  gpu: GpuInfo;
  drives: DriveInfo[];
  backups: BackupSummary;
  history: HistoryPoint[];
  historyMeta: HistoryMeta;
}

export interface RecentMediaItem {
  id: string;
  title: string;
  type: 'Movie' | 'Episode' | 'Series';
  year: number | null;
  rating: number | null;
  runtimeMin: number | null;
  genres: string[];
  resolution: string | null;
  videoCodec: string | null;
  bitDepth: number | null;
  hdr: string | null;
  audioCodec: string | null;
  fileSizeBytes: number | null;
  hwTranscodeFriendly: boolean | null;
  dateAdded: string;
  posterUrl: string | null;
  backdropUrl: string | null;
  watchUrl: string;
}

export interface PlaybackSession {
  id: string;
  title: string;
  subtitle: string | null;
  user: string;
  device: string;
  client: string;
  isPaused: boolean;
  progressPct: number;
  positionSec: number;
  durationSec: number;
  remainingSec: number;
  playMethod: 'DirectPlay' | 'DirectStream' | 'Transcode';
  videoCodec: string | null;
  isHardwareTranscode: boolean;
  hwAccelType: string | null;
  transcodeReasons: string[];
  transcodeFps: number | null;
  transcodeBitrate: number | null;
  posterUrl: string | null;
}

export interface PlaybackData {
  available: boolean;
  activeCount: number;
  activeHwTranscodes: number;
  counts: {
    movies: number | null;
    series: number | null;
    episodes: number | null;
  };
  sessions: PlaybackSession[];
}

export interface DownloadItem {
  id: string;
  title: string;
  category: 'movie' | 'tv' | 'other';
  progressPct: number;
  sizeBytes: number;
  remainingBytes: number;
  dlSpeedBps: number;
  ulSpeedBps: number;
  etaSec: number | null;
  seeds: number;
  peers: number;
  state: string;
  warning: string | null;
  source: 'qbittorrent' | 'radarr' | 'sonarr';
}

export interface DownloadsData {
  available: boolean;
  activeCount: number;
  dlSpeedBps: number | null;
  ulSpeedBps: number | null;
  vpnProtected: boolean | null;
  error: string | null;
  items: DownloadItem[];
}

export interface ActivityEvent {
  id: string;
  timestamp: string;
  category: 'request' | 'download' | 'import' | 'failure' | 'system';
  source: 'Seerr' | 'Radarr' | 'Sonarr' | 'qBittorrent' | 'Jellyfin';
  title: string;
  detail: string;
  status: string;
  severity: 'success' | 'info' | 'warning' | 'error';
  href: string | null;
}

export type PipelineStageState = 'done' | 'active' | 'pending' | 'failed' | 'skipped';

export interface MediaPipelineStage {
  status: PipelineStageState;
  at: string | null;
  detail: string | null;
}

export interface MediaQualityInfo {
  reported: string | null;
  resolution: string | null;
  videoCodec: string | null;
  bitDepth: number | null;
  hdr: string | null;
  audioCodec: string | null;
  fileSizeBytes: number | null;
  hwTranscodeFriendly: boolean | null;
  mismatchNote: string | null;
}

export interface MediaPipelineItem {
  canonicalKey: string;
  mediaType: 'movie' | 'tv';
  title: string;
  year: number | null;
  tmdbId: number | null;
  tvdbId: number | null;
  posterUrl: string | null;
  overallState: 'available' | 'downloading' | 'importing' | 'requested' | 'missing' | 'failed';
  latestAt: string;
  stages: {
    requested: MediaPipelineStage;
    searched: MediaPipelineStage;
    downloaded: MediaPipelineStage;
    imported: MediaPipelineStage;
    jellyfin: MediaPipelineStage;
  };
  jellyfinVerified: boolean;
  jellyfinId: string | null;
  jellyfinWatchUrl: string | null;
  arrUrl: string | null;
  seerrUrl: string | null;
  quality: MediaQualityInfo;
  activeDownload: {
    progressPct: number;
    dlSpeedBps: number;
    etaSec: number | null;
    state: string;
  } | null;
  events: ActivityEvent[];
}

export interface UpcomingItem {
  id: string;
  mediaType: 'movie' | 'tv';
  title: string;
  subtitle: string | null;
  year: number | null;
  releaseDate: string;
  releaseType: 'inCinemas' | 'digital' | 'physical' | 'airDate';
  monitored: boolean;
  hasFile: boolean;
  href: string;
}

export interface MissingItem {
  id: string;
  mediaType: 'movie' | 'tv';
  title: string;
  subtitle: string | null;
  year: number | null;
  monitored: boolean;
  status: string;
  releaseDate: string | null;
  qualityProfile: string | null;
  href: string;
}

export interface SeerrRequestItem {
  id: number;
  mediaType: 'movie' | 'tv';
  title: string;
  year: number | null;
  tmdbId: number | null;
  requestStatus: number;
  requestStatusLabel: string;
  mediaStatus: number | null;
  mediaStatusLabel: string;
  jellyfinVerified: boolean;
  requestedBy: string;
  createdAt: string;
  updatedAt: string;
  href: string;
}

export interface LibraryStats {
  movies: number;
  series: number;
  episodes: number;
  totalSizeBytes: number;
  byResolution: Record<string, number>;
  byCodec: Record<string, number>;
  hwFriendlyCount: number;
  swTranscodeCount: number;
  missingMonitored: number;
  upcomingCount: number;
  pendingRequests: number;
  syncDriftCount: number;
  lastReconcileAt: string | null;
  pendingSyncJobs: number;
}

export interface MediaCatalogResponse {
  generatedAt: string;
  pipeline: MediaPipelineItem[];
  upcoming: UpcomingItem[];
  missing: MissingItem[];
  requests: SeerrRequestItem[];
  libraryStats: LibraryStats;
  recent: RecentMediaItem[];
}

export interface LibrarySearchResponse {
  total: number;
  items: Array<{
    id: string;
    title: string;
    type: 'Movie' | 'Episode';
    year: number | null;
    series: string | null;
    season: number | null;
    episode: number | null;
    watchUrl: string;
    videoCodec: string | null;
    audioCodec: string | null;
    resolution: string | null;
    bitDepth: number | null;
    hdr: string | null;
    sizeBytes: number | null;
    subtitles: Array<{ language: string | null; codec: string | null; external: boolean }> | null;
  }>;
}

export interface KumaHeartbeat {
  time: string;
  status: 0 | 1 | 2 | 3;
  ping: number | null;
  msg: string | null;
}

export interface KumaMonitorInfo {
  id: number;
  name: string;
  type: string;
  target: string | null;
  status: HealthState;
  uptime24hPct: number | null;
  avgPingMs: number | null;
  latestPingMs: number | null;
  latestCheckedAt: string | null;
  heartbeats: KumaHeartbeat[];
}

export interface KumaIncident {
  id: string;
  monitorId: number;
  monitorName: string;
  startedAt: string;
  resolvedAt: string | null;
  durationSec: number;
  downCount: number;
  errorMsg: string;
  ongoing: boolean;
}

export interface DockerContainerInfo {
  id: string;
  name: string;
  state: string;
  status: string;
  health: HealthState;
  rawHealth: 'healthy' | 'unhealthy' | 'starting' | 'none';
  image: string;
  cpuPct: number | null;
  memUsedBytes: number | null;
  memLimitBytes: number | null;
  memPct: number | null;
  netRxBytes: number | null;
  netTxBytes: number | null;
  blockReadBytes: number | null;
  blockWriteBytes: number | null;
  restartCount: number;
  startedAt: string | null;
  restartPolicy: string | null;
  failingStreak: number;
}

export interface ServiceCardData {
  id: string;
  name: string;
  category: 'media' | 'automation' | 'network' | 'system';
  description: string;
  href: string | null;
  status: HealthState;
  kpiLabel: string;
  kpiValue: string;
  uptime24hPct: number | null;
  latencyMs: number | null;
  restarts: number | null;
  icon: string;
}

export interface SecurityStatus {
  webhookAuthEnabled: boolean;
  actionAuthConfigured: boolean;
  actionOriginProtected: boolean;
  actionRateLimitEnabled: boolean;
  vpnNamespaceShared: boolean | null;
  vpnExitCountry: string | null;
  qbitSeedingDisabled: boolean | null;
  secretsReadOnly: boolean | null;
  nonRootCapabilitiesDropped: boolean | null;
  dashboardMemLimitMiB: number;
}

export interface ServicesData {
  vpn: {
    available: boolean;
    connected: boolean;
    ip: string | null;
    country: string | null;
    region: string | null;
    city: string | null;
    org: string | null;
  };
  adguard: {
    available: boolean;
    queries: number | null;
    blocked: number | null;
    blockedPct: number | null;
    avgLatencyMs: number | null;
  };
  uptimeKuma: {
    available: boolean;
    up: number | null;
    down: number | null;
    degraded: number | null;
    total: number | null;
    avgUptimePct: number | null;
    monitors: KumaMonitorInfo[];
    incidents: KumaIncident[];
  };
  containers: DockerContainerInfo[];
  shortcuts: ServiceCardData[];
  security: SecurityStatus;
}

export interface AlertItem {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  detail: string;
  actionLabel: string;
  actionHref: string | null;
}

export interface OverviewResponse {
  generatedAt: string;
  system: SystemData;
  mediaRecent: RecentMediaItem[];
  playback: PlaybackData;
  downloads: DownloadsData;
  pipeline: MediaPipelineItem[];
  libraryStats: LibraryStats;
  activity: ActivityEvent[];
  services: ServicesData;
  alerts: AlertItem[];
}

export interface LivePollResponse {
  generatedAt: string;
  system: SystemData;
  playback: PlaybackData;
  downloads: DownloadsData;
}

export interface SummaryPollResponse {
  generatedAt: string;
  pipeline: MediaPipelineItem[];
  libraryStats: LibraryStats;
  activity: ActivityEvent[];
  services: ServicesData;
  alerts: AlertItem[];
}

export interface SystemHistoryResponse {
  range: TimeRange;
  history: HistoryPoint[];
  historyMeta: HistoryMeta;
}
