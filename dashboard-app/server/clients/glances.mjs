import fs from 'node:fs';
import { DRI_RENDER_PATH, ENDPOINTS, HOST_INFO } from '../config.mjs';
import { insertTelemetrySample, queryTelemetryHistory } from '../db.mjs';

const POLL_MS = 5000;
const STALE_THRESHOLD_MS = 25_000;

const PHYSICAL_DISKS = [
  { device: process.env.SSD_BLOCK_DEV || 'sda', label: 'System SSD' },
  { device: process.env.MEDIA_BLOCK_DEV || 'sdc', label: 'Media Drive' },
  { device: process.env.BACKUP_BLOCK_DEV || 'sdb', label: 'Backup Drive' },
];

let latestRaw = {
  lastSuccessAt: null,
  cpu: {
    percent: null,
    userPct: null,
    systemPct: null,
    iowaitPct: null,
    tempC: null,
    load1: null,
    load5: null,
    load15: null,
    cores: 4,
    model: HOST_INFO.cpuModel,
    perCore: [],
  },
  memory: {
    usedBytes: null,
    totalBytes: null,
    availableBytes: null,
    cachedBytes: null,
    percent: null,
    swapUsedBytes: null,
    swapTotalBytes: null,
    swapPercent: null,
  },
  uptime: null,
  network: {
    iface: HOST_INFO.netIface,
    rxBps: null,
    txBps: null,
    rxTotalBytes: null,
    txTotalBytes: null,
  },
  diskIo: PHYSICAL_DISKS.map((d) => ({
    device: d.device,
    label: d.label,
    readBps: null,
    writeBps: null,
    readIops: null,
    writeIops: null,
    readLatencyMs: null,
    writeLatencyMs: null,
  })),
  gpu: {
    available: false,
    name: HOST_INFO.gpuName,
    devicePath: DRI_RENDER_PATH,
    vaapiReady: fs.existsSync(DRI_RENDER_PATH),
    procPct: null,
    memPct: null,
    tempC: null,
    activeHwTranscodes: 0,
    hwDecodeCodecs: ['h264'],
    hwEncodeEnabled: true,
  },
  temps: {
    cpuTemp: null,
    ssdTemp: null,
    hdd2tbTemp: null,
    hdd500gbTemp: null,
  },
};

let pollTimer = null;
let pollingNow = false;

async function fetchJson(endpointPath) {
  const res = await fetch(`${ENDPOINTS.glances}/api/4/${endpointPath}`, {
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`Glances ${endpointPath} HTTP ${res.status}`);
  return res.json();
}

function sensorTemp(sensors, label) {
  if (!Array.isArray(sensors)) return null;
  const match = sensors.find((s) => s?.label === label);
  return typeof match?.value === 'number' && Number.isFinite(match.value)
    ? Math.round(match.value * 10) / 10
    : null;
}

function round1(v) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null;
}

function round2(v) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
}

export async function pollGlancesSample() {
  if (pollingNow) return getGlancesSnapshot();
  pollingNow = true;
  try {
    const [cpuR, perCpuR, loadR, memR, swapR, upR, sensR, netR, diskR, gpuR] =
      await Promise.allSettled([
        fetchJson('cpu'),
        fetchJson('percpu'),
        fetchJson('load'),
        fetchJson('mem'),
        fetchJson('memswap'),
        fetchJson('uptime'),
        fetchJson('sensors'),
        fetchJson('network'),
        fetchJson('diskio'),
        fetchJson('gpu'),
      ]);

    const cpuData = cpuR.status === 'fulfilled' ? cpuR.value : null;
    const perCpuData = perCpuR.status === 'fulfilled' && Array.isArray(perCpuR.value) ? perCpuR.value : null;
    const loadData = loadR.status === 'fulfilled' ? loadR.value : null;
    const memData = memR.status === 'fulfilled' ? memR.value : null;
    const swapData = swapR.status === 'fulfilled' ? swapR.value : null;
    const uptimeVal = upR.status === 'fulfilled' ? upR.value : null;
    const sensors = sensR.status === 'fulfilled' ? sensR.value : null;
    const nets = netR.status === 'fulfilled' ? netR.value : null;
    const diskIoRaw = diskR.status === 'fulfilled' && Array.isArray(diskR.value) ? diskR.value : null;
    const gpuRaw = gpuR.status === 'fulfilled' && Array.isArray(gpuR.value) ? gpuR.value : null;

    const anyOk = Boolean(cpuData || memData || sensors || nets);
    if (!anyOk) return getGlancesSnapshot();

    const cpuTemp = sensorTemp(sensors, HOST_INFO.cpuTempSensor);
    const ssdTemp = sensorTemp(sensors, HOST_INFO.ssdTempSensor);
    const hdd500gbTemp = sensorTemp(sensors, HOST_INFO.hddBackupTempSensor);
    const hdd2tbTemp = sensorTemp(sensors, HOST_INFO.hddMediaTempSensor);

    const perCore = perCpuData
      ? [...perCpuData]
          .sort((a, b) => Number(a.cpu_number || 0) - Number(b.cpu_number || 0))
          .map((c) => {
            const isColdGlitch =
              c.total === 100 && c.user === 0 && c.system === 0 && c.idle === 0;
            const coreNum = Number(c.cpu_number || 0);
            return {
              core: coreNum,
              percent: isColdGlitch ? null : round1(c.total),
              user: isColdGlitch ? null : round1(c.user),
              system: isColdGlitch ? null : round1(c.system),
              iowait: isColdGlitch ? null : round1(c.iowait),
              tempC: sensorTemp(sensors, `Core ${coreNum}`),
            };
          })
      : latestRaw.cpu.perCore;

    const eth = Array.isArray(nets)
      ? nets.find((n) => n?.interface_name === HOST_INFO.netIface) ||
        nets.find((n) => n?.interface_name && n.interface_name !== 'lo')
      : null;

    let rxBps = latestRaw.network.rxBps;
    let txBps = latestRaw.network.txBps;
    if (eth) {
      const rxRate =
        typeof eth.bytes_recv_rate_per_sec === 'number'
          ? eth.bytes_recv_rate_per_sec
          : (eth.bytes_recv || 0) / Math.max(1, eth.time_since_update || 1);
      const txRate =
        typeof eth.bytes_sent_rate_per_sec === 'number'
          ? eth.bytes_sent_rate_per_sec
          : (eth.bytes_sent || 0) / Math.max(1, eth.time_since_update || 1);
      rxBps = Math.max(0, Math.round(rxRate * 8));
      txBps = Math.max(0, Math.round(txRate * 8));
    }

    const diskIo = diskIoRaw
      ? PHYSICAL_DISKS.map((def) => {
          const entry = diskIoRaw.find((d) => d?.disk_name === def.device);
          if (!entry) {
            return {
              device: def.device,
              label: def.label,
              readBps: null,
              writeBps: null,
              readIops: null,
              writeIops: null,
              readLatencyMs: null,
              writeLatencyMs: null,
            };
          }
          return {
            device: def.device,
            label: def.label,
            readBps:
              typeof entry.read_bytes_rate_per_sec === 'number'
                ? Math.max(0, Math.round(entry.read_bytes_rate_per_sec))
                : null,
            writeBps:
              typeof entry.write_bytes_rate_per_sec === 'number'
                ? Math.max(0, Math.round(entry.write_bytes_rate_per_sec))
                : null,
            readIops: round1(entry.read_count_rate_per_sec),
            writeIops: round1(entry.write_count_rate_per_sec),
            readLatencyMs: round1(entry.read_latency),
            writeLatencyMs: round1(entry.write_latency),
          };
        })
      : latestRaw.diskIo;

    const totalDiskReadBps = diskIo.reduce((acc, d) => acc + (d.readBps ?? 0), 0);
    const totalDiskWriteBps = diskIo.reduce((acc, d) => acc + (d.writeBps ?? 0), 0);

    const g0 = gpuRaw?.[0] || null;
    const gpuPct = typeof g0?.proc === 'number' && Number.isFinite(g0.proc) ? round1(g0.proc) : null;
    const gpuInfo = {
      available: Boolean(g0),
      name: g0?.name && g0.name !== 'Intel GPU' ? g0.name : HOST_INFO.gpuName,
      devicePath: DRI_RENDER_PATH,
      vaapiReady: fs.existsSync(DRI_RENDER_PATH) || Boolean(g0),
      procPct: gpuPct,
      memPct: typeof g0?.mem === 'number' && Number.isFinite(g0.mem) ? round1(g0.mem) : null,
      tempC:
        typeof g0?.temperature === 'number' && Number.isFinite(g0.temperature)
          ? round1(g0.temperature)
          : null,
      activeHwTranscodes: latestRaw.gpu.activeHwTranscodes,
      hwDecodeCodecs: latestRaw.gpu.hwDecodeCodecs,
      hwEncodeEnabled: latestRaw.gpu.hwEncodeEnabled,
    };

    const cpuPct = cpuData ? round1(cpuData.total) : latestRaw.cpu.percent;
    const memPct = memData ? round1(memData.percent) : latestRaw.memory.percent;

    latestRaw = {
      lastSuccessAt: Date.now(),
      cpu: {
        percent: cpuPct,
        userPct: cpuData ? round1(cpuData.user) : latestRaw.cpu.userPct,
        systemPct: cpuData ? round1(cpuData.system) : latestRaw.cpu.systemPct,
        iowaitPct: cpuData ? round1(cpuData.iowait) : latestRaw.cpu.iowaitPct,
        tempC: cpuTemp ?? latestRaw.cpu.tempC,
        load1: loadData ? round2(loadData.min1) : latestRaw.cpu.load1,
        load5: loadData ? round2(loadData.min5) : latestRaw.cpu.load5,
        load15: loadData ? round2(loadData.min15) : latestRaw.cpu.load15,
        cores: loadData?.cpucore || cpuData?.cpucore || 4,
        model: HOST_INFO.cpuModel,
        perCore,
      },
      memory: {
        usedBytes: memData ? memData.used ?? null : latestRaw.memory.usedBytes,
        totalBytes: memData ? memData.total ?? null : latestRaw.memory.totalBytes,
        availableBytes: memData ? memData.available ?? null : latestRaw.memory.availableBytes,
        cachedBytes: memData
          ? (memData.cached || 0) + (memData.buffers || 0)
          : latestRaw.memory.cachedBytes,
        percent: memPct,
        swapUsedBytes: swapData ? swapData.used ?? null : latestRaw.memory.swapUsedBytes,
        swapTotalBytes: swapData ? swapData.total ?? null : latestRaw.memory.swapTotalBytes,
        swapPercent: swapData ? round1(swapData.percent) : latestRaw.memory.swapPercent,
      },
      uptime: typeof uptimeVal === 'string' ? uptimeVal : latestRaw.uptime,
      network: {
        iface: eth?.interface_name || HOST_INFO.netIface,
        rxBps,
        txBps,
        rxTotalBytes: eth?.bytes_recv_gauge ?? latestRaw.network.rxTotalBytes,
        txTotalBytes: eth?.bytes_sent_gauge ?? latestRaw.network.txTotalBytes,
      },
      diskIo,
      gpu: gpuInfo,
      temps: {
        cpuTemp: cpuTemp ?? latestRaw.temps.cpuTemp,
        ssdTemp: ssdTemp ?? latestRaw.temps.ssdTemp,
        hdd2tbTemp: hdd2tbTemp ?? latestRaw.temps.hdd2tbTemp,
        hdd500gbTemp: hdd500gbTemp ?? latestRaw.temps.hdd500gbTemp,
      },
    };

    try {
      insertTelemetrySample({
        ts: latestRaw.lastSuccessAt,
        cpu: cpuPct,
        mem: memPct,
        cpuTemp,
        ssdTemp,
        hdd2tbTemp,
        hdd500gbTemp,
        rxBps,
        txBps,
        diskReadBps: diskIoRaw ? totalDiskReadBps : null,
        diskWriteBps: diskIoRaw ? totalDiskWriteBps : null,
        gpuPct,
      });
    } catch {
      // keep polling resilient even if DB write encounters transient error
    }
  } finally {
    pollingNow = false;
  }
  return getGlancesSnapshot();
}

export function startGlancesPolling() {
  if (pollTimer) return;
  pollGlancesSample().catch(() => {});
  pollTimer = setInterval(() => {
    pollGlancesSample().catch(() => {});
  }, POLL_MS);
  pollTimer.unref();
}

export function getGlancesHistory(range = '1h') {
  return queryTelemetryHistory(range);
}

export function getGlancesSnapshot(range = '1h') {
  const now = Date.now();
  const lastMs = latestRaw.lastSuccessAt;
  const staleSec = lastMs ? Math.max(0, Math.round((now - lastMs) / 1000)) : null;
  const available = Boolean(lastMs && now - lastMs <= STALE_THRESHOLD_MS);
  const { history, historyMeta } = queryTelemetryHistory(range);

  if (!available) {
    return {
      telemetryStatus: {
        available: false,
        lastSampleAt: lastMs ? new Date(lastMs).toISOString() : null,
        staleSec,
      },
      cpu: {
        percent: null,
        userPct: null,
        systemPct: null,
        iowaitPct: null,
        tempC: null,
        load1: null,
        load5: null,
        load15: null,
        cores: 4,
        model: HOST_INFO.cpuModel,
        perCore: [],
      },
      memory: {
        usedBytes: null,
        totalBytes: null,
        availableBytes: null,
        cachedBytes: null,
        percent: null,
        swapUsedBytes: null,
        swapTotalBytes: null,
        swapPercent: null,
      },
      uptime: null,
      network: {
        iface: HOST_INFO.netIface,
        rxBps: null,
        txBps: null,
        rxTotalBytes: null,
        txTotalBytes: null,
      },
      diskIo: PHYSICAL_DISKS.map((d) => ({
        device: d.device,
        label: d.label,
        readBps: null,
        writeBps: null,
        readIops: null,
        writeIops: null,
        readLatencyMs: null,
        writeLatencyMs: null,
      })),
      gpu: {
        ...latestRaw.gpu,
        available: false,
        procPct: null,
        memPct: null,
        tempC: null,
      },
      temps: {
        cpuTemp: null,
        ssdTemp: null,
        hdd2tbTemp: null,
        hdd500gbTemp: null,
      },
      history,
      historyMeta,
    };
  }

  return {
    telemetryStatus: {
      available: true,
      lastSampleAt: new Date(lastMs).toISOString(),
      staleSec,
    },
    cpu: latestRaw.cpu,
    memory: latestRaw.memory,
    uptime: latestRaw.uptime,
    network: latestRaw.network,
    diskIo: latestRaw.diskIo,
    gpu: latestRaw.gpu,
    temps: latestRaw.temps,
    history,
    historyMeta,
  };
}
