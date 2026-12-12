export interface NDVIResult {
  region: string;
  date: string;
  averageNDVI?: number;
  imageUrl: string;
  source: "prepared" | "live" | "mock";
  satellite: "Sentinel-2 L2A";
  cloudCoverPercent?: number;
  fallbackReason?:
    | "live_disabled"
    | "no_credentials"
    | "auth_failed"
    | "no_image"
    | "timeout"
    | "error";
}

export interface NDVIUnavailable {
  status: "unavailable";
  message: string;
}

export interface NDVICompare {
  region: string;
  before: NDVIResult;
  after: NDVIResult;
  change?: number;
}
