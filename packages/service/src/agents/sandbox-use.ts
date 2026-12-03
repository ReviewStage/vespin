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
import { SANDBOX_IDLE, Sandbox, type SandboxError, touchSandbox } from "@repo/sandbox";
import { Clock, Duration, Effect } from "effect";

const SANDBOX_USE = {
  WRITE_EVERY: Duration.minutes(1),
} as const;

const useNow = (sandboxName: string) =>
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
    Effect.flatMap(useNow(sandboxName), (use) => recordAgentSandboxOpen(agentId, use, fresh)),
  );

const recordedSandboxUse = (sandboxName: string): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(Effect.flatMap(useNow(sandboxName), recordAgentSandboxUse));

export const touchedAgentSandbox = (
  sandboxName: string,
): Effect.Effect<void, SandboxError, Sandbox | DatabaseServices> =>
  Effect.andThen(
    Effect.flatMap(Sandbox, (sandbox) => sandbox.touch(sandboxName)),
    recordedSandboxUse(sandboxName),
  );

export const touchAgentSandbox = (
  sandboxName: string,
): Effect.Effect<void, never, Sandbox | DatabaseServices> =>
  Effect.andThen(touchSandbox(sandboxName), recordedSandboxUse(sandboxName));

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

export const recordedSandboxBeat = (
  sandboxName: string,
  beat: AgentSandboxBeat,
): Effect.Effect<void, never, DatabaseServices> =>
  loggedIfFailed(
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      recordAgentSandboxBeat(sandboxName, beat, new Date(now)),
    ),
  );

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
