import {
  earliestUnsentUsage,
  markUsageChargesSent,
  type UnsentUsageCharge,
  unsentUsageChargesOf,
} from "@repo/database/models/usage-charges";
import { workspaceBillings } from "@repo/database/models/workspace-billing";
import { Array as Arr, Clock, Duration, Effect } from "effect";
import { BillingEnvironment, type MetronomeAccount } from "./billing-environment.js";
import {
  ingestMetronomeEvents,
  METRONOME,
  METRONOME_USAGE,
  type MetronomeCallFailed,
  type MetronomeEvent,
} from "./metronome.js";
import { workspaceContract } from "./workspace-contract.js";

export const METRONOME_BACKDATING = Duration.days(34);

interface UsageSendRun {
  readonly configured: boolean;
  readonly sent: number;
  readonly unsent: number;
}

function eventOf(charge: UnsentUsageCharge): MetronomeEvent {
  const usage = METRONOME_USAGE[charge.kind];

  return {
    transaction_id: charge.id,
    customer_id: charge.organizationId,
    event_type: usage.eventType,
    timestamp: charge.occurredAt.toISOString(),
    properties: { [usage.costProperty]: String(charge.amountMicroUsd) },
  };
}

function described(failure: MetronomeCallFailed): string {
  return `${failure.path} answered ${failure.status ?? "nothing"}: ${failure.message}`;
}

function setAside(words: string) {
  return (failure: MetronomeCallFailed) =>
    failure.retryable
      ? Effect.fail(failure)
      : Effect.as(Effect.logError(`${words}: ${described(failure)}`), false);
}

const contractedWorkspaces = Effect.fn("web/contractedWorkspaces")(function* (
  account: MetronomeAccount,
  organizationIds: readonly string[],
  since: Date,
  now: Date,
) {
  const billings = yield* workspaceBillings(organizationIds);

  const uncontracted = organizationIds.filter(
    (organizationId) => billings.get(organizationId)?.metronomeContractId == null,
  );

  const earliest = yield* earliestUnsentUsage(uncontracted, since);
  const contracted = new Set<string>();

  for (const organizationId of organizationIds) {
    const made = yield* workspaceContract(
      account,
      organizationId,
      billings.get(organizationId),
      earliest.get(organizationId) ?? now,
    ).pipe(
      Effect.as(true),
      Effect.catchTag(
        "MetronomeCallFailed",
        setAside("a workspace's Metronome contract was not made, its usage left unsent"),
      ),
    );

    if (made) contracted.add(organizationId);
  }

  return contracted;
});

const sentCharges = Effect.fn("web/sentUsageCharges")(function* (
  account: MetronomeAccount,
  charges: readonly UnsentUsageCharge[],
  since: Date,
  now: Date,
) {
  const workspaces = [...new Set(charges.map((charge) => charge.organizationId))];
  const contracted = yield* contractedWorkspaces(account, workspaces, since, now);
  const sendable = charges.filter((charge) => contracted.has(charge.organizationId));
  let sent = 0;

  for (const batch of Arr.chunksOf(sendable, METRONOME.INGEST_BATCH)) {
    const taken = yield* ingestMetronomeEvents(account, batch.map(eventOf)).pipe(
      Effect.as(true),
      Effect.catchTag("MetronomeCallFailed", setAside("usage events were not sent, left unsent")),
    );

    if (taken) {
      yield* markUsageChargesSent(
        batch.map((charge) => charge.id),
        now,
      );
      sent += batch.length;
    }
  }

  return { sent, unsent: charges.length - sent };
});

export const sendUsageCharges = Effect.fn("web/sendUsageCharges")(function* (
  chargeIds: readonly string[],
) {
  const { metronome } = yield* BillingEnvironment;

  if (metronome === undefined) {
    yield* Effect.logInfo("no Metronome account is configured; usage is left unsent");
    const idle: UsageSendRun = { configured: false, sent: 0, unsent: 0 };

    return idle;
  }

  const now = new Date(yield* Clock.currentTimeMillis);
  const since = new Date(now.getTime() - Duration.toMillis(METRONOME_BACKDATING));
  const unsent = yield* unsentUsageChargesOf(chargeIds);

  const run: UsageSendRun = {
    configured: true,
    ...(unsent.length === 0
      ? { sent: 0, unsent: 0 }
      : yield* sentCharges(metronome, unsent, since, now)),
  };

  yield* Effect.logInfo(`usage sent to Metronome: ${run.sent}, left unsent: ${run.unsent}`);

  return run;
});
