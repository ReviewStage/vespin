import { turnRunningIn } from "@repo/database/models/abandoned-turns";
import {
  type Agent,
  readAgentRouting,
  recordAgentRunnerToken,
} from "@repo/database/models/agent-store";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { Effect, Option } from "effect";
import { type FoundPlace, RUNNER_RECORD } from "../machine/agent-machine.js";
import { keptFailureWords } from "./agent-log.js";
import type { RunnerContext } from "./runner-context.js";
import { signInRenewed } from "./runner-credentials.js";
import { failureWords } from "./runner-failure.js";
import { waitingFilesWritten } from "./runner-files.js";
import { staleWarm } from "./runner-launch.js";
import { recordOf, wokenInTime } from "./runner-place.js";

export const frozenWoken = (
  ctx: RunnerContext,
  sessionId: string,
  agent: Agent,
  found: FoundPlace,
) =>
  Effect.gen(function* () {
    const { frozen } = found;

    if (frozen === undefined) return Option.some(found);
    const routing = yield* readAgentRouting(ctx.userId, agent.id);

    if (Option.isNone(routing) || routing.value.runnerTokenHash === null) {
      return Option.some(found);
    }

    const layout = yield* ctx.machine.layout(agent);
    const turnRunning = yield* turnRunningIn(agent.conversationId);

    if (yield* staleWarm(ctx, agent, layout, found.machine, frozen.mark, turnRunning)) {
      yield* recordAgentRunnerToken(ctx.userId, agent.id, null);

      return Option.some(found);
    }

    const place = recordOf(found, ctx.userId, agent.id);
    yield* ctx.machine.recordRunner(place, { kind: RUNNER_RECORD.LAUNCHED, mark: frozen.mark });

    yield* wokenInTime(ctx.machine.wake(found)).pipe(
      Effect.catch((failure) =>
        Effect.logWarning(
          `A frozen ${HARNESS_SPEC[ctx.harness.harness].name} runner did not wake, so another is launched: ${keptFailureWords(failureWords(failure))}`,
        ),
      ),
    );

    const woken = yield* ctx.machine.findPlace(ctx.userId, sessionId);

    if (
      Option.isSome(woken) &&
      woken.value.name === found.name &&
      woken.value.running === undefined
    ) {
      yield* ctx.machine.recordRunner(place, { kind: RUNNER_RECORD.RUNNING, runner: frozen });

      if (!turnRunning) yield* recordAgentRunnerToken(ctx.userId, agent.id, null);

      return Option.some(found);
    }

    if (
      Option.isNone(woken) ||
      woken.value.name !== found.name ||
      woken.value.running?.running !== frozen.handle.running
    ) {
      return woken;
    }

    yield* Effect.all(
      [
        waitingFilesWritten(ctx, agent, frozen.handle, layout.fetchesFiles),
        signInRenewed(ctx, agent, frozen.handle),
      ],
      { concurrency: "unbounded", discard: true },
    ).pipe(Effect.onError(() => Effect.ignore(ctx.machine.kill(frozen.handle))));
    yield* ctx.machine.recordRunner(place, { kind: RUNNER_RECORD.RUNNING, runner: frozen });

    return Option.some<FoundPlace>({ ...woken.value, runner: frozen });
  });
