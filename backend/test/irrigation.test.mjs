import assert from 'node:assert/strict'
import test from 'node:test'
import { proposeAllocation } from '../src/services/irrigation.ts'

// Synthetic scenario from report p. 5. Weather and coefficients are demo assumptions.
const plots = ['tomato', 'potato', 'wheat'].map((crop, i) => ({
  plotId: String(i), farmerId: 'F' + i, poolId: 'demo', day: '2026-12-11', crop,
  areaHa: [0.8, 0.7, 0.5][i], cropCoefficient: 1, referenceEtMm: 4,
  effectiveRainMm: 0, efficiency: 0.8, priority: 3 - i
}))
const plan = (water, inputs = plots) => proposeAllocation('demo', '2026-12-11', water, 0.6, inputs)

for (const [water, expected] of [[0,[0,0,0]], [50,[20,17.5,12.5]], [60,[24,21,15]],
  [75,[39,21,15]], [100,[40,35,25]], [120,[40,35,25]]]) {
  test('daily budget ' + water, () => {
    const result = plan(water)
    assert.deepEqual(result.plots.map(p => p.allocatedM3), expected)
    assert.equal(result.status, water < 60 ? 'infeasible_fallback' : 'optimal')
    if (water === 75) {
      assert.equal(result.weightedShortage, 41)
      assert.equal(result.baselineWeightedShortage, 53.75)
    }
  })
}

test('aggregates plots by owner and handles rain-satisfied demand', () => {
  const inputs = plots.map(p => ({ ...p, farmerId: 'same' }))
  assert.deepEqual(plan(75, inputs).farmers, [{ farmerId: 'same', demandM3: 100, allocatedM3: 75 }])
  assert.equal(plan(75, inputs.map(p => ({ ...p, effectiveRainMm: 4 }))).status, 'no_demand')
})

test('rejects incompatible scope, duplicates and invalid numerical inputs', () => {
  for (const change of [{ poolId: 'other' }, { day: '2026-12-12' }, { efficiency: 0 },
    { priority: -1 }, { areaHa: NaN }]) {
    assert.throws(() => plan(75, [{ ...plots[0], ...change }]))
  }
  assert.throws(() => plan(75, [plots[0], plots[0]]))
  assert.throws(() => plan(-1))
})
