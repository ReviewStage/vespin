import { randomUUID } from "node:crypto";
import type { GeminiConfig } from "@repo/agent-runner/protocol";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import { beginForkCheckpoint, currentForkCheckpoint } from "@repo/database/models/fork-checkpoints";
import { Effect, Option } from "effect";
import { LaunchRefused } from "../machine/agent-machine.js";
import { forkExchangesOf } from "./fork-exchange.js";
import { switchReplayOf } from "./replay.js";
import type { RunnerContext } from "./runner-context.js";
import { replayFit } from "./runner-opening.js";

type ForkLaunch = Pick<GeminiConfig, "session" | "restoreFrom" | "appended" | "saveAs">;

function openingWords(cutSteps: number | undefined): string {
  const older =
    cutSteps === undefined
      ? ""
      : ` The oldest ${cutSteps} ${cutSteps === 1 ? "step is" : "steps are"} left out, since they no longer fit.`;

  return (
    "You answer each thread in a session and a sandbox of its own, several at once. What you did " +
    `before you worked this way follows as history.${older} Files it names may not be in the ` +
    "sandbox you have now."
  );
}

export const forkLaunchOf = Effect.fn("web/forkLaunch")(function* (
  ctx: RunnerContext,
  managerId: string,
) {
  const read = yield* readAgent(ctx.userId, managerId);

  if (Option.isNone(read)) return yield* new LaunchRefused({ reason: "no agent" });
  const manager: Agent = read.value;
  const current = Option.getOrUndefined(yield* currentForkCheckpoint(manager));
  const exchanges = yield* forkExchangesOf(manager, []);

  const restored: ForkLaunch =
    current === undefined ? {} : { session: current.session, restoreFrom: current.version };

  if (current !== undefined && exchanges.length === 0) return restored;

  const history =
    current === undefined
      ? [yield* switchReplayOf(manager, replayFit(ctx, manager, 0), openingWords)]
      : [];

  const version = randomUUID();
  yield* beginForkCheckpoint(manager, {
    version,
    follows: current?.version ?? null,
    turnIds: exchanges.map(({ turnId }) => turnId),
  });

  const launched: ForkLaunch = {
    ...restored,
    appended: [...history, ...exchanges.map(({ text }) => text)].join("\n\n"),
    saveAs: version,
  };

  return launched;
});
