export type NDVIBbox = [west: number, south: number, east: number, north: number];

export interface NDVIRegionConfig {
  displayName: string;
  bbox: NDVIBbox | null;
}

export const ndviRegions = new Map<string, NDVIRegionConfig>([
  [
    "mostaganem",
    {
      displayName: "Mostaganem",
      // PLACEHOLDER — confirm before using: small box around the supplied point (35.94, 0.24).
      bbox: [0.235, 35.935, 0.245, 35.945],
    },
  ],
  [
    "setif",
    {
      displayName: "Sétif",
      // TODO: fill from the rectangle drawn in Copernicus Browser.
      bbox: null,
    },
  ],
  [
    "biskra",
    {
      displayName: "Biskra",
      // TODO: fill from the rectangle drawn in Copernicus Browser.
      bbox: null,
    },
  ],
  [
    "tiaret",
    {
      displayName: "Tiaret",
      // TODO: fill from the rectangle drawn in Copernicus Browser.
      bbox: null,
    },
  ],
]);

export function normalizeNDVIRegion(region: string) {
  return region
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("en")
    .trim();
}
