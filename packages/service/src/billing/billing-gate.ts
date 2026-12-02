import { workspaceMonthTotals } from "@repo/database/models/usage-charges";
import { workspaceBilling } from "@repo/database/models/workspace-billing";
import { workspaceOf } from "@repo/database/models/workspace-store";
import { withinIncludedUsage } from "@repo/database/usage-vocabulary";
import { BILLING_REFUSAL } from "@repo/features/billing-refusal-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { causeKind, unlessInterrupted } from "@repo/runtime/effect";
import { Clock, Duration, Effect, Option } from "effect";
import { billingRequired, type HostedRefusal } from "../http/http-effect.js";
import { BillingEnvironment } from "./billing-environment.js";

const WOULD_REFUSE = "billing.gate.would_refuse";

const GATE_READ_TIMEOUT = Duration.millis(300);

const BILLING_ROLES: ReadonlySet<string> = new Set([WORKSPACE_ROLE.OWNER, WORKSPACE_ROLE.ADMIN]);

export interface CloudStartStanding {
  readonly usageMicroUsd: number;
  readonly chargeable: boolean;
  readonly exempt: boolean;
}

export function admitsCloudStart(standing: CloudStartStanding): boolean {
  return standing.exempt || standing.chargeable || withinIncludedUsage(standing.usageMicroUsd);
}

export function exemptFromBilling(workspaceId: string, exemptWorkspaceId: string | undefined) {
  return exemptWorkspaceId !== undefined && workspaceId === exemptWorkspaceId;
}

const standingOf = (workspaceId: string) =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;

    const [billing, totals] = yield* Effect.all(
      [workspaceBilling(workspaceId), workspaceMonthTotals(workspaceId, new Date(now))],
      { concurrency: "unbounded" },
    );

    const row = Option.getOrUndefined(billing);

    return {
      usageMicroUsd: totals.reduce((total, kind) => total + kind.amountMicroUsd, 0),
      setUp: row?.stripeCustomerId != null,
      blocked: row?.blockedAt != null,
    };
  });

const refusalOf = (userId: string, workspaceId: string, blocked: boolean) =>
  Effect.map(workspaceOf(userId, workspaceId), (workspace) =>
    billingRequired(
      blocked ? BILLING_REFUSAL.BLOCKED : BILLING_REFUSAL.SET_UP,
      Option.match(workspace, {
        onNone: () => false,
        onSome: (held) => BILLING_ROLES.has(held.role),
      }),
    ),
  );

export const cloudStartGate = Effect.fn("web/cloudStartGate")(function* (
  userId: string,
  workspaceId: string,
) {
  const environment = yield* Effect.serviceOption(BillingEnvironment);

  if (Option.isNone(environment)) return undefined;
  const { live, exemptWorkspaceId } = environment.value;

  if (exemptFromBilling(workspaceId, exemptWorkspaceId)) return undefined;

  const refusal: HostedRefusal | undefined = yield* Effect.gen(function* () {
    const standing = yield* standingOf(workspaceId);
    const chargeable = standing.setUp && !standing.blocked;

    if (admitsCloudStart({ usageMicroUsd: standing.usageMicroUsd, chargeable, exempt: false })) {
      return undefined;
    }

    if (!live) {
      yield* Effect.logInfo(WOULD_REFUSE).pipe(
        Effect.annotateLogs({ workspaceId, monthTotalMicroUsd: standing.usageMicroUsd }),
      );

      return undefined;
    }

    return yield* refusalOf(userId, workspaceId, standing.blocked);
  }).pipe(
    Effect.timeout(GATE_READ_TIMEOUT),
    Effect.catchCause((cause) =>
      unlessInterrupted(cause, (other) =>
        Effect.as(
          Effect.logWarning(`the billing gate could not be read: ${causeKind(other)}`),
          undefined,
        ),
      ),
    ),
  );

  if (refusal !== undefined) return yield* Effect.fail(refusal);

  return undefined;
});
