import type { IrrigationDraft } from "@dzagri/shared"

/** Daily inputs for one registered plot, assembled by the platform. */
export interface PlotInput {
  plotId: string
  farmerId: string
  poolId: string
  day: string
  crop: string
  areaHa: number
  cropCoefficient: number
  referenceEtMm: number
  effectiveRainMm: number
  efficiency: number
  priority: number
}

function nonnegative(value: number, name: string) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(name)
  return value
}

export function estimateDemand(plot: PlotInput) {
  const area = nonnegative(plot.areaHa, 'areaHa')
  const kc = nonnegative(plot.cropCoefficient, 'cropCoefficient')
  const et = nonnegative(plot.referenceEtMm, 'referenceEtMm')
  const rain = nonnegative(plot.effectiveRainMm, 'effectiveRainMm')
  if (!(plot.efficiency > 0 && plot.efficiency <= 1)) throw new RangeError('efficiency')
  return nonnegative(10 * area * Math.max(0, kc * et - rain) / plot.efficiency, 'daily demand')
}

/** Computes a draft for manager review. All volumes are cubic metres for day. */
export function proposeAllocation(poolId: string, day: string, availableWaterM3: number,
  minimumCoverage: number, plots: readonly PlotInput[]): IrrigationDraft {
  nonnegative(availableWaterM3, 'availableWaterM3')
  if (!(minimumCoverage >= 0 && minimumCoverage <= 1)) throw new RangeError('minimumCoverage')
  if (!poolId || !day || !plots.length) throw new Error('Expected a resource pool, day and plots')
  const seen = new Set<string>()
  const rows = plots.map(plot => {
    if (plot.poolId !== poolId || plot.day !== day) throw new Error('Plot outside allocation scope')
    if (!plot.farmerId || !plot.crop || !plot.plotId || seen.has(plot.plotId)) throw new Error('Invalid plot identity')
    seen.add(plot.plotId)
    if (!Number.isFinite(plot.priority) || plot.priority <= 0) throw new RangeError('priority')
    const demandM3 = estimateDemand(plot)
    return { plotId: plot.plotId, farmerId: plot.farmerId, crop: plot.crop, priority: plot.priority,
      demandM3, allocatedM3: minimumCoverage * demandM3, baselineM3: 0 }
  })
  const demandM3 = nonnegative(rows.reduce((sum, p) => sum + p.demandM3, 0), 'regional demand')
  const ratio = demandM3 ? Math.min(1, availableWaterM3 / demandM3) : 0
  const feasible = availableWaterM3 >= minimumCoverage * demandM3
  for (const row of rows) {
    row.baselineM3 = row.demandM3 * ratio
    if (!feasible) row.allocatedM3 = row.baselineM3
  }
  if (feasible) {
    let remaining = availableWaterM3 - rows.reduce((sum, p) => sum + p.allocatedM3, 0)
    // Each additional cubic metre reduces weighted shortage by the plot's priority.
    // Resolve equal priorities by plot ID so input order cannot change the plan.
    for (const row of [...rows].sort((a, b) => b.priority - a.priority || (a.plotId < b.plotId ? -1 : 1))) {
      const extra = Math.min(Math.max(0, remaining), row.demandM3 - row.allocatedM3)
      row.allocatedM3 += extra
      remaining -= extra
    }
  }
  const farmers = new Map<string, { farmerId: string, demandM3: number, allocatedM3: number }>()
  let weightedShortage = 0
  let baselineWeightedShortage = 0
  let allocatedM3 = 0
  for (const row of rows) {
    const farmer = farmers.get(row.farmerId) ?? { farmerId: row.farmerId, demandM3: 0, allocatedM3: 0 }
    farmer.demandM3 += row.demandM3
    farmer.allocatedM3 += row.allocatedM3
    farmers.set(row.farmerId, farmer)
    allocatedM3 += row.allocatedM3
    weightedShortage += row.priority * (row.demandM3 - row.allocatedM3)
    baselineWeightedShortage += row.priority * (row.demandM3 - row.baselineM3)
  }
  return { poolId, day, availableWaterM3, minimumCoverage, draft: true,
    status: demandM3 === 0 ? 'no_demand' : feasible ? 'optimal' : 'infeasible_fallback',
    plots: rows, farmers: [...farmers.values()], demandM3, allocatedM3,
    unusedM3: Math.max(0, availableWaterM3 - allocatedM3), unmetM3: Math.max(0, demandM3 - allocatedM3),
    weightedShortage, baselineWeightedShortage }
}
