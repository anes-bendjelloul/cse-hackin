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
