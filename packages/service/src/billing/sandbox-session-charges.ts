import { sandboxOwnersNamed } from "@repo/database/models/sandbox-owners";
import {
  recordUsageCharges,
  type UsageCharge,
  unsentChargeIdsOf,
} from "@repo/database/models/usage-charges";
import { USAGE_KIND } from "@repo/database/usage-vocabulary";
import type { InstaboxUsageWindow } from "@repo/sandbox/instabox-usage";
import { type SandboxSession, SESSION_END } from "@repo/sandbox/vercel-usage";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Effect } from "effect";
import {
  hasBillableInstaboxUsage,
  pricedInstaboxUsage,
  pricedSession,
} from "./sandbox-session-price.js";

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

  for (const session of ended) {
    const owner = owners.get(session.sandboxName ?? "");
    const priced = pricedSession(session);

    if (owner === undefined) {
      unowned.push(session.sandboxName ?? session.id);
    } else if (priced === undefined) {
      unpriced += 1;
      unpricedRegions.add(session.region);
    } else {
      charges.push({
        organizationId: owner.organizationId,
        userId: owner.userId,
        kind: USAGE_KIND.SANDBOX_SESSION,
        sourceId: session.id,
        figures: { sandboxName: owner.sandboxName, ...priced.figures },
        amountMicroUsd: priced.amountMicroUsd,
        occurredAt: new Date(session.stoppedAt ?? session.createdAt),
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
    session.ended === SESSION_END.STOPPED &&
    (session.activeCpuMs === undefined || session.networkTransfer === undefined)
  );
}

export function instaboxHourSourceId(sandboxName: string, hourStart: Date): string {
  return `${SANDBOX_PROVIDER.INSTABOX}:${sandboxName}:${hourStart.toISOString()}`;
}

export const chargedInstaboxWindows = Effect.fn("web/chargedInstaboxUsage")(function* (
  sandboxName: string,
  windows: readonly InstaboxUsageWindow[],
) {
  const billable = windows.filter(hasBillableInstaboxUsage);

  if (billable.length === 0) {
    const empty: SandboxSessionChargeRun = {
      ended: 0,
      charged: 0,
      unowned: 0,
      unpriced: 0,
      unsentIds: [],
    };

    return empty;
  }

  const owners = yield* sandboxOwnersNamed([sandboxName]);
  const owner = owners.get(sandboxName);

  if (owner === undefined) {
    yield* Effect.logWarning(`instabox sandbox with no owner passed by: ${sandboxName}`);

    const unowned: SandboxSessionChargeRun = {
      ended: billable.length,
      charged: 0,
      unowned: billable.length,
      unpriced: 0,
      unsentIds: [],
    };

    return unowned;
  }

  const charges: UsageCharge[] = billable.map((window) => {
    const priced = pricedInstaboxUsage(window);

    return {
      organizationId: owner.organizationId,
      userId: owner.userId,
      kind: USAGE_KIND.SANDBOX_SESSION,
      sourceId: instaboxHourSourceId(sandboxName, window.from),
      figures: { sandboxName: owner.sandboxName, ...priced.figures },
      amountMicroUsd: priced.amountMicroUsd,
      occurredAt: window.from,
    };
  });

  const charged = yield* recordUsageCharges(charges);

  const unsentIds = yield* unsentChargeIdsOf(
    USAGE_KIND.SANDBOX_SESSION,
    charges.map((charge) => charge.sourceId),
  );

  const run: SandboxSessionChargeRun = {
    ended: billable.length,
    charged,
    unowned: 0,
    unpriced: 0,
    unsentIds,
  };

  return run;
});
