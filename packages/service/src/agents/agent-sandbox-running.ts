import type { DatabaseServices } from "@repo/database/core/query";
import {
  isFinalRefusal,
  isRefusedForGood,
  SANDBOX_STATUS,
  Sandbox,
  type SandboxRegistry,
  type SandboxRunning,
  type SandboxService,
} from "@repo/sandbox";
import { type Context, Data, Duration, Effect, Match, Predicate, Schedule } from "effect";
import {
  agentSandboxOf,
  openAgentSandboxPromptly,
  reopenedOf,
  snapshotTakingStands,
} from "./agent-sandbox-open.js";
import { AgentImage, type AgentImageService } from "./coder-host/agent-image.js";
import { sessionPlacedSandbox } from "./sandbox-placement.js";

const RESUME = {
  SPACING: Duration.seconds(2),
  TRIES: 30,
} as const;

export const SANDBOX_UNREACHABLE = {
  NOT_OPENED: "not-opened",
  SANDBOX_UNAVAILABLE: "sandbox-unavailable",
  NOT_RESUMED: "not-resumed",
  STARTING: "starting",
  SNAPSHOT_GONE: "snapshot-gone",
  SANDBOX_REFUSED: "sandbox-refused",
} as const;

export type SandboxUnreachableReason =
  (typeof SANDBOX_UNREACHABLE)[keyof typeof SANDBOX_UNREACHABLE];

export const SANDBOX_UNREACHABLE_MESSAGE = {
  [SANDBOX_UNREACHABLE.NOT_OPENED]: "the agent has not opened its sandbox yet",
  [SANDBOX_UNREACHABLE.SANDBOX_UNAVAILABLE]: "the agent's sandbox was unavailable",
  [SANDBOX_UNREACHABLE.NOT_RESUMED]: "the agent's sandbox did not resume in time",
  [SANDBOX_UNREACHABLE.STARTING]: "the agent's sandbox is starting; try again in a minute",
  [SANDBOX_UNREACHABLE.SNAPSHOT_GONE]:
    "the agent's sandbox shut down after being idle, and its next turn starts a fresh one",
  [SANDBOX_UNREACHABLE.SANDBOX_REFUSED]:
    "the sandbox provider refused to open the agent's sandbox, and trying again won't help",
} as const satisfies Record<SandboxUnreachableReason, string>;

export class AgentSandboxUnreachable extends Data.TaggedError("AgentSandboxUnreachable")<{
  readonly reason: SandboxUnreachableReason;
}> {
  override get message(): string {
    return SANDBOX_UNREACHABLE_MESSAGE[this.reason];
  }
}

const unreachable = (reason: SandboxUnreachableReason) => new AgentSandboxUnreachable({ reason });

const sandboxUnavailable = () => unreachable(SANDBOX_UNREACHABLE.SANDBOX_UNAVAILABLE);

export interface PlacedSandboxRunning {
  readonly api: SandboxService;
  readonly sandbox: SandboxRunning;
}

export function runningAgentSandbox(
  image: AgentImageService,
  sessionId: string,
  context: Context.Context<DatabaseServices | SandboxRegistry>,
): Effect.Effect<PlacedSandboxRunning, AgentSandboxUnreachable> {
  return Effect.gen(function* () {
    const api = yield* sessionPlacedSandbox(sessionId).pipe(
      Effect.provideContext(context),
      Effect.mapError(sandboxUnavailable),
    );

    return { api, sandbox: yield* runningSandboxOn(api, image, sessionId, context) };
  });
}

function runningSandboxOn(
  api: SandboxService,
  image: AgentImageService,
  sessionId: string,
  context: Context.Context<DatabaseServices | SandboxRegistry>,
): Effect.Effect<SandboxRunning, AgentSandboxUnreachable> {
  const sandboxOf = Effect.provideContext(agentSandboxOf(api, sessionId), context);

  const reopened = Effect.gen(function* () {
    const sandbox = yield* sandboxOf;

    if (sandbox === undefined) return yield* unreachable(SANDBOX_UNREACHABLE.NOT_OPENED);

    const opened = yield* Effect.flatMap(reopenedOf(sessionId, sandbox), (of) =>
      openAgentSandboxPromptly(of),
    ).pipe(
      Effect.provideService(AgentImage, image),
      Effect.provideService(Sandbox, api),
      Effect.provideContext(context),
    );

    return opened.sandbox;
  });

  return Effect.gen(function* () {
    const sandbox = yield* sandboxOf.pipe(Effect.mapError(sandboxUnavailable));

    if (sandbox === undefined) return yield* unreachable(SANDBOX_UNREACHABLE.NOT_OPENED);

    const taking = snapshotTakingStands(api, sessionId).pipe(
      Effect.provideContext(context),
      Effect.mapError(sandboxUnavailable),
    );

    if (
      sandbox.status === SANDBOX_STATUS.RUNNING &&
      sandbox.running !== undefined &&
      !(yield* taking)
    ) {
      return { name: sandbox.name, running: sandbox.running };
    }

    const resumed = reopened.pipe(
      Effect.flatMap((found) =>
        found.status === SANDBOX_STATUS.RUNNING
          ? Effect.succeed({ name: found.name, running: found.running })
          : Effect.fail(unreachable(SANDBOX_UNREACHABLE.NOT_RESUMED)),
      ),
    );

    return yield* resumed.pipe(
      Effect.retry({
        schedule: Schedule.spaced(RESUME.SPACING),
        times: RESUME.TRIES,
        while: (failure) =>
          Predicate.isTagged(failure, "AgentSandboxUnreachable") ||
          !(
            Predicate.isTagged(failure, "SnapshotGone") ||
            Predicate.isTagged(failure, "ImageNotReady") ||
            isFinalRefusal(failure)
          ),
      }),
      Effect.mapError((failure) =>
        Match.value(failure).pipe(
          Match.tag("AgentSandboxUnreachable", (refused) => refused),
          Match.tag("SnapshotGone", () => unreachable(SANDBOX_UNREACHABLE.SNAPSHOT_GONE)),
          Match.tag("ImageNotReady", () => unreachable(SANDBOX_UNREACHABLE.STARTING)),
          Match.when(isRefusedForGood, () => unreachable(SANDBOX_UNREACHABLE.SANDBOX_REFUSED)),
          Match.orElse(() => sandboxUnavailable()),
        ),
      ),
    );
  });
}
