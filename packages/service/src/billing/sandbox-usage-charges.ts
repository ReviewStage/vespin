import { sandboxOwnersNamed } from "@repo/database/models/sandbox-owners";
import { recordUsageCharges, type UsageCharge } from "@repo/database/models/usage-charges";
import { USAGE_KIND } from "@repo/database/usage-vocabulary";
import { Effect } from "effect";
import type { SandboxUsageRecord } from "./sandbox-usage-meter.js";

const NAMED_IN_LOG = 5;

export const chargedUsage = Effect.fn("web/chargedSandboxUsage")(function* (
  records: readonly SandboxUsageRecord[],
) {
  const owners = yield* sandboxOwnersNamed([
    ...new Set(records.map((record) => record.sandboxName)),
  ]);

  const charges: UsageCharge[] = [];
  const unowned: string[] = [];

  for (const { sandboxName, billedMinutes, figures, ...charge } of records) {
    const owner = owners.get(sandboxName);

    if (owner === undefined) {
      unowned.push(sandboxName);
    } else {
      charges.push({
        ...charge,
        organizationId: owner.organizationId,
        userId: owner.userId,
        kind: USAGE_KIND.SANDBOX_SESSION,
        figures: { ...figures, sandboxName, billedMinutes },
      });
    }
  }

  const charged = yield* recordUsageCharges(charges);

  if (unowned.length > 0) {
    yield* Effect.logWarning(
      `sandbox usage with no owner passed by: ${unowned.length}, such as ${unowned.slice(0, NAMED_IN_LOG).join(", ")}`,
    );
  }

  return { charged };
});
