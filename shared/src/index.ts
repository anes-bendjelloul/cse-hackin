export interface Farm {
  id: string;
  name: string;
  region: string;
  latitude: number;
  longitude: number;
  areaHectares: number;
  soilType: string;
  crop: string;
  availableWaterM3: number;
}

export interface CropRecommendation {
  crop: string;
  suitabilityScore: number;
  reasons: string[];
}

export interface IrrigationAllocation {
  farmId: string;
  crop: string;
  requestedWaterM3: number;
  allocatedWaterM3: number;
  priority: number;
}

export interface NDVIResult {
  region: string;
  date: string;
  averageNDVI: number;
  imageUrl?: string;
}

export interface IrrigationDraftRequest {
  poolId: string;
  day: string;
  availableWaterM3: number;
  minimumCoverage: number;
}

export interface IrrigationDraft extends IrrigationDraftRequest {
  draft: true;
  status: "optimal" | "no_demand" | "infeasible_fallback";
  plots: Array<{
    plotId: string;
    farmerId: string;
    crop: string;
    priority: number;
    demandM3: number;
    allocatedM3: number;
    baselineM3: number;
  }>;
  farmers: Array<{ farmerId: string; demandM3: number; allocatedM3: number }>;
  demandM3: number;
  allocatedM3: number;
  unusedM3: number;
  unmetM3: number;
  weightedShortage: number;
  baselineWeightedShortage: number;
}

export interface StoredIrrigationDraft extends IrrigationDraft {
  draftId: string;
}

export interface QuotaPublication {
  draftId: string;
  poolId: string;
  day: string;
  publishedAt: string;
  emergencyApproved: boolean;
}

export interface FarmerQuota extends QuotaPublication {
  farmerId: string;
  allocatedM3: number;
  plots: Array<{ plotId: string; crop: string; allocatedM3: number }>;
}

export interface AquaQuotaUser {
  id: string;
  name: string;
  role: "manager" | "farmer";
}
export interface ResourcePool {
  id: string;
  name: string;
  revision: number;
  source: string;
}
export interface RegisteredPlot {
  plotId: string;
  poolId: string;
  farmerId: string;
  crop: string;
  areaHa: number;
  efficiency: number;
  active: boolean;
}
export interface DailyDemandInput {
  cropCoefficient: number;
  referenceEtMm: number;
  effectiveRainMm: number;
  source: string;
  assumptions: string;
}
export interface AllocationPolicy {
  availableWaterM3: number;
  minimumCoverage: number;
  priorities: Record<string, number>;
  revision: number;
}

export type StoredPolicyOptimizationRequest = Pick<
  IrrigationDraftRequest,
  "poolId" | "day"
> &
  Partial<Pick<IrrigationDraftRequest, "availableWaterM3" | "minimumCoverage">>;
