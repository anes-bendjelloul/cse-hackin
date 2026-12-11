import { AppError } from "../utils/appError.js";
export const stageSource = "https://www.fao.org/4/s2022e/s2022e07.htm";
export const stageVersion = "fao-short-season-v1";
export const stageProfiles: Record<string, { days: number[]; kc: number[] }> = {
  tomato: { days: [30, 40, 40, 25], kc: [0.45, 0.75, 1.15, 0.8] },
  potato: { days: [25, 30, 30, 20], kc: [0.45, 0.75, 1.15, 0.85] },
  wheat: { days: [15, 25, 50, 30], kc: [0.35, 0.75, 1.15, 0.45] },
};
export const stageNames = [
  "initial",
  "development",
  "mid_season",
  "late_season",
];
export function shiftDate(day: string, offset: number) {
  return new Date(Date.parse(day) + offset * 86400000)
    .toISOString()
    .slice(0, 10);
}
export function dayCount(start: string, end: string) {
  return (Date.parse(end) - Date.parse(start)) / 86400000;
}
export function stageAt(
  crop: string,
  planted: string,
  day: string,
  schedule = stageProfiles[crop],
) {
  if (!schedule) throw new AppError("Crop stage profile is unavailable", 422);
  let age = dayCount(planted, day);
  if (age < 0) throw new AppError("Day precedes active planting", 422);
  for (let i = 0; i < schedule.days.length; i++) {
    if (age < schedule.days[i])
      return {
        stage: stageNames[i],
        cropCoefficient: schedule.kc[i],
        ageDays: dayCount(planted, day),
      };
    age -= schedule.days[i];
  }
  throw new AppError("Day exceeds the reviewed crop-stage schedule", 422);
}
