import type {
  CropRecommendation,
  Farm,
  StoredIrrigationDraft,
  StoredPolicyOptimizationRequest,
  NDVIResult,
} from "@/types";
import { API_BASE_URL } from "@/lib/apiConfig";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}/api${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });

  if (!response.ok) {
    throw new Error(`API request failed with status ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export interface ApiHealth {
  status: string;
  source: "mock";
}

export function getHealth(): Promise<ApiHealth> {
  return request<ApiHealth>("/health");
}

export function getFarms(): Promise<{ data: Farm[]; source: "mock" }> {
  return request("/farms");
}

export function getCropRecommendations(input: {
  region: string;
  soilType: string;
  availableWaterM3: number;
}): Promise<{ data: CropRecommendation[]; source: "mock" }> {
  return request("/crops/recommend", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function optimizeIrrigation(
  input: StoredPolicyOptimizationRequest,
  managerToken: string,
): Promise<{ data: StoredIrrigationDraft; source: string }> {
  return request("/irrigation/optimize", {
    method: "POST",
    headers: { Authorization: `Bearer ${managerToken}` },
    body: JSON.stringify(input),
  });
}

export function getNDVI(): Promise<{ data: NDVIResult[]; source: "mock" }> {
  return request("/monitoring/ndvi");
}
