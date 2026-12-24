import { type Harness, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import type { Agent } from "@repo/database/models/agent-store";
import type { LatestTurn } from "@repo/database/models/message-reads";
import { CONTEXT_WINDOW } from "@repo/features/agent-wire";
import { modelChoiceSchema } from "@repo/features/models-wire";
import { TURN_STATUS, type WireValue } from "@repo/wire";
import { Option, Schema } from "effect";

const HarnessSchema = Schema.Literals(Object.values(RUNNER_HARNESS));

export const PendingSwitchSchema = Schema.Struct({
  to: HarnessSchema,
  choice: modelChoiceSchema,
  account: Schema.String,
});

export type PendingSwitch = typeof PendingSwitchSchema.Type;

const readPending = Schema.decodeUnknownOption(PendingSwitchSchema);

export function pendingSwitchOf(value: WireValue | null | undefined): Option.Option<PendingSwitch> {
  return value === null || value === undefined ? Option.none() : readPending(value);
}

export function turnExecuting(
  turn: Pick<LatestTurn, "status" | "settledAt" | "waitsUntil" | "waitsOnDevice"> | undefined,
): boolean {
  return (
    turn !== undefined &&
    turn.settledAt === null &&
    (turn.waitsUntil == null || (turn.status === TURN_STATUS.PAUSED && turn.waitsOnDevice === true))
  );
}

export interface PendingChoice {
  readonly to: Harness;
  readonly choice: PendingSwitch["choice"];
}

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
    contextWindow: choice.contextWindow ?? CONTEXT_WINDOW.LONG,
  };
}

export function pendingChoiceOf(value: WireValue | null | undefined): PendingChoice | undefined {
  return Option.match(pendingSwitchOf(value), {
    onNone: () => undefined,
    onSome: ({ to, choice }) => ({ to, choice }),
  });
}
