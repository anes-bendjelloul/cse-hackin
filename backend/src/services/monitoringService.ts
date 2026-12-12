import {
  existsSync,
  mkdirSync,
  rmSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type {
  NDVICompare,
  NDVIResult,
  NDVIUnavailable,
} from "@dzagri/shared";
import { env } from "../config/env.js";
import {
  ndviRegions,
  normalizeNDVIRegion,
} from "../config/ndvi.regions.js";
import {
  CdseAuthError,
  CdseNoImageError,
  CdseRequestError,
  CdseTimeoutError,
  fetchAverageNdvi,
  fetchNdviPng,
  listAvailableDates,
  validateNdviPng,
} from "./cdse.service.js";
import type { NDVIBbox } from "../config/ndvi.regions.js";
import { ndviDirectory, ndviResults } from "../data/ndvi.loader.js";

export type NDVIResponse<T> = T | NDVIUnavailable;

const HOUR_MS = 60 * 60 * 1000;
const MAX_LIVE_IMAGE_REQUESTS_PER_HOUR = 20;
const inFlightLiveImages = new Map<string, Promise<NDVIResult>>();
let liveImageRequestTimes: number[] = [];

export interface MonitoringService {
  listRegions(): Array<{ region: string; dates: string[] }>;
  listDates(region: string): string[];
  getNDVI(region: string, date?: string): Promise<NDVIResponse<NDVIResult>>;
  refreshNDVI(region: string, date?: string): Promise<NDVIResponse<NDVIResult>>;
  getStatus(): {
    liveEnabled: boolean;
    credentialsConfigured: boolean;
    regionsWithBbox: string[];
  };
  compareNDVI(
    region: string,
    from: string,
    to: string,
  ): Promise<NDVIResponse<NDVICompare>>;
}

interface CDSEClient {
  fetchNdviPng(
    bbox: NDVIBbox,
    date: string,
  ): Promise<Buffer>;
  listAvailableDates(
    bbox: NDVIBbox,
    from: string,
    to: string,
  ): Promise<string[]>;
  fetchAverageNdvi(
    bbox: NDVIBbox,
    date: string,
  ): Promise<number | undefined>;
}

export interface MonitoringServiceOptions {
  directory?: string;
  liveEnabled?: () => boolean;
  credentialsConfigured?: () => boolean;
  cdse?: CDSEClient;
  now?: () => number;
  warn?: (message: string) => void;
}

function unavailable(message: string): NDVIUnavailable {
  return { status: "unavailable", message };
}

function validDate(value: string) {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function normalizeRegion(region: string) {
  return normalizeNDVIRegion(region);
}

function imageSlug(region: string) {
  return normalizeRegion(region).replace(/[^a-z0-9-]/g, "");
}

function fallbackReason(error: unknown): NonNullable<NDVIResult["fallbackReason"]> {
  if (error instanceof CdseAuthError) return "auth_failed";
  if (error instanceof CdseNoImageError) return "no_image";
  if (error instanceof CdseTimeoutError) return "timeout";
  return "error";
}

function safeErrorType(error: unknown) {
  return error instanceof Error ? error.name : "UnknownError";
}

function latestDate(results: readonly NDVIResult[]) {
  return results.map((result) => result.date).sort().at(-1);
}

function validAverageNDVI(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= -1 &&
    value <= 1
  );
}

export function createMonitoringService(
  results: readonly NDVIResult[],
  options: MonitoringServiceOptions = {},
): MonitoringService {
  const directory = options.directory ?? ndviDirectory;
  const liveDirectory = join(directory, "live");
  const currentTime = options.now ?? Date.now;
  const liveEnabled =
    options.liveEnabled ??
    (() => env.NDVI_LIVE_ENABLED === "true");
  const credentialsConfigured =
    options.credentialsConfigured ??
    (() => Boolean(env.CDSE_CLIENT_ID && env.CDSE_CLIENT_SECRET));
  const liveOperational = () => liveEnabled() && credentialsConfigured();
  const warn = options.warn ?? ((message: string) => console.warn(message));
  const cdse: CDSEClient = options.cdse ?? {
    fetchNdviPng,
    listAvailableDates,
    fetchAverageNdvi,
  };

  function regionResults(region: string) {
    const normalized = normalizeRegion(region);
    return results.filter(
      (result) => normalizeRegion(result.region) === normalized,
    );
  }

  function readCachedAverage(filename: string) {
    const metadataFilename = filename.replace(/\.png$/i, ".meta.json");
    const metadataPath = join(liveDirectory, metadataFilename);
    if (!existsSync(metadataPath)) return undefined;
    try {
      const metadata = JSON.parse(readFileSync(metadataPath, "utf8")) as {
        averageNDVI?: unknown;
      };
      if (!validAverageNDVI(metadata.averageNDVI)) {
        warn(`[NDVI] Ignoring invalid cached statistics ${metadataFilename}`);
        return undefined;
      }
      return metadata.averageNDVI;
    } catch (error) {
      warn(
        `[NDVI] Ignoring invalid cached statistics ${metadataFilename} (${safeErrorType(error)})`,
      );
      return undefined;
    }
  }

  function saveCachedAverage(filename: string, averageNDVI: number) {
    if (!validAverageNDVI(averageNDVI)) return;
    const metadataFilename = filename.replace(/\.png$/i, ".meta.json");
    const metadataPath = join(liveDirectory, metadataFilename);
    const temporaryPath = join(
      liveDirectory,
      `.${metadataFilename}.${randomUUID()}.tmp`,
    );
    try {
      writeFileSync(
        temporaryPath,
        JSON.stringify({ averageNDVI }),
        { flag: "wx" },
      );
      renameSync(temporaryPath, metadataPath);
    } catch (error) {
      rmSync(temporaryPath, { force: true });
      warn(
        `[NDVI] Could not cache statistics ${metadataFilename} (${safeErrorType(error)})`,
      );
    }
  }

  function readLiveCache(region: string, date: string) {
    const filename = `${imageSlug(region)}_${date}.png`;
    const path = join(liveDirectory, filename);
    if (!existsSync(path)) return undefined;
    try {
      const image = readFileSync(path);
      validateNdviPng(image);
      const configured = ndviRegions.get(normalizeRegion(region));
      const averageNDVI = readCachedAverage(filename);
      return {
        region: configured?.displayName ?? regionResults(region)[0]?.region ?? region,
        date,
        ...(averageNDVI === undefined ? {} : { averageNDVI }),
        imageUrl: `/ndvi/live/${encodeURIComponent(filename)}`,
        source: "live" as const,
        satellite: "Sentinel-2 L2A" as const,
      };
    } catch (error) {
      warn(
        `[NDVI] Ignoring invalid cached image ${filename} (${safeErrorType(error)})`,
      );
      return undefined;
    }
  }

  function cachedLiveResults(region?: string) {
    let entries: string[];
    try {
      entries = readdirSync(liveDirectory);
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code !== "ENOENT"
      ) {
        warn(`[NDVI] Could not scan live image cache (${safeErrorType(error)})`);
      }
      return [] as NDVIResult[];
    }
    return entries.flatMap((filename) => {
      const match = /^([^_]+)_(\d{4}-\d{2}-\d{2})\.png$/i.exec(filename);
      if (!match || !validDate(match[2])) return [];
      const configured = ndviRegions.get(normalizeRegion(match[1]));
      if (!configured) return [];
      if (region && normalizeRegion(configured.displayName) !== normalizeRegion(region)) {
        return [];
      }
      const cached = readLiveCache(configured.displayName, match[2]);
      return cached ? [cached] : [];
    });
  }

  function listDates(region: string) {
    const preparedDates = regionResults(region).map((result) => result.date);
    const liveDates = liveOperational()
      ? cachedLiveResults(region).map((result) => result.date)
      : [];
    return [...new Set([...preparedDates, ...liveDates])].sort();
  }

  function fallbackPrepared(
    region: string,
    date: string | undefined,
    reason?: NDVIResult["fallbackReason"],
    allowLatest = false,
  ): NDVIResponse<NDVIResult> {
    const available = regionResults(region);
    const selected =
      (date && available.find((result) => result.date === date)) ??
      (allowLatest
        ? available.find((result) => result.date === latestDate(available))
        : undefined);
    if (!selected) {
      return unavailable(
        date
          ? `No prepared NDVI image is available for ${region} on ${date}.`
          : `No prepared NDVI images are available for ${region}.`,
      );
    }
    return reason ? { ...selected, fallbackReason: reason } : selected;
  }

  function regionConfig(region: string) {
    return ndviRegions.get(normalizeRegion(region));
  }

  function status() {
    const hasCredentials = credentialsConfigured();
    return {
      liveEnabled: liveEnabled() && hasCredentials,
      credentialsConfigured: hasCredentials,
      regionsWithBbox: [...ndviRegions.values()]
        .filter((region) => region.bbox !== null)
        .map((region) => region.displayName),
    };
  }

  async function latestCatalogDate(bbox: NDVIBbox) {
    const today = new Date(currentTime());
    const to = today.toISOString().slice(0, 10);
    const fromDate = new Date(today);
    fromDate.setUTCDate(fromDate.getUTCDate() - 365);
    const from = fromDate.toISOString().slice(0, 10);
    const dates = await cdse.listAvailableDates(bbox, from, to);
    return [...dates].filter(validDate).sort().at(-1);
  }

  function saveLiveImage(region: string, date: string, image: Buffer) {
    mkdirSync(liveDirectory, { recursive: true });
    const filename = `${imageSlug(region)}_${date}.png`;
    const finalPath = join(liveDirectory, filename);
    const temporaryPath = join(liveDirectory, `.${filename}.${randomUUID()}.tmp`);
    try {
      writeFileSync(temporaryPath, image, { flag: "wx" });
      renameSync(temporaryPath, finalPath);
    } catch (error) {
      rmSync(temporaryPath, { force: true });
      throw error;
    }
    return filename;
  }

  async function fetchLiveImage(
    region: string,
    date: string,
    bbox: NDVIBbox,
  ): Promise<NDVIResult> {
    const cached = readLiveCache(region, date);
    if (cached) return cached;

    const key = `${normalizeRegion(region)}|${date}`;
    const existing = inFlightLiveImages.get(key);
    if (existing) return existing;

    const promise = (async () => {
      const now = currentTime();
      liveImageRequestTimes = liveImageRequestTimes.filter(
        (startedAt) => now - startedAt < HOUR_MS,
      );
      if (liveImageRequestTimes.length >= MAX_LIVE_IMAGE_REQUESTS_PER_HOUR) {
        throw new CdseRequestError("Live NDVI hourly request limit reached");
      }
      liveImageRequestTimes.push(now);

      const image = await cdse.fetchNdviPng(bbox, date);
      const filename = saveLiveImage(region, date, image);
      let averageNDVI: number | undefined;
      try {
        averageNDVI = await cdse.fetchAverageNdvi(bbox, date);
        if (validAverageNDVI(averageNDVI)) {
          saveCachedAverage(filename, averageNDVI);
        }
      } catch (error) {
        warn(
          `[NDVI] Optional statistics unavailable for ${region} ${date} (${safeErrorType(error)})`,
        );
        averageNDVI = undefined;
      }
      return {
        region: regionConfig(region)?.displayName ?? region,
        date,
        ...(validAverageNDVI(averageNDVI) ? { averageNDVI } : {}),
        imageUrl: `/ndvi/live/${encodeURIComponent(filename)}`,
        source: "live" as const,
        satellite: "Sentinel-2 L2A" as const,
      };
    })();

    inFlightLiveImages.set(key, promise);
    try {
      return await promise;
    } finally {
      inFlightLiveImages.delete(key);
    }
  }

  async function resolveNDVI(
    region: string,
    date: string | undefined,
    forceCatalogLatest: boolean,
  ): Promise<NDVIResponse<NDVIResult>> {
    const config = regionConfig(region);
    const prepared = regionResults(region);
    if (!liveEnabled()) {
      return fallbackPrepared(region, date, "live_disabled", true);
    }
    if (!credentialsConfigured()) {
      return fallbackPrepared(region, date, "no_credentials", true);
    }
    if (!config?.bbox) {
      return fallbackPrepared(region, date);
    }

    let selectedDate = date;
    let phase: "catalog" | "image" = "image";
    if (!selectedDate && !forceCatalogLatest) {
      const cached = cachedLiveResults(config.displayName);
      const cachedDate = latestDate(cached);
      const preparedDate = latestDate(prepared);
      if (cachedDate && (!preparedDate || cachedDate >= preparedDate)) {
        const cachedResult = readLiveCache(config.displayName, cachedDate);
        if (cachedResult) return cachedResult;
      }
      selectedDate = preparedDate;
    }

    try {
      if (!selectedDate) {
        phase = "catalog";
        selectedDate = await latestCatalogDate(config.bbox);
        if (!selectedDate) throw new CdseNoImageError();
      }
      const cached = readLiveCache(config.displayName, selectedDate);
      if (cached) {
        if (forceCatalogLatest && cached.averageNDVI === undefined) {
          try {
            const averageNDVI = await cdse.fetchAverageNdvi(
              config.bbox,
              selectedDate,
            );
            if (validAverageNDVI(averageNDVI)) {
              const filename = `${imageSlug(config.displayName)}_${selectedDate}.png`;
              saveCachedAverage(filename, averageNDVI);
              return { ...cached, averageNDVI };
            }
          } catch (error) {
            warn(
              `[NDVI] Optional statistics unavailable for ${config.displayName} ${selectedDate} (${safeErrorType(error)})`,
            );
          }
        }
        return cached;
      }
      phase = "image";
      return await fetchLiveImage(
        config.displayName,
        selectedDate,
        config.bbox,
      );
    } catch (error) {
      const reason = fallbackReason(error);
      const statusCode =
        error instanceof CdseRequestError && error.statusCode
          ? ` HTTP ${error.statusCode}`
          : "";
      warn(
        `[NDVI] Live retrieval failed for ${config.displayName} ${selectedDate ?? "latest"} during ${phase}: ${reason}${statusCode} (${safeErrorType(error)})`,
      );
      return fallbackPrepared(
        config.displayName,
        date ?? selectedDate,
        reason,
        true,
      );
    }
  }

  async function getNDVI(region: string, date?: string) {
    return resolveNDVI(region, date, false);
  }

  async function refreshNDVI(region: string, date?: string) {
    if (!regionConfig(region)) {
      return unavailable(`No NDVI region is configured for ${region}.`);
    }
    return resolveNDVI(region, date, true);
  }

  async function compareNDVI(region: string, from: string, to: string) {
    const availableDates = listDates(region);
    if (!availableDates.length) {
      return unavailable(`No prepared NDVI images are available for ${region}.`);
    }
    if (availableDates.length < 2) {
      return unavailable("Only one image is available for this region");
    }
    if (from === to) {
      return unavailable("Choose two different dates to compare");
    }
    const [beforeDate, afterDate] = [from, to].sort();
    if (!availableDates.includes(beforeDate) || !availableDates.includes(afterDate)) {
      return unavailable(
        "No NDVI image is available for one or both requested dates.",
      );
    }
    const [before, after] = await Promise.all([
      getNDVI(region, beforeDate),
      getNDVI(region, afterDate),
    ]);
    if ("status" in before || "status" in after) {
      return unavailable("No NDVI image is available for one or both requested dates.");
    }
    return {
      region: before.region,
      before,
      after,
      ...(typeof before.averageNDVI === "number" &&
      typeof after.averageNDVI === "number"
        ? { change: after.averageNDVI - before.averageNDVI }
        : {}),
    };
  }

  return {
    listRegions() {
      const byRegion = new Map<string, { region: string; dates: Set<string> }>();
      const images = [
        ...results,
        ...(liveOperational() ? cachedLiveResults() : []),
      ];
      for (const result of images) {
        const key = normalizeRegion(result.region);
        const current = byRegion.get(key) ?? {
          region: result.region,
          dates: new Set<string>(),
        };
        current.dates.add(result.date);
        byRegion.set(key, current);
      }
      return [...byRegion.entries()]
        .map(([, group]) => ({
          region: group.region,
          dates: [...group.dates].sort(),
        }))
        .sort((left, right) => left.region.localeCompare(right.region));
    },
    listDates,
    getNDVI,
    refreshNDVI,
    getStatus: status,
    compareNDVI,
  };
}

export const monitoringService = createMonitoringService(ndviResults);
export const {
  listRegions,
  listDates,
  getNDVI,
  refreshNDVI,
  compareNDVI,
} = monitoringService;

export function resetMonitoringLiveGuardsForTests() {
  inFlightLiveImages.clear();
  liveImageRequestTimes = [];
}
