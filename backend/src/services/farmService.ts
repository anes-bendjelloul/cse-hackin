import type { Farm } from "@dzagri/shared";

const mockFarms: Farm[] = [
  {
    id: "demo-farm-1",
    name: "Demo Farm",
    region: "Demo Region",
    latitude: 0,
    longitude: 0,
    areaHectares: 0,
    soilType: "Placeholder soil",
    crop: "Unspecified",
    availableWaterM3: 0,
  },
];

export function getFarms(): Farm[] {
  return mockFarms;
}
