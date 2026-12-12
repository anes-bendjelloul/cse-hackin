import {
  accessSync,
  constants,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import type { Dirent } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { NDVIResult } from "@dzagri/shared";

type NDVIMetadata = {
  averageNDVI?: number;
  cloudCoverPercent?: number;
};

const imagePattern = /^([^_]+)_(\d{4}-\d{2}-\d{2})\.png$/i;

function defaultNDVIDirectory() {
  const moduleDirectory = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(process.cwd(), "public", "ndvi"),
    resolve(process.cwd(), "backend", "public", "ndvi"),
    resolve(moduleDirectory, "../../public/ndvi"),
    resolve(moduleDirectory, "../../../backend/public/ndvi"),
  ];
  return candidates.find((candidate) => existsSync(candidate)) ?? candidates[0];
}

export const ndviDirectory = defaultNDVIDirectory();

function displayRegion(value: string) {
  const normalized = value.toLocaleLowerCase("en").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (normalized === "setif") return "Sétif";
  return `${value.charAt(0).toLocaleUpperCase("en")}${value.slice(1).toLocaleLowerCase("en")}`;
}

function validDate(value: string) {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function loadMetadata(directory: string, warn: (message: string) => void) {
  const path = resolve(directory, "ndvi.meta.json");
  if (!existsSync(path)) return {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      warn("Ignoring invalid NDVI metadata: expected an object keyed by file name");
      return {};
    }
    return parsed as Record<string, NDVIMetadata>;
  } catch (error) {
    warn(`Could not read NDVI metadata: ${error instanceof Error ? error.message : String(error)}`);
    return {};
  }
}

export function loadNDVIResults(
  directory = ndviDirectory,
  warn: (message: string) => void = (message) => console.warn(message),
): NDVIResult[] {
  let entries: Dirent<string>[];
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    warn(`Could not scan prepared NDVI directory "${directory}": ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }

  const metadata = loadMetadata(directory, warn);
  const ignored: string[] = [];
  const results: NDVIResult[] = [];

  for (const entry of entries) {
    if (entry.name === "ndvi.meta.json") continue;
    if (entry.isDirectory() && entry.name === "live") continue;
    const match = entry.isFile() ? imagePattern.exec(entry.name) : null;
    if (!match) {
      ignored.push(entry.name);
      continue;
    }

    const [, regionSlug, date] = match;
    if (!validDate(date)) {
      warn(`Ignoring NDVI file "${entry.name}": date must be a real YYYY-MM-DD calendar date`);
      continue;
    }

    const filePath = resolve(directory, entry.name);
    try {
      if (!statSync(filePath).isFile()) throw new Error("not a regular file");
      accessSync(filePath, constants.R_OK);
    } catch (error) {
      warn(`Ignoring unreadable NDVI image "${entry.name}": ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }

    const result: NDVIResult = {
      region: displayRegion(regionSlug),
      date,
      imageUrl: `/ndvi/${encodeURIComponent(entry.name)}`,
      source: "prepared",
      satellite: "Sentinel-2 L2A",
    };
    const fileMetadata = metadata[entry.name];
    if (fileMetadata && typeof fileMetadata === "object") {
      if (
        typeof fileMetadata.averageNDVI === "number" &&
        Number.isFinite(fileMetadata.averageNDVI) &&
        fileMetadata.averageNDVI >= -1 &&
        fileMetadata.averageNDVI <= 1
      ) {
        result.averageNDVI = fileMetadata.averageNDVI;
      }
      if (
        typeof fileMetadata.cloudCoverPercent === "number" &&
        Number.isFinite(fileMetadata.cloudCoverPercent) &&
        fileMetadata.cloudCoverPercent >= 0 &&
        fileMetadata.cloudCoverPercent <= 100
      ) {
        result.cloudCoverPercent = fileMetadata.cloudCoverPercent;
      }
    }
    results.push(result);
  }

  if (ignored.length) {
    warn(`Ignoring NDVI directory entries with unexpected names: ${ignored.join(", ")}`);
  }
  return results.sort(
    (left, right) =>
      left.region.localeCompare(right.region) || left.date.localeCompare(right.date),
  );
}

export const ndviResults = loadNDVIResults(ndviDirectory);
