import type {
  AquaQuotaUser,
  CropAssessment,
  CropAssessmentRequest,
  DailyDemandInput,
  Farm,
  FarmerQuota,
  IrrigationDraft,
  RegisteredPlot,
  ResourcePool,
  StoredIrrigationDraft,
  StoredPolicyOptimizationRequest,
} from "@/types";
import { API_BASE_URL } from "@/lib/apiConfig";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(
  path: string,
  token?: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE_URL}/api${path}`, {
    ...init,
    headers,
  });
  const bodyText = await response.text();
  let payload: unknown = null;
  if (bodyText) {
    try {
      payload = JSON.parse(bodyText) as unknown;
    } catch {
      payload = bodyText;
    }
  }

  if (!response.ok) {
    const body =
      payload && typeof payload === "object"
        ? (payload as { error?: unknown; details?: unknown })
        : undefined;
    const message =
      typeof body?.error === "string"
        ? body.error
        : `The API request failed (${response.status}).`;
    throw new ApiError(message, response.status, body?.details);
  }

  return payload as T;
}

export interface PlotPayload {
  crop: string;
  areaHa: number;
  efficiency: number;
  active: boolean;
  farmerId?: string;
}

export interface PlotConditionsInput {
  region: string;
  soilType?: string;
  soilPh?: number;
  drainage?: "well_drained" | "waterlogged" | "unknown";
  observedAt: string;
  source: string;
  assumptions: string;
  plantingWindows: Array<{
    cropId: "tomato" | "potato" | "wheat";
    start: string;
    end: string;
    source: string;
  }>;
}

export interface PlotConditionsRecord extends PlotConditionsInput {
  revision: number;
}

export interface DailyDemandPlot {
  plotId: string;
  farmerId: string;
  poolId: string;
  day: string;
  crop: string;
  areaHa: number;
  efficiency: number;
  cropCoefficient: number;
  referenceEtMm: number;
  effectiveRainMm: number;
  source: string;
  assumptions: string;
  demandM3: number;
}

export interface DailyDemandSummary {
  poolId: string;
  day: string;
  plots: DailyDemandPlot[];
  farmers: Array<{ farmerId: string; demandM3: number }>;
  demandM3: number;
}

export interface DailyPolicy {
  availableWaterM3: number;
  minimumCoverage: number;
  priorities: Record<string, number>;
  revision: number;
}

export interface PublishResult {
  draftId: string;
  poolId: string;
  day: string;
  publishedAt: string;
  emergencyApproved: boolean;
}

export interface CropConditionsResponse {
  data: PlotConditionsRecord | null;
}

export interface PoolMember extends AquaQuotaUser {
  active: boolean;
}

export function getHealth(): Promise<{ status: string; source: "mock" }> {
  return request("/health");
}

export function getCurrentUser(
  token: string,
): Promise<{ data: AquaQuotaUser }> {
  return request("/irrigation/me", token);
}

export function getFarms(
  token: string,
): Promise<{ data: Farm[]; source: "stored" }> {
  return request("/farms", token);
}

export function getPools(token: string): Promise<{ data: ResourcePool[] }> {
  return request("/irrigation/pools", token);
}

export function getPoolUsers(
  token: string,
  poolId: string,
): Promise<{ data: PoolMember[] }> {
  return request(`/irrigation/pools/${encodeURIComponent(poolId)}/users`, token);
}

export function getPoolPlots(
  token: string,
  poolId: string,
): Promise<{ data: RegisteredPlot[] }> {
  return request(
    `/irrigation/pools/${encodeURIComponent(poolId)}/plots`,
    token,
  );
}

export function createPlot(
  token: string,
  poolId: string,
  input: PlotPayload,
): Promise<{ data: RegisteredPlot }> {
  return request(`/irrigation/pools/${encodeURIComponent(poolId)}/plots`, token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updatePlot(
  token: string,
  plotId: string,
  input: Omit<PlotPayload, "farmerId">,
): Promise<{ data: Omit<RegisteredPlot, "poolId" | "farmerId"> }> {
  return request(`/irrigation/plots/${encodeURIComponent(plotId)}`, token, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function savePlotLocation(
  token: string,
  plotId: string,
  location: { latitude: number; longitude: number },
): Promise<{ data: { plotId: string; latitude: number; longitude: number } }> {
  return request(
    `/climate/plots/${encodeURIComponent(plotId)}/location`,
    token,
    { method: "PUT", body: JSON.stringify(location) },
  );
}

export function getPlotConditions(
  token: string,
  plotId: string,
): Promise<CropConditionsResponse> {
  return request(`/crops/plots/${encodeURIComponent(plotId)}/conditions`, token);
}

export function savePlotConditions(
  token: string,
  plotId: string,
  input: PlotConditionsInput,
): Promise<{ data: PlotConditionsRecord & { plotId: string } }> {
  return request(`/crops/plots/${encodeURIComponent(plotId)}/conditions`, token, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function getCropRecommendations(
  token: string,
  input: CropAssessmentRequest,
): Promise<{ data: CropAssessment; source: "rule_based" }> {
  return request("/crops/recommend", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function selectCrop(
  token: string,
  assessmentId: string,
  input: { cropId: string; acknowledgeLimitations: boolean },
): Promise<{ data: { plantingId: string; status: string; cropId: string } }> {
  return request(
    `/crops/assessments/${encodeURIComponent(assessmentId)}/select`,
    token,
    { method: "POST", body: JSON.stringify(input) },
  );
}

export function getDailyDemand(
  token: string,
  poolId: string,
  day: string,
): Promise<{ data: DailyDemandSummary }> {
  return request(
    `/irrigation/pools/${encodeURIComponent(poolId)}/demand/${encodeURIComponent(day)}`,
    token,
  );
}

export function savePlotDemand(
  token: string,
  plotId: string,
  day: string,
  input: DailyDemandInput,
): Promise<{ data: DailyDemandInput }> {
  return request(
    `/irrigation/plots/${encodeURIComponent(plotId)}/demand/${encodeURIComponent(day)}`,
    token,
    { method: "PUT", body: JSON.stringify(input) },
  );
}

export function getDailyPolicy(
  token: string,
  poolId: string,
  day: string,
): Promise<{ data: DailyPolicy }> {
  return request(
    `/irrigation/pools/${encodeURIComponent(poolId)}/policies/${encodeURIComponent(day)}`,
    token,
  );
}

export function saveDailyPolicy(
  token: string,
  poolId: string,
  day: string,
  input: {
    availableWaterM3: number;
    minimumCoverage: number;
    priorities: Record<string, number>;
  },
): Promise<{ data: DailyPolicy }> {
  return request(
    `/irrigation/pools/${encodeURIComponent(poolId)}/policies/${encodeURIComponent(day)}`,
    token,
    { method: "PUT", body: JSON.stringify(input) },
  );
}

export function optimizeIrrigation(
  token: string,
  input: StoredPolicyOptimizationRequest,
): Promise<{ data: StoredIrrigationDraft; source: string }> {
  return request("/irrigation/optimize", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function publishIrrigationDraft(
  token: string,
  draftId: string,
  approveEmergency = false,
): Promise<{ data: PublishResult; source: "stored" }> {
  return request(
    `/irrigation/drafts/${encodeURIComponent(draftId)}/publish`,
    token,
    {
      method: "POST",
      body: JSON.stringify(
        approveEmergency ? { approveEmergency: true } : {},
      ),
    },
  );
}

export function getMyQuota(
  token: string,
  poolId: string,
  day: string,
): Promise<{ data: FarmerQuota | null; source: "stored" }> {
  return request(
    `/irrigation/quotas/me?poolId=${encodeURIComponent(poolId)}&day=${encodeURIComponent(day)}`,
    token,
  );
}

export type IrrigationDraftResult = IrrigationDraft;