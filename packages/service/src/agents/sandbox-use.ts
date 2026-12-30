import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { agentBootStepped } from "@repo/database/models/agent-boot-store";
import {
  type AgentSandboxBeat,
  agentSandboxBeatsOf,
  keepAgentSandboxTerminals,
  recordAgentSandboxBeat,
  recordAgentSandboxTerminalEnded,
  recordAgentSandboxTerminalOpened,
  releaseAgentSandboxBeat,
} from "@repo/database/models/agent-sandbox-holds";
import {
  type AgentSandboxStandingUse,
  type AgentSandboxUse,
  recordAgentSandboxBooted,
  recordAgentSandboxBootFailed,
  recordAgentSandboxBooting,
  recordAgentSandboxDiscarded,
  recordAgentSandboxOpen,
  recordAgentSandboxReplaced,
  recordAgentSandboxReplacedUndeleted,
  recordAgentSandboxStopped,
  recordAgentSandboxUse,
} from "@repo/database/models/agent-sandboxes";
import { armDueCheck, DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import { endPersistentTurnBy, runningTurnDeadline } from "@repo/database/models/turn-state";
import type { BootStep } from "@repo/features/agent-boot";
import { TURN_DEADLINE } from "@repo/features/turn-deadline";
import {
  SANDBOX_LEASE_TTL,
  SANDBOX_STOP_AFTER,
  Sandbox,
  type SandboxError,
  touchSandbox,
} from "@repo/sandbox";
import { Clock, Duration, Effect, Option } from "effect";
import { afterResponse } from "../http/after-response.js";

const SANDBOX_USE = {
  WRITE_EVERY: Duration.seconds(30),
} as const;

export const SANDBOX_BOOT_LIMIT = Duration.hours(1);

export const RUNNING_TURN_LEASE_TTL = Duration.minutes(10);

function idleDueAt({ usedAt, bootingSince }: AgentSandboxStandingUse): number {
  return Math.max(
    usedAt.getTime() + Duration.toMillis(SANDBOX_LEASE_TTL),
    bootingSince === null ? 0 : bootingSince.getTime() + Duration.toMillis(SANDBOX_BOOT_LIMIT),
  );
}

const armingIdleCheck = <E>(
  sandboxName: string,
  write: Effect.Effect<Option.Option<AgentSandboxStandingUse>, E, DatabaseServices>,
): Effect.Effect<void, E, DatabaseServices> =>
  Effect.gen(function* () {
    const standing = yield* write;

    if (Option.isNone(standing)) return;

    yield* armDueCheck({
      kind: DUE_CHECK_KIND.SANDBOX_IDLE,
      id: sandboxName,
      dueAt: Math.max(idleDueAt(standing.value), yield* Clock.currentTimeMillis),
    });
  });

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
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(
    Effect.flatMap(usedNow(sandboxName), (use) =>
      armingIdleCheck(sandboxName, recordAgentSandboxOpen(agentId, use)),
    ),
  );

export const agentSandboxUsed = (
  use: AgentSandboxUse,
): Effect.Effect<void, StoreFailure, DatabaseServices> =>
  armingIdleCheck(use.sandboxName, recordAgentSandboxUse(use));

export const recordedSandboxUse = (
  sandboxName: string,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(Effect.flatMap(usedNow(sandboxName), agentSandboxUsed));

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

export const persistentTurnEndedBeforeCeiling = (
  turnId: string,
  sandboxName: string,
): Effect.Effect<boolean, SandboxError | StoreFailure, Sandbox | DatabaseServices> =>
  Effect.gen(function* () {
    const sandbox = yield* Sandbox;
    const listed = yield* sandbox.get(sandboxName);
    const ceiling = listed?.endsBy;

    if (ceiling === undefined) return false;
    const now = yield* Clock.currentTimeMillis;
    const by = Math.max(now, ceiling - TURN_DEADLINE.SANDBOX_CEILING_MARGIN_MS);

    return yield* endPersistentTurnBy(turnId, new Date(by));
  });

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
      Math.min(at.getTime(), now + Duration.toMillis(RUNNING_TURN_LEASE_TTL)),
    );

    yield* touchAgentSandbox(sandboxName, Option.getOrUndefined(until));
  });

export const recordedSandboxBooting = (
  agentId: string,
  sandboxName: string,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      armingIdleCheck(sandboxName, recordAgentSandboxBooting(agentId, sandboxName, new Date(now))),
    ),
  );

const BOOT_STEP_WRITE_LIMIT = Duration.seconds(2);

export const recordedBootStep = (
  agentId: string,
  step: BootStep,
): Effect.Effect<void, never, DatabaseServices> =>
  agentBootStepped(agentId, step).pipe(
    Effect.timeoutOrElse({
      duration: BOOT_STEP_WRITE_LIMIT,
      orElse: () => Effect.logWarning("an agent's boot step was not recorded in time"),
    }),
    Effect.catch((failure) =>
      Effect.logWarning(`an agent's boot step was not recorded: ${failure._tag}`),
    ),
  );

export const recordedSandboxBooted = (
  sandboxName: string,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      armingIdleCheck(sandboxName, recordAgentSandboxBooted(sandboxName, new Date(now))),
    ),
  );

export const recordedSandboxBootFailed = (
  sandboxName: string,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(armingIdleCheck(sandboxName, recordAgentSandboxBootFailed(sandboxName)));

export const recordedSandboxDiscarded = (
  sandboxName: string,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(recordAgentSandboxDiscarded(sandboxName));

export const recordedSandboxReplaced = (
  sandboxName: string,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(recordAgentSandboxReplaced(sandboxName));

export const recordedSandboxReplacedUndeleted = (
  sandboxName: string,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      recordAgentSandboxReplacedUndeleted(sandboxName, new Date(now)),
    ),
  );

export const recordedSandboxStopped = (
  sandboxName: string,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      recordAgentSandboxStopped(sandboxName, new Date(now - Duration.toMillis(SANDBOX_STOP_AFTER))),
    ),
  );

const beatUnwrittenLogged = (sandboxName: string, beat: AgentSandboxBeat, now: number) =>
  agentSandboxBeatsOf(sandboxName).pipe(
    Effect.map((stored) =>
      stored.find((each) => each.kind === beat.kind && each.holder === beat.holder),
    ),
    Effect.flatMap((last) =>
      last === undefined
        ? Effect.logInfo("a sandbox beat found no sandbox row to hold")
        : Effect.logInfo(
            `a sandbox beat was not written: the last one is ${now - last.beatAt.getTime()} ms old`,
          ).pipe(Effect.annotateLogs({ beatAgeMs: now - last.beatAt.getTime() })),
    ),
    Effect.annotateLogs({ sandboxName, beatKind: beat.kind }),
    Effect.catch((failure) =>
      Effect.logWarning(`a sandbox's unwritten beat was not read: ${failure._tag}`),
    ),
  );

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

    if (written) {
      return yield* afterResponse("a held sandbox's touch", touchAgentSandbox(sandboxName));
    }

    yield* beatUnwrittenLogged(sandboxName, beat, now);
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
