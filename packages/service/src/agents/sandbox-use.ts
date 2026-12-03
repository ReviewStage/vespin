import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import {
  type AgentSandboxBeat,
  keepAgentSandboxTerminals,
  recordAgentSandboxBeat,
  recordAgentSandboxTerminalEnded,
  recordAgentSandboxTerminalOpened,
  releaseAgentSandboxBeat,
} from "@repo/database/models/agent-sandbox-holds";
import {
  recordAgentSandboxBooted,
  recordAgentSandboxBootFailed,
  recordAgentSandboxBooting,
  recordAgentSandboxDiscarded,
  recordAgentSandboxOpen,
  recordAgentSandboxStopped,
  recordAgentSandboxUse,
} from "@repo/database/models/agent-sandboxes";
import { runningTurnDeadline } from "@repo/database/models/turn-state";
import { SANDBOX_IDLE, Sandbox, type SandboxError, touchSandbox } from "@repo/sandbox";
import { Clock, Duration, Effect, Option } from "effect";
import { afterResponse } from "../http/after-response.js";

const SANDBOX_USE = {
  WRITE_EVERY: Duration.minutes(1),
} as const;

const RUNNING_TURN_KEEP_UP = Duration.times(SANDBOX_IDLE, 2);

const usedNow = (sandboxName: string) =>
  Effect.map(Clock.currentTimeMillis, (now) => ({
    sandboxName,
    at: new Date(now),
    writtenBefore: new Date(now - Duration.toMillis(SANDBOX_USE.WRITE_EVERY)),
  }));

const loggedIfFailed = (
  write: Effect.Effect<void, StoreFailure, DatabaseServices>,
): Effect.Effect<void, never, DatabaseServices> =>
  write.pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a sandbox's use was not recorded: ${failure._tag}`),
    ),
  );

export const recordedSandboxOpen = (
  agentId: string,
  sandboxName: string,
  fresh = false,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(
    Effect.flatMap(usedNow(sandboxName), (use) => recordAgentSandboxOpen(agentId, use, fresh)),
  );

const recordedSandboxUse = (sandboxName: string): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(Effect.flatMap(usedNow(sandboxName), recordAgentSandboxUse));

export const touchedAgentSandbox = (
  sandboxName: string,
): Effect.Effect<void, SandboxError, Sandbox | DatabaseServices> =>
  Effect.andThen(
    Effect.flatMap(Sandbox, (sandbox) => sandbox.touch(sandboxName)),
    recordedSandboxUse(sandboxName),
  );

export const touchAgentSandbox = (
  sandboxName: string,
  until?: number,
): Effect.Effect<void, never, Sandbox | DatabaseServices> =>
  Effect.andThen(touchSandbox(sandboxName, until), recordedSandboxUse(sandboxName));

export const keptUpIfEnding = (
  sandboxName: string,
  endingWithin: Duration.Duration,
): Effect.Effect<boolean, SandboxError, Sandbox | DatabaseServices> =>
  Effect.gen(function* () {
    const sandbox = yield* Sandbox;

    const extended = yield* sandbox.touch(sandboxName, {
      endingWithin: Duration.toMillis(endingWithin),
    });

    if (extended) yield* recordedSandboxUse(sandboxName);

    return extended;
  });

// Note that the touch reaches the turn's own deadline, bounded by RUNNING_TURN_KEEP_UP, because a
// running session's deadline can only be pushed on, never pulled back, so a turn that settles
// leaves its sandbox up no longer than that bound.
export const touchRunningTurnSandbox = (
  sandboxName: string,
  target: { readonly userId: string; readonly conversationId: string },
): Effect.Effect<void, never, Sandbox | DatabaseServices> =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;

    const deadline = yield* runningTurnDeadline(target, new Date(now)).pipe(
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(`a running turn's deadline was not read: ${failure._tag}`),
          Option.none<Date>(),
        ),
      ),
    );

    const until = Option.map(deadline, (at) =>
      Math.min(at.getTime(), now + Duration.toMillis(RUNNING_TURN_KEEP_UP)),
    );

    yield* touchAgentSandbox(sandboxName, Option.getOrUndefined(until));
  });

export const recordedSandboxBooting = (
  agentId: string,
  sandboxName: string,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      recordAgentSandboxBooting(agentId, sandboxName, new Date(now)),
    ),
  );

export const recordedSandboxBooted = (
  sandboxName: string,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      recordAgentSandboxBooted(sandboxName, new Date(now)),
    ),
  );

export const recordedSandboxBootFailed = (
  sandboxName: string,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(recordAgentSandboxBootFailed(sandboxName));

export const recordedSandboxDiscarded = (
  sandboxName: string,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(recordAgentSandboxDiscarded(sandboxName));

export const recordedSandboxStopped = (
  sandboxName: string,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      recordAgentSandboxStopped(sandboxName, new Date(now - Duration.toMillis(SANDBOX_IDLE))),
    ),
  );

// Note that a beat written touches the sandbox too, so a held sandbox stays up on its holder's
// beats alone; a beat is written at most once a minute, which bounds the touches it costs.
export const recordedSandboxBeat = (
  sandboxName: string,
  beat: AgentSandboxBeat,
): Effect.Effect<void, never, DatabaseServices | Sandbox> =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;

    const written = yield* recordAgentSandboxBeat(sandboxName, beat, new Date(now)).pipe(
      Effect.catch((failure) =>
        Effect.as(Effect.logWarning(`a sandbox's use was not recorded: ${failure._tag}`), false),
      ),
    );

    if (written) yield* afterResponse("a held sandbox's touch", touchAgentSandbox(sandboxName));
  });

export const recordedSandboxBeatReleased = (
  sandboxName: string,
  beat: AgentSandboxBeat,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(releaseAgentSandboxBeat(sandboxName, beat));

export const recordedTerminalOpened = (
  sandboxName: string,
  terminalId: string,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      recordAgentSandboxTerminalOpened(sandboxName, terminalId, new Date(now)),
    ),
  );

export const recordedTerminalEnded = (
  sandboxName: string,
  terminalId: string,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(recordAgentSandboxTerminalEnded(sandboxName, terminalId));

export const keptSandboxTerminals = (
  sandboxName: string,
  terminalIds: ReadonlyArray<string>,
  listedAt: number,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(keepAgentSandboxTerminals(sandboxName, terminalIds, new Date(listedAt)));
