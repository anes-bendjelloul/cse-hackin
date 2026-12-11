import type { IrrigationAllocation } from "@dzagri/shared";
import type { IrrigationOptimizationRequest } from "../models/schemas.js";

export function optimizeIrrigation(
  input: IrrigationOptimizationRequest,
): IrrigationAllocation[] {
  return input.allocations.map((allocation) => ({
    ...allocation,
    allocatedWaterM3: 0,
  }));
}
