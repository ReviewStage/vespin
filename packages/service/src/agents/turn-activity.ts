import { recordedRuntimeSession } from "@repo/database/models/recorded-session";
import { TURN_DEADLINE } from "@repo/features/turn-deadline";
import { SandboxRegistry } from "@repo/sandbox";
import { Duration, Effect } from "effect";
import { afterResponse } from "../http/after-response.js";
import { type RecordedSandbox, recordedSandbox } from "./agent-sandbox-open.js";

const ACTIVITY_LEASE_BOUNDS = { MIN: Duration.seconds(30), MAX: Duration.hours(1) } as const;

export const TURN_ACTIVITY_TTL = Duration.millis(TURN_DEADLINE.PROGRESS_MS);

export interface TurnActivity {
  readonly sessionId: string;
  readonly holding: string | undefined;
  readonly released: readonly string[];
}

const leaseTtl = (ttl: Duration.Duration) =>
  Duration.between(ttl, {
    minimum: ACTIVITY_LEASE_BOUNDS.MIN,
    maximum: ACTIVITY_LEASE_BOUNDS.MAX,
  })
    ? Effect.succeed(ttl)
    : Effect.die(new Error("a turn's activity lease asks for a time Instabox refuses"));

const leaseLogged =
  (sessionId: string, turnId: string, missed: string) =>
  <E extends { readonly _tag: string }>(lease: Effect.Effect<void, E>) =>
    lease.pipe(
      Effect.catch((failure) =>
        Effect.logWarning(`a turn's activity lease was not ${missed}: ${failure._tag}`).pipe(
          Effect.annotateLogs({ sessionId, turnId }),
        ),
      ),
    );

export const turnActivityKept = (sandbox: RecordedSandbox, activity: TurnActivity) =>
  Effect.gen(function* () {
    if (activity.holding === undefined && activity.released.length === 0) return;
    const registry = yield* SandboxRegistry;
    const provider = registry.cloudProviders.find((each) => each === sandbox.provider);

    if (provider === undefined) return;
    const leases = (yield* Effect.orDie(registry.cloud(provider))).activity;

    if (leases === undefined) return;
    const ttl = yield* leaseTtl(TURN_ACTIVITY_TTL);
    const { sessionId, holding } = activity;

    const released = activity.released.map((turnId) =>
      leases.release(sandbox.name, turnId).pipe(leaseLogged(sessionId, turnId, "released")),
    );

    const held =
      holding === undefined
        ? []
        : [leases.hold(sandbox.name, holding, ttl).pipe(leaseLogged(sessionId, holding, "held"))];

    yield* afterResponse(
      "a turn's activity lease",
      Effect.all([...released, ...held], { discard: true }),
    );
  });

export const lapsedTurnActivitiesReleased = (
  target: { readonly userId: string; readonly conversationId: string },
  turnIds: readonly string[],
) =>
  Effect.gen(function* () {
    if (turnIds.length === 0) return;
    const sessionId = yield* recordedRuntimeSession(target);

    if (sessionId === undefined) return;
    const recorded = yield* recordedSandbox(sessionId);

    if (recorded === undefined) return;
    yield* turnActivityKept(recorded, { sessionId, holding: undefined, released: turnIds });
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a lapsed turn's activity lease was not released: ${failure._tag}`),
    ),
  );
