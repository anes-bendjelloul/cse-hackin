import type {
  CropAssessment,
  CropAssessmentRequest,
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

export function getFarms(
  token: string,
): Promise<{ data: Farm[]; source: "stored" }> {
  return request("/farms", { headers: { Authorization: `Bearer ${token}` } });
}

export function getCropRecommendations(
  input: CropAssessmentRequest,
  token: string,
): Promise<{ data: CropAssessment; source: "rule_based" }> {
  return request("/crops/recommend", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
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
