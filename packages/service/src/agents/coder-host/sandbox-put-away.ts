import { type IdleAgentSandbox, idleAgentSandboxes } from "@repo/database/models/agent-sandboxes";
import {
  SANDBOX_CAPABILITY,
  SANDBOX_LEASE_TTL,
  SANDBOX_STOP_AFTER,
  Sandbox,
  sandboxProviderCan,
} from "@repo/sandbox";
import { SANDBOX_PROVIDER_KEYS } from "@repo/wire";
import { Array as Arr, Clock, Duration, Effect, Option } from "effect";
import { afterResponse } from "../../http/after-response.js";
import { MAINTENANCE_SWEEP } from "../../maintenance/maintenance-bounds.js";
import { sandboxHome } from "../sandbox-home.js";
import { runnerLeaseIfFree } from "./runner-lease.js";
import { sandboxPutAwayClaimed } from "./runner-sessions.js";

const PUT_AWAY_SWEEP = {
  LIMIT: 50,
  CONCURRENCY: 10,
  CLEANUP_MARGIN: Duration.seconds(30),
} as const;

const SNAPSHOTTING_PROVIDERS = SANDBOX_PROVIDER_KEYS.filter((provider) =>
  sandboxProviderCan(provider, SANDBOX_CAPABILITY.SNAPSHOT),
);

interface ClaimedSandbox {
  readonly sandbox: IdleAgentSandbox;
  readonly holder: string;
}

const claimedOf = (sandbox: IdleAgentSandbox) =>
  Effect.map(
    runnerLeaseIfFree(sandbox.agentId),
    Option.map((holder) => ({ sandbox, holder })),
  );

const putAwayBefore = (claimed: ClaimedSandbox, until: number) =>
  Effect.gen(function* () {
    const left = Math.max(0, until - (yield* Clock.currentTimeMillis));

    const done = yield* sandboxPutAwayClaimed(claimed.sandbox, claimed.holder).pipe(
      Effect.timeoutOption(Duration.millis(left)),
    );

    if (Option.isNone(done)) {
      yield* Effect.logWarning("an idle sandbox was not put away before the sweep's end");

      return false;
    }

    return done.value;
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(Effect.logWarning(`an idle sandbox was not put away: ${failure._tag}`), false),
    ),
    Effect.annotateLogs({ sandboxName: claimed.sandbox.sandboxName }),
  );

const claimedPutAway = (claimed: readonly ClaimedSandbox[], until: number) =>
  Effect.gen(function* () {
    const done = yield* Effect.forEach(claimed, (each) => putAwayBefore(each, until), {
      concurrency: PUT_AWAY_SWEEP.CONCURRENCY,
    });

    yield* Effect.logInfo("the sweep put idle sandboxes away").pipe(
      Effect.annotateLogs({ claimed: claimed.length, putAway: done.filter(Boolean).length }),
    );
  });

export const putAwayIdleSandboxes = /* @__PURE__ */ Effect.fn("web/putAwayIdleSandboxes")(
  function* (now: number) {
    const { untouchedLifetime } = yield* Sandbox;

    const usedAfter =
      untouchedLifetime === undefined
        ? undefined
        : new Date(now - Duration.toMillis(Duration.sum(untouchedLifetime, SANDBOX_STOP_AFTER)));

    const idle = yield* idleAgentSandboxes(
      yield* sandboxHome,
      new Date(now - Duration.toMillis(SANDBOX_LEASE_TTL)),
      usedAfter,
      PUT_AWAY_SWEEP.LIMIT,
      SNAPSHOTTING_PROVIDERS,
    );

    const claimed = Arr.getSomes(
      yield* Effect.forEach(idle, claimedOf, { concurrency: PUT_AWAY_SWEEP.CONCURRENCY }),
    );

    const sweepEnds = Duration.subtract(
      Duration.seconds(MAINTENANCE_SWEEP.MAX_DURATION_SECONDS),
      PUT_AWAY_SWEEP.CLEANUP_MARGIN,
    );

    yield* afterResponse(
      "the sweep's put-aways",
      claimedPutAway(claimed, now + Duration.toMillis(sweepEnds)),
    );

    return claimed.length;
  },
);
