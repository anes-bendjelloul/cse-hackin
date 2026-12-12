import "../config/env.js";
import { inflateSync } from "node:zlib";
import type { NDVIBbox } from "../config/ndvi.regions.js";

const TOKEN_URL =
  "https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token";
const PROCESS_URL = "https://sh.dataspace.copernicus.eu/process/v1";
const CATALOG_URL = "https://sh.dataspace.copernicus.eu/catalog/v1/search";
const STATISTICS_URL = "https://sh.dataspace.copernicus.eu/statistics/v1";
const REQUEST_TIMEOUT_MS = 15_000;
const TOKEN_REFRESH_MARGIN_MS = 60_000;
const CATALOG_CACHE_MS = 6 * 60 * 60 * 1000;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

type Fetcher = typeof fetch;

export class CdseRequestError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
  ) {
    super(message);
    this.name = "CdseRequestError";
  }
}

export class CdseAuthError extends CdseRequestError {
  constructor(
    message = "Copernicus authentication failed",
    statusCode?: number,
  ) {
    super(message, statusCode);
    this.name = "CdseAuthError";
  }
}

export class CdseNoImageError extends CdseRequestError {
  constructor(message = "No usable satellite image was returned") {
    super(message);
    this.name = "CdseNoImageError";
  }
}

export class CdseTimeoutError extends CdseRequestError {
  constructor() {
    super("Copernicus request timed out");
    this.name = "CdseTimeoutError";
  }
}

interface TokenCache {
  accessToken: string;
  expiresAt: number;
}

interface CatalogCache {
  expiresAt: number;
  dates: string[];
}

let tokenCache: TokenCache | undefined;
let tokenRequest: Promise<string> | undefined;
const catalogCache = new Map<string, CatalogCache>();

async function request(
  url: string,
  init: RequestInit,
  fetcher: Fetcher,
  timeoutMs: number,
): Promise<Response> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const response = await fetcher(url, {
        ...init,
        signal: controller.signal,
      });
      if (response.status >= 500) {
        if (attempt === 0) continue;
        throw new CdseRequestError(
          "Copernicus service is temporarily unavailable",
          response.status,
        );
      }
      return response;
    } catch (error) {
      if (error instanceof CdseRequestError) throw error;
      if (timedOut) {
        if (attempt === 1) throw new CdseTimeoutError();
        continue;
      }
      if (attempt === 1) {
        throw new CdseRequestError("Copernicus network request failed");
      }
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new CdseRequestError("Copernicus request failed");
}

export async function getToken(
  fetcher: Fetcher = fetch,
  now = Date.now(),
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<string> {
  if (
    tokenCache &&
    tokenCache.expiresAt - TOKEN_REFRESH_MARGIN_MS > now
  ) {
    return tokenCache.accessToken;
  }
  if (tokenRequest) return tokenRequest;

  const clientId = process.env.CDSE_CLIENT_ID;
  const clientSecret = process.env.CDSE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new CdseAuthError("Copernicus credentials are not configured");
  }

  tokenRequest = (async () => {
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: clientId,
      client_secret: clientSecret,
    });
    const response = await request(
      TOKEN_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
      },
      fetcher,
      timeoutMs,
    );
    if (response.status === 401 || response.status === 403) {
      throw new CdseAuthError("Copernicus authentication failed", response.status);
    }
    if (!response.ok) {
      if (response.status >= 400) {
        throw new CdseRequestError(
          "Copernicus token request was rejected",
          response.status,
        );
      }
      throw new CdseRequestError("Copernicus token response was invalid");
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new CdseAuthError("Copernicus returned an invalid token response");
    }
    if (!payload || typeof payload !== "object") {
      throw new CdseAuthError("Copernicus returned an invalid token response");
    }
    const token = (payload as { access_token?: unknown }).access_token;
    const expiresIn = (payload as { expires_in?: unknown }).expires_in;
    if (
      typeof token !== "string" ||
      !token ||
      typeof expiresIn !== "number" ||
      !Number.isFinite(expiresIn) ||
      expiresIn <= 0
    ) {
      throw new CdseAuthError("Copernicus returned an invalid token response");
    }
    tokenCache = {
      accessToken: token,
      expiresAt: now + expiresIn * 1000,
    };
    return token;
  })();

  try {
    return await tokenRequest;
  } finally {
    tokenRequest = undefined;
  }
}

function isValidDate(value: string) {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function ndviEvalscript() {
  return `//VERSION=3
function setup() {
  return {
    input: [{ bands: ["B04", "B08", "dataMask"] }],
    output: { bands: 4, sampleType: "UINT8" }
  };
}
function evaluatePixel(samples) {
  const denominator = samples.B08 + samples.B04;
  if (samples.dataMask === 0 || denominator === 0) return [0, 0, 0, 0];
  const ndvi = (samples.B08 - samples.B04) / denominator;
  const value = Math.max(0, Math.min(1, (ndvi + 0.1) / 1.0));
  const brown = [139, 90, 60];
  const ochre = [193, 161, 74];
  const green = [47, 74, 43];
  const from = value < 0.5 ? brown : ochre;
  const to = value < 0.5 ? ochre : green;
  const mix = value < 0.5 ? value * 2 : (value - 0.5) * 2;
  return [
    Math.round(from[0] + (to[0] - from[0]) * mix),
    Math.round(from[1] + (to[1] - from[1]) * mix),
    Math.round(from[2] + (to[2] - from[2]) * mix),
    255
  ];
}`;
}

function paeth(left: number, above: number, upperLeft: number) {
  const estimate = left + above - upperLeft;
  const leftDistance = Math.abs(estimate - left);
  const aboveDistance = Math.abs(estimate - above);
  const upperLeftDistance = Math.abs(estimate - upperLeft);
  if (leftDistance <= aboveDistance && leftDistance <= upperLeftDistance) {
    return left;
  }
  return aboveDistance <= upperLeftDistance ? above : upperLeft;
}

function pngCrc32(buffer: Buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function validateNdviPng(image: Buffer) {
  if (
    image.length < 33 ||
    !image.subarray(0, pngSignature.length).equals(pngSignature)
  ) {
    throw new CdseRequestError("Copernicus returned an invalid PNG image");
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let sawEnd = false;
  const imageData: Buffer[] = [];

  for (let offset = 8; offset + 12 <= image.length; ) {
    const chunkLength = image.readUInt32BE(offset);
    const chunkEnd = offset + 12 + chunkLength;
    if (chunkEnd > image.length) {
      throw new CdseRequestError("Copernicus returned a truncated PNG image");
    }
    const chunkType = image.toString("ascii", offset + 4, offset + 8);
    const chunkData = image.subarray(offset + 8, offset + 8 + chunkLength);
    const storedCrc = image.readUInt32BE(offset + 8 + chunkLength);
    const actualCrc = pngCrc32(image.subarray(offset + 4, offset + 8 + chunkLength));
    if (storedCrc !== actualCrc) {
      throw new CdseRequestError("Copernicus returned a corrupt PNG image");
    }
    if (chunkType === "IHDR" && chunkLength === 13) {
      width = chunkData.readUInt32BE(0);
      height = chunkData.readUInt32BE(4);
      bitDepth = chunkData[8];
      colorType = chunkData[9];
      interlace = chunkData[12];
    } else if (chunkType === "IDAT") {
      imageData.push(chunkData);
    } else if (chunkType === "IEND") {
      sawEnd = true;
      break;
    }
    offset = chunkEnd;
  }

  if (
    !sawEnd ||
    !width ||
    !height ||
    width > 4096 ||
    height > 4096 ||
    bitDepth !== 8 ||
    colorType !== 6 ||
    interlace !== 0 ||
    imageData.length === 0
  ) {
    throw new CdseRequestError("Copernicus returned an unsupported PNG image");
  }

  const bytesPerPixel = 4;
  const rowLength = width * bytesPerPixel;
  let decoded: Buffer;
  try {
    decoded = inflateSync(Buffer.concat(imageData), {
      maxOutputLength: height * (rowLength + 1),
    });
  } catch {
    throw new CdseRequestError("Copernicus returned a corrupt PNG image");
  }
  if (decoded.length !== height * (rowLength + 1)) {
    throw new CdseRequestError("Copernicus returned a corrupt PNG image");
  }

  const pixels = Buffer.alloc(height * rowLength);
  let hasVisiblePixel = false;
  for (let y = 0; y < height; y += 1) {
    const decodedRowOffset = y * (rowLength + 1);
    const filter = decoded[decodedRowOffset];
    const rowOffset = y * rowLength;
    if (filter > 4) {
      throw new CdseRequestError("Copernicus returned a corrupt PNG image");
    }
    for (let x = 0; x < rowLength; x += 1) {
      const raw = decoded[decodedRowOffset + 1 + x];
      const left = x >= bytesPerPixel ? pixels[rowOffset + x - bytesPerPixel] : 0;
      const above = y > 0 ? pixels[rowOffset - rowLength + x] : 0;
      const upperLeft =
        y > 0 && x >= bytesPerPixel
          ? pixels[rowOffset - rowLength + x - bytesPerPixel]
          : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = above;
      else if (filter === 3) predictor = Math.floor((left + above) / 2);
      else if (filter === 4) predictor = paeth(left, above, upperLeft);
      const value = (raw + predictor) & 0xff;
      pixels[rowOffset + x] = value;
      if (x % bytesPerPixel === 3 && value > 0) hasVisiblePixel = true;
    }
  }
  if (!hasVisiblePixel) throw new CdseNoImageError();
  return { width, height };
}

function dateTimeRange(date: string) {
  return {
    from: `${date}T00:00:00Z`,
    to: `${date}T23:59:59Z`,
  };
}

async function authorizedJson(
  url: string,
  body: unknown,
  fetcher: Fetcher,
  timeoutMs: number,
  accept = "application/json",
) {
  const token = await getToken(fetcher, Date.now(), timeoutMs);
  const response = await request(
    url,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: accept,
      },
      body: JSON.stringify(body),
    },
    fetcher,
    timeoutMs,
  );
  if (response.status === 401 || response.status === 403) {
    throw new CdseAuthError("Copernicus authentication failed", response.status);
  }
  if (!response.ok) {
    if (response.status === 404) throw new CdseNoImageError();
    throw new CdseRequestError(
      "Copernicus rejected the data request",
      response.status,
    );
  }
  try {
    return await response.json();
  } catch {
    throw new CdseRequestError("Copernicus returned an invalid JSON response");
  }
}

export async function fetchNdviPng(
  bbox: NDVIBbox,
  date: string,
  fetcher: Fetcher = fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Buffer> {
  if (!isValidDate(date)) {
    throw new CdseRequestError("A valid image date is required");
  }
  const token = await getToken(fetcher, Date.now(), timeoutMs);
  const response = await request(
    PROCESS_URL,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "image/png",
      },
      body: JSON.stringify({
        input: {
          bounds: {
            bbox,
            properties: {
              crs: "http://www.opengis.net/def/crs/EPSG/0/4326",
            },
          },
          data: [
            {
              type: "sentinel-2-l2a",
              dataFilter: {
                timeRange: dateTimeRange(date),
                maxCloudCoverage: 30,
              },
            },
          ],
        },
        output: {
          width: 800,
          height: 600,
          responses: [
            {
              identifier: "default",
              format: { type: "image/png" },
            },
          ],
        },
        evalscript: ndviEvalscript(),
      }),
    },
    fetcher,
    timeoutMs,
  );
  if (response.status === 401 || response.status === 403) {
    throw new CdseAuthError("Copernicus authentication failed", response.status);
  }
  if (response.status === 404 || response.status === 204) {
    throw new CdseNoImageError();
  }
  if (!response.ok) {
    throw new CdseRequestError(
      "Copernicus rejected the image request",
      response.status,
    );
  }
  const contentType = response.headers.get("content-type");
  if (contentType && !contentType.toLowerCase().includes("image/png")) {
    throw new CdseRequestError("Copernicus returned a non-PNG image response");
  }
  let image: Buffer;
  try {
    image = Buffer.from(await response.arrayBuffer());
  } catch {
    throw new CdseRequestError("Copernicus image response could not be read");
  }
  if (image.length === 0) throw new CdseNoImageError();
  validateNdviPng(image);
  return image;
}

export async function listAvailableDates(
  bbox: NDVIBbox,
  from: string,
  to: string,
  fetcher: Fetcher = fetch,
  now = Date.now(),
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<string[]> {
  if (!isValidDate(from) || !isValidDate(to) || from > to) {
    throw new CdseRequestError("A valid catalog date range is required");
  }
  const cacheKey = `${bbox.join(",")}|${from}|${to}`;
  const cached = catalogCache.get(cacheKey);
  if (cached && cached.expiresAt > now) return [...cached.dates];

  const search = {
    bbox,
    datetime: `${from}T00:00:00Z/${to}T23:59:59Z`,
    collections: ["sentinel-2-l2a"],
    limit: 100,
    filter: "eo:cloud_cover <= 30",
  };
  const features: unknown[] = [];
  let next: string | number | undefined;
  for (let page = 0; page < 20; page += 1) {
    const payload = await authorizedJson(
      CATALOG_URL,
      { ...search, ...(next === undefined ? {} : { next }) },
      fetcher,
      timeoutMs,
      "application/geo+json",
    );
    if (!payload || typeof payload !== "object") {
      throw new CdseRequestError(
        "Copernicus returned an invalid catalog response",
      );
    }
    const pageFeatures = (payload as { features?: unknown }).features;
    if (!Array.isArray(pageFeatures)) {
      throw new CdseRequestError(
        "Copernicus returned an invalid catalog response",
      );
    }
    features.push(...pageFeatures);
    const context = (payload as { context?: unknown }).context;
    const nextValue =
      context && typeof context === "object"
        ? (context as { next?: unknown }).next
        : undefined;
    if (nextValue === undefined) {
      next = undefined;
      break;
    }
    if (
      (typeof nextValue !== "number" && typeof nextValue !== "string") ||
      (typeof nextValue === "number" && !Number.isFinite(nextValue))
    ) {
      throw new CdseRequestError(
        "Copernicus returned an invalid catalog page token",
      );
    }
    if (page === 19) {
      throw new CdseRequestError("Copernicus catalog result limit was exceeded");
    }
    next = nextValue;
  }
  const dates = [
    ...new Set(
      features.flatMap((feature: unknown) => {
        if (!feature || typeof feature !== "object") return [];
        const properties = (feature as { properties?: unknown }).properties;
        if (!properties || typeof properties !== "object") return [];
        const datetime = (properties as { datetime?: unknown }).datetime;
        if (typeof datetime !== "string") return [];
        const date = datetime.slice(0, 10);
        return isValidDate(date) ? [date] : [];
      }),
    ),
  ].sort();
  catalogCache.set(cacheKey, {
    expiresAt: now + CATALOG_CACHE_MS,
    dates,
  });
  return [...dates];
}

const statisticsEvalscript = `//VERSION=3
function setup() {
  return {
    input: [{ bands: ["B04", "B08", "dataMask"] }],
    output: [
      { id: "ndvi", bands: 1, sampleType: "FLOAT32" },
      { id: "dataMask", bands: 1 }
    ]
  };
}
function evaluatePixel(samples) {
  const denominator = samples.B08 + samples.B04;
  const ndvi = denominator === 0 ? 0 : (samples.B08 - samples.B04) / denominator;
  return {
    ndvi: [ndvi],
    dataMask: [samples.dataMask * (denominator === 0 ? 0 : 1)]
  };
}`;

export async function fetchAverageNdvi(
  bbox: NDVIBbox,
  date: string,
  fetcher: Fetcher = fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<number | undefined> {
  if (!isValidDate(date)) return undefined;
  const from = `${date}T00:00:00Z`;
  const nextDay = new Date(`${date}T00:00:00Z`);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  const until = nextDay.toISOString().slice(0, 10) + "T00:00:00Z";
  const payload = await authorizedJson(
    STATISTICS_URL,
    {
      input: {
        bounds: {
          bbox,
          properties: {
            crs: "http://www.opengis.net/def/crs/EPSG/0/4326",
          },
        },
        data: [
          {
            type: "sentinel-2-l2a",
            dataFilter: { maxCloudCoverage: 30 },
          },
        ],
      },
      aggregation: {
        timeRange: { from, to: until },
        aggregationInterval: { of: "P1D" },
        evalscript: statisticsEvalscript,
        resx: 10,
        resy: 10,
      },
    },
    fetcher,
    timeoutMs,
  );
  if (!payload || typeof payload !== "object") return undefined;
  const intervals = (payload as { data?: unknown }).data;
  if (!Array.isArray(intervals) || intervals.length === 0) return undefined;
  const first = intervals[0] as {
    outputs?: {
      ndvi?: { bands?: { B0?: { stats?: { mean?: unknown } } } };
    };
  };
  const mean = first.outputs?.ndvi?.bands?.B0?.stats?.mean;
  return typeof mean === "number" && Number.isFinite(mean) ? mean : undefined;
}

export function resetCdseServiceCaches() {
  tokenCache = undefined;
  tokenRequest = undefined;
  catalogCache.clear();
}

export function normalizeCdseRegion(region: string) {
  return region
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("en")
    .trim();
}

export const cdseEndpoints = {
  token: TOKEN_URL,
  process: PROCESS_URL,
  catalog: CATALOG_URL,
  statistics: STATISTICS_URL,
};
