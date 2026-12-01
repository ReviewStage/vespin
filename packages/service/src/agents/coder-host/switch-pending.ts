import { type Harness, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import type { DatabaseServices } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { CONTEXT_WINDOW } from "@repo/features/agent-wire";
import { modelChoiceSchema } from "@repo/features/models-wire";
import type { WireValue } from "@repo/wire";
import { Context, Effect, Option, Schema } from "effect";
import type { HostedRefusal } from "../../http/http-effect.js";

/**
 * switch-pending.ts -- a switch of a coding agent to another provider's harness picked while its turn runs, as its conversation's row keeps it until that turn ends (`switch.ts`).
 *
 * It waits on `native_handed` (`@repo/database/models/handed-switch`), which
 * every read of the conversation's routing and runtime already reads, so a
 * send, a turn's end, and a summary tell it at no read of their own. The
 * agent's own row keeps the model its harness runs until the switch
 * applies, so nothing of the old harness ever reads the new model; only the
 * agent's summary answers the choice at once, as the model it runs on
 * (`asSummaryReads`). One that does not read is no switch, so a key a later
 * build wrote another way is ignored.
 */

/** A harness by its id, as the switch names the one it goes to. */
const HarnessSchema = Schema.Literals(Object.values(RUNNER_HARNESS));

/** The summary of the oldest steps the switch measured as not fitting the new window, where the account's API key wrote one. */
const SummarySchema = Schema.Struct({ text: Schema.String, steps: Schema.Number });

/**
 * A switch waiting on the turn under way: the harness it goes to, the
 * model, effort, and window picked there, the account that picked it, which
 * it is counted under, and the history it measured as it was picked
 * (`switchHistoryOf`), which the switch hands on as it applies.
 */
export const PendingSwitchSchema = Schema.Struct({
  to: HarnessSchema,
  choice: modelChoiceSchema,
  account: Schema.String,
  olderSteps: Schema.Number,
  summary: Schema.optionalKey(SummarySchema),
});

export type PendingSwitch = typeof PendingSwitchSchema.Type;

const readPending = Schema.decodeUnknownOption(PendingSwitchSchema);

/** The switch the row's key holds; none where it holds none, or one that does not read. */
export function pendingSwitchOf(value: WireValue | null | undefined): Option.Option<PendingSwitch> {
  return value === null || value === undefined ? Option.none() : readPending(value);
}

/** The harness a pending switch goes to and its choice, as an agent's summary answers them; none where none waits. */
export interface PendingChoice {
  readonly to: Harness;
  readonly choice: PendingSwitch["choice"];
}

/** The agent as its summary reads it while a switch waits on its turn: on the choice picked, the harness its row runs left as it is. */
export function asSummaryReads<A extends Pick<Agent, "model" | "effort" | "contextWindow">>(
  agent: A,
  pending: PendingChoice | undefined,
): A {
  if (pending === undefined) return agent;
  const { choice } = pending;

  return {
    ...agent,
    model: choice.model,
    effort: choice.effort,
    // Note that a choice naming no window is the long one, as the agent's row is written with it (`updateAgentChoice`).
    contextWindow: choice.contextWindow ?? CONTEXT_WINDOW.LONG,
  };
}

/** The harness and choice of the switch the row's key holds, as a summary answers them; none where none waits. */
export function pendingChoiceOf(value: WireValue | null | undefined): PendingChoice | undefined {
  return Option.match(pendingSwitchOf(value), {
    onNone: () => undefined,
    onSome: ({ to, choice }) => ({ to, choice }),
  });
}

/** What a switch that waited came to as a send or a turn's end asked it to apply: none waited, it applied, or it waits on, for a goal or a turn still running. */
export const PENDING_APPLY = {
  NONE: "none",
  APPLIED: "applied",
  WAITING: "waiting",
} as const;

export type PendingApply = (typeof PENDING_APPLY)[keyof typeof PENDING_APPLY];

/**
 * Applies the switch that waited on the agent's turn, where no turn runs
 * now (`switch.ts`'s `appliedPendingSwitch`), refused as unavailable where
 * the old runner could not be halted. A service rather than an import,
 * because the send (`steer.ts`) and the queue (`agent-queue.ts`) ask it and
 * the switch reads the transcript, which reads the queue; a runtime that
 * provides none applies nothing, and the send goes on as it would.
 */
export class PendingSwitchApplier extends Context.Service<
  PendingSwitchApplier,
  {
    readonly applied: (
      agent: Agent,
    ) => Effect.Effect<PendingApply, HostedRefusal, DatabaseServices>;
  }
>()("PendingSwitchApplier") {}

/** The switch that waited applied through the runtime's applier, where it provides one; none applied otherwise. */
export const pendingSwitchApplied = (agent: Agent) =>
  Effect.flatMap(Effect.serviceOption(PendingSwitchApplier), (applier) =>
    Option.isNone(applier)
      ? Effect.succeed<PendingApply>(PENDING_APPLY.NONE)
      : applier.value.applied(agent),
  );
