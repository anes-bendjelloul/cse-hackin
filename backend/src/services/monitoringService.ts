import type { NDVIResult } from "@dzagri/shared";

export function getMockNDVI(): NDVIResult[] {
  return [
    {
      region: "Demo Region",
      date: "2000-01-01",
      averageNDVI: 0,
    },
  ];
}
