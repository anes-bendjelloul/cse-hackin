import type {
  NDVICompare,
  NDVIResult,
  NDVIUnavailable,
} from "@dzagri/shared";
import { API_BASE_URL } from "@/lib/apiConfig";

export type NDVIResponse<T> = T | NDVIUnavailable;

export interface NDVIRegion {
  region: string;
  dates: string[];
}

export interface NDVIStatus {
  liveEnabled: boolean;
  credentialsConfigured: boolean;
  regionsWithBbox: string[];
}

async function request<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}/api/monitoring${path}`, {
    ...init,
    cache: "no-store",
  });
  const text = await response.text();
  let payload: unknown;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = text;
  }
  if (!response.ok) {
    const message =
      payload && typeof payload === "object" && "error" in payload &&
      typeof payload.error === "string"
        ? payload.error
        : `The monitoring request failed (${response.status}).`;
    throw new Error(message);
  }
  return payload as T;
}

function absoluteImageUrl(result: NDVIResult): NDVIResult {
  return {
    ...result,
    imageUrl: new URL(result.imageUrl, `${API_BASE_URL}/`).toString(),
  };
}

function withAbsoluteImages(value: NDVICompare): NDVICompare {
  return {
    ...value,
    before: absoluteImageUrl(value.before),
    after: absoluteImageUrl(value.after),
  };
}

export function getRegions(): Promise<NDVIRegion[]> {
  return request("/ndvi/regions");
}

export function getNDVIStatus(): Promise<NDVIStatus> {
  return request("/ndvi/status");
}

export async function refreshNDVI(
  region: string,
  date?: string,
): Promise<NDVIResponse<NDVIResult>> {
  const result = await request<NDVIResponse<NDVIResult>>("/ndvi/refresh", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ region, ...(date ? { date } : {}) }),
  });
  return "status" in result ? result : absoluteImageUrl(result);
}

export async function getNDVI(
  region: string,
  date?: string,
): Promise<NDVIResponse<NDVIResult>> {
  const query = new URLSearchParams({ region });
  if (date) query.set("date", date);
  const result = await request<NDVIResponse<NDVIResult>>(
    `/ndvi?${query.toString()}`,
  );
  return "status" in result ? result : absoluteImageUrl(result);
}

export async function compareNDVI(
  region: string,
  from: string,
  to: string,
): Promise<NDVIResponse<NDVICompare>> {
  const query = new URLSearchParams({ region, from, to });
  const result = await request<NDVIResponse<NDVICompare>>(
    `/ndvi/compare?${query.toString()}`,
  );
  return "status" in result ? result : withAbsoluteImages(result);
}
