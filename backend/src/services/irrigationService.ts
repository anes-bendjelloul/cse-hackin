import { saveDraft } from "./quotaStore.js";
import { proposeAllocation } from "./irrigation.js";
import { eligiblePlots, getPolicy } from "./aquaData.js";
import { db, transaction, audit } from "./aquaDatabase.js";
export { eligiblePlots } from "./aquaData.js";

export function optimizeIrrigation(
  input: {
    poolId: string;
    day: string;
    availableWaterM3?: number;
    minimumCoverage?: number;
  },
  actor = "manager",
) {
  return transaction(() => {
    const { poolId, day } = input;
    const policy = getPolicy(poolId, day);
    // Keep the original request compatible while recording changes as a policy revision.
    const water = input.availableWaterM3 ?? policy.availableWaterM3;
    const alpha = input.minimumCoverage ?? policy.minimumCoverage;
    if (water !== policy.availableWaterM3 || alpha !== policy.minimumCoverage) {
      db.prepare(
        "UPDATE policies SET water=?,alpha=?,revision=revision+1 WHERE pool_id=? AND day=?",
      ).run(water, alpha, poolId, day);
      audit(actor, "policy.updated", poolId, day, {
        availableWaterM3: water,
        minimumCoverage: alpha,
      });
    }
    const plots = eligiblePlots(poolId, day);
    return saveDraft(
      proposeAllocation(poolId, day, water, alpha, plots),
      plots,
      actor,
    );
  });
}
