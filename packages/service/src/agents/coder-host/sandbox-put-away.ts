import { idleAgentSandboxes } from "@repo/database/models/agent-sandboxes";
import {
  SANDBOX_CAPABILITY,
  SANDBOX_LEASE_TTL,
  SANDBOX_STOP_AFTER,
  Sandbox,
  sandboxProviderCan,
} from "@repo/sandbox";
import { ACTIVE_SANDBOX_PROVIDER } from "@repo/sandbox/provider";
import { SANDBOX_PROVIDER_KEYS } from "@repo/wire";
import { Duration, Effect, Option } from "effect";
import { sandboxPutAwayIfIdle } from "./runner-sessions.js";

const PUT_AWAY_SWEEP = {
  LIMIT: 50,
  CONCURRENCY: 10,
  EACH: Duration.seconds(30),
  SWEEP: Duration.seconds(40),
} as const;

const SNAPSHOTTING_PROVIDERS = SANDBOX_PROVIDER_KEYS.filter((provider) =>
  sandboxProviderCan(provider, SANDBOX_CAPABILITY.SNAPSHOT),
);

export const putAwayIdleSandboxes = /* @__PURE__ */ Effect.fn("web/putAwayIdleSandboxes")(
  function* (now: number) {
    const { untouchedLifetime } = yield* Sandbox;

    const usedAfter =
      untouchedLifetime === undefined
        ? undefined
        : new Date(now - Duration.toMillis(Duration.sum(untouchedLifetime, SANDBOX_STOP_AFTER)));

    const idle = yield* idleAgentSandboxes(
      ACTIVE_SANDBOX_PROVIDER,
      new Date(now - Duration.toMillis(SANDBOX_LEASE_TTL)),
      usedAfter,
      PUT_AWAY_SWEEP.LIMIT,
      SNAPSHOTTING_PROVIDERS,
    );

    let putAway = 0;

    const putAwayIfIdle = (sandbox: (typeof idle)[number]) =>
      sandboxPutAwayIfIdle(sandbox).pipe(
        Effect.timeoutOption(PUT_AWAY_SWEEP.EACH),
        Effect.flatMap((done) => {
          if (Option.isNone(done)) {
            return Effect.logWarning("an idle sandbox was not put away in time");
          }

          if (done.value) putAway += 1;

          return Effect.void;
        }),
        Effect.catch((failure) =>
          Effect.logWarning(`an idle sandbox was not put away: ${failure._tag}`),
        ),
        Effect.annotateLogs({ sandboxName: sandbox.sandboxName }),
      );

    const swept = yield* Effect.forEach(idle, putAwayIfIdle, {
      concurrency: PUT_AWAY_SWEEP.CONCURRENCY,
      discard: true,
    }).pipe(Effect.timeoutOption(PUT_AWAY_SWEEP.SWEEP));

    if (Option.isNone(swept))
      yield* Effect.logWarning("the idle sandboxes were not all put away in time");

    yield* Effect.logInfo("the sweep put idle sandboxes away").pipe(
      Effect.annotateLogs({ idle: idle.length, putAway }),
    );

    return putAway;
  },
);
