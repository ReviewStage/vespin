import { sandboxOwnersNamed } from "@repo/database/models/sandbox-owners";
import {
  recordUsageCharges,
  type UsageCharge,
  unsentChargeIdsOf,
} from "@repo/database/models/usage-charges";
import { USAGE_KIND } from "@repo/database/usage-vocabulary";
import { type SandboxSession, SESSION_END } from "@repo/sandbox/vercel-usage";
import { Effect } from "effect";
import { pricedSession } from "./sandbox-session-price.js";

const NAMED_IN_LOG = 5;

interface SandboxSessionChargeRun {
  readonly ended: number;
  readonly charged: number;
  readonly unowned: number;
  readonly unpriced: number;
  readonly unsentIds: readonly string[];
}

export const chargedSessions = Effect.fn("web/chargedSandboxSessions")(function* (
  sessions: readonly SandboxSession[],
) {
  const ended = sessions.filter((session) => session.ended !== undefined);
  const names = new Set(ended.flatMap((session) => session.sandboxName ?? []));
  const owners = yield* sandboxOwnersNamed([...names]);
  const charges: UsageCharge[] = [];
  const unowned: string[] = [];
  const unpricedRegions = new Set<string>();
  let unpriced = 0;
  let unstopped = 0;

  for (const session of ended) {
    const owner = owners.get(session.sandboxName ?? "");
    const priced = pricedSession(session);

    if (owner === undefined) {
      unowned.push(session.sandboxName ?? session.id);
    } else if (priced === undefined) {
      unpriced += 1;
      unpricedRegions.add(session.region);
    } else if (session.stoppedAt === undefined) {
      unstopped += 1;
    } else {
      charges.push({
        organizationId: owner.organizationId,
        userId: owner.userId,
        kind: USAGE_KIND.SANDBOX_SESSION,
        sourceId: session.id,
        figures: { sandboxName: owner.sandboxName, ...priced.figures },
        amountMicroUsd: priced.amountMicroUsd,
        occurredAt: new Date(session.stoppedAt),
      });
    }
  }

  const charged = yield* recordUsageCharges(charges);

  const unsentIds = yield* unsentChargeIdsOf(
    USAGE_KIND.SANDBOX_SESSION,
    charges.map((charge) => charge.sourceId),
  );

  if (unowned.length > 0) {
    yield* Effect.logWarning(
      `sandbox sessions with no owner passed by: ${unowned.length}, such as ${unowned.slice(0, NAMED_IN_LOG).join(", ")}`,
    );
  }

  if (unpriced > 0) {
    yield* Effect.logWarning(
      `sandbox sessions in a region with no rate passed by: ${unpriced}, in ${[...unpricedRegions].join(", ")}`,
    );
  }

  if (unstopped > 0) {
    yield* Effect.logWarning(`ended sandbox sessions with no stop time passed by: ${unstopped}`);
  }

  const run: SandboxSessionChargeRun = {
    ended: ended.length,
    charged,
    unowned: unowned.length,
    unpriced,
    unsentIds,
  };

  return run;
});

export function figuresAwaited(session: SandboxSession): boolean {
  return (
    session.ended !== undefined &&
    (session.stoppedAt === undefined ||
      (session.ended === SESSION_END.STOPPED &&
        (session.activeCpuMs === undefined || session.networkTransfer === undefined)))
  );
}
