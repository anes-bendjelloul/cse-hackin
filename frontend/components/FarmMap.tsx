"use client";

import dynamic from "next/dynamic";
import type { Farm } from "@/types";

const FarmMapCanvas = dynamic(() => import("@/components/FarmMapCanvas"), {
  ssr: false,
  loading: () => <div className="map-frame loading-state">Loading map…</div>,
});

export function FarmMap({ farms }: { farms: Farm[] }) {
  const located = farms.filter(
    (farm) =>
      Number.isFinite(farm.latitude) &&
      Number.isFinite(farm.longitude) &&
      farm.latitude !== null &&
      farm.longitude !== null,
  );

  return (
    <div>
      <div className="map-frame">
        <FarmMapCanvas farms={located} />
      </div>
      <div className="map-legend">
        <span>{located.length} of {farms.length} plots have saved coordinates</span>
        <span>Map tiles by OpenStreetMap</span>
      </div>
    </div>
  );
}
