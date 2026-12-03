import { Request, Response } from 'express';
import { readdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import si from 'systeminformation';

interface FanReading {
  name: string;
  rpm: number;
}

const isMissingSensorFile = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  error.code === 'ENOENT';

const readSensorFile = async (path: string): Promise<string | null> => {
  try {
    return (await readFile(path, 'utf8')).trim();
  } catch (error) {
    if (isMissingSensorFile(error)) return null;
    throw error;
  }
};

const collectFanReadings = async (): Promise<FanReading[]> => {
  if (process.platform !== 'linux') return [];
  const root = '/sys/class/hwmon';
  let devices: string[];
  try {
    devices = await readdir(root);
  } catch (error) {
    if (isMissingSensorFile(error)) return [];
    throw error;
  }

  const readings = await Promise.all(devices.map(async (device) => {
    const directory = join(root, device);
    const [files, chipName] = await Promise.all([
      readdir(directory).catch((error: unknown) => {
        if (isMissingSensorFile(error)) return [];
        throw error;
      }),
      readSensorFile(join(directory, 'name'))
    ]);
    const fanFiles = files.filter((file) => /^fan\d+_input$/.test(file));
    return Promise.all(fanFiles.map(async (file) => {
      const sensorNumber = file.match(/^fan(\d+)_input$/)?.[1];
      if (!sensorNumber) return null;
      const rawRpm = await readSensorFile(join(directory, file));
      const rpm = rawRpm === null ? NaN : Number(rawRpm);
      if (!Number.isFinite(rpm) || rpm < 0) return null;
      const label = await readSensorFile(join(directory, `fan${sensorNumber}_label`));
      return {
        name: label || `${chipName || device} fan ${sensorNumber}`,
        rpm
      };
    }));
  }));
  return readings.flat().filter((reading): reading is FanReading => reading !== null);
};

const collectDetailedSystemInformation = async () => {
  const [cpu, cpuSpeed, graphics, filesystems, temperatures, processes, fans] = await Promise.all([
    si.cpu(),
    si.cpuCurrentSpeed(),
    si.graphics(),
    si.fsSize(),
    si.cpuTemperature(),
    si.processes(),
    collectFanReadings()
  ]);
  return { cpu, cpuSpeed, graphics, filesystems, temperatures, processes, fans };
};

type DetailedSystemInformation = Awaited<ReturnType<typeof collectDetailedSystemInformation>>;
let cachedDetails: DetailedSystemInformation | undefined;
let cachedDetailsAt = 0;
let pendingDetails: Promise<DetailedSystemInformation> | undefined;

const getDetailedSystemInformation = async (): Promise<DetailedSystemInformation> => {
  if (cachedDetails && Date.now() - cachedDetailsAt < 3000) return cachedDetails;
  if (pendingDetails) return pendingDetails;

  const request = collectDetailedSystemInformation();
  pendingDetails = request;
  try {
    cachedDetails = await request;
    cachedDetailsAt = Date.now();
    return cachedDetails;
  } finally {
    if (pendingDetails === request) pendingDetails = undefined;
  }
};

export const collectSystemInformation = async () => {
  const [cpuLoad, memory, network, details] = await Promise.all([
    si.currentLoad(),
    si.mem(),
    si.networkStats(),
    getDetailedSystemInformation()
  ]);
  const { cpu, cpuSpeed, graphics, filesystems, temperatures, processes, fans } = details;
  const optionalNumber = (value: number | undefined): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;
  const optionalTemperature = (value: number | undefined): number | null =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
  const gpus = graphics.controllers.map((controller) => ({
    model: controller.model || controller.name || controller.vendor || 'Unknown GPU',
    utilizationPercent: optionalNumber(controller.utilizationGpu),
    memoryUtilizationPercent: optionalNumber(controller.utilizationMemory),
    memoryTotalMB: optionalNumber(controller.memoryTotal ?? controller.vram ?? undefined),
    memoryUsedMB: optionalNumber(controller.memoryUsed),
    temperatureCelsius: optionalTemperature(controller.temperatureGpu),
    fanSpeedPercent: optionalNumber(controller.fanSpeed)
  }));
  const seenFilesystems = new Set<string>();
  const storage = filesystems
    .filter((filesystem) => filesystem.size > 0 && !/^\/(dev|proc|sys)(\/|$)/.test(filesystem.mount))
    .filter((filesystem) => {
      const identity = filesystem.fs || filesystem.mount;
      if (seenFilesystems.has(identity)) return false;
      seenFilesystems.add(identity);
      return true;
    })
    .map((filesystem) => ({
      mount: filesystem.mount,
      filesystem: filesystem.fs,
      sizeBytes: filesystem.size,
      usedBytes: filesystem.used,
      availableBytes: filesystem.available,
      usedPercent: filesystem.use
    }));
  const gpuTemperatures = gpus
    .map((gpu) => gpu.temperatureCelsius)
    .filter((value): value is number => value !== null);

  return {
    cpuLoad: cpuLoad.currentLoad,
    cpu: {
      model: cpu.brand,
      loadPercent: cpuLoad.currentLoad,
      speedGHz: optionalNumber(cpuSpeed.avg),
      logicalCores: cpu.cores,
      physicalCores: cpu.physicalCores,
      perCoreLoadPercent: cpuLoad.cpus.map((core) => core.load)
    },
    memory: {
      totalBytes: memory.total,
      activeBytes: memory.active,
      usedBytes: Math.max(0, memory.total - memory.available),
      availableBytes: memory.available
    },
    network: network.map((stats) => ({
      interface: stats.iface,
      receivedBytesPerSecond: Number.isFinite(stats.rx_sec) ? stats.rx_sec : null,
      sentBytesPerSecond: Number.isFinite(stats.tx_sec) ? stats.tx_sec : null
    })),
    gpu: gpus,
    storage,
    thermal: {
      cpuCelsius: optionalTemperature(temperatures.main),
      cpuCoreCelsius: temperatures.cores
        .map(optionalTemperature)
        .filter((value): value is number => value !== null),
      gpuCelsius: gpuTemperatures.length ? Math.max(...gpuTemperatures) : null,
      gpuFanSpeedPercent: gpus
        .map((gpu) => gpu.fanSpeedPercent)
        .filter((value): value is number => value !== null),
      fans
    },
    processes: {
      total: processes.all,
      list: processes.list
        .slice()
        .sort((a, b) => b.cpu - a.cpu)
        .slice(0, 24)
        .map((process) => ({
          pid: process.pid,
          name: process.name,
          cpuPercent: process.cpu,
          memoryBytes: process.memRss * 1024
        }))
    },
    uptimeSeconds: os.uptime(),
    timestamp: new Date().toISOString()
  };
};

export const getSystemInformation = async (_req: Request, res: Response): Promise<void> => {
  res.json(await collectSystemInformation());
};
