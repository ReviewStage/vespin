import type { StoreFailure } from "@repo/database/core/query";
import {
  agentSandboxRelease,
  deletePendingAgentSandboxes,
  type IdleAgentSandbox,
  idleAgentSandboxes,
  pausedAgentSandboxesUnused,
} from "@repo/database/models/agent-sandboxes";
import {
  recordSessionSandboxPaused,
  takingSessionSandboxes,
} from "@repo/database/models/agent-session-sandboxes";
import { hasOpenTurn, hasTurnAtWork } from "@repo/database/models/turn-state";
import { AGENT_SANDBOX_STATE } from "@repo/database/schemas/agent-sandbox";
import {
  isCloudProvider,
  SANDBOX_LEASE_TTL,
  SANDBOX_STOP_AFTER,
  Sandbox,
  SandboxRegistry,
  type SandboxService,
} from "@repo/sandbox";
import { SANDBOX_PROVIDER_KEYS } from "@repo/wire";
import { Clock, DateTime, Duration, Effect, Exit, Option } from "effect";
import { DUE_CHECK } from "../../due-checks/due-check-bounds.js";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckHandler,
  type DueCheckServices,
  dueCheckMoved,
} from "../../due-checks/due-check-handler.js";
import {
  pausedSandboxResumedForSave,
  pausedSandboxSaveStarted,
  putAwayDeleteRetried,
  putAwayResumed,
  SNAPSHOT_TAKING_GRACE,
  withSaveClaim,
} from "../agent-sandbox-open.js";
import { homeOf } from "../sandbox-home.js";
import { SANDBOX_BOOT_LIMIT } from "../sandbox-use.js";
import { holdingRunnerIfFree } from "./runner-lease.js";
import { pausedRunnerRetired, sandboxPutAwayClaimed } from "./runner-sessions.js";

const PUT_AWAY = {
  AGAIN: SANDBOX_LEASE_TTL,
  RUN_BOUND: Duration.subtract(
    Duration.seconds(DUE_CHECK.MAX_DURATION_SECONDS),
    Duration.seconds(30),
  ),
  SAVES_PER_RECONCILE: 30,
  SAVES_AT_ONCE: 3,
  SAVES_APART: Duration.minutes(1),
} as const;

const CLOUD_PROVIDERS = SANDBOX_PROVIDER_KEYS.filter(isCloudProvider);

interface Placed<S> {
  readonly api: SandboxService;
  readonly sandbox: S;
}

const earlier = (now: number, by: Duration.Duration) => new Date(now - Duration.toMillis(by));

const checkedAgain = Effect.map(Clock.currentTimeMillis, (now) => {
  const every = Duration.toMillis(PUT_AWAY.AGAIN);

  return dueCheckMoved((Math.floor(now / every) + 1) * every);
});

const onEachProvider = <S>(
  read: (api: SandboxService) => Effect.Effect<readonly S[], StoreFailure, DueCheckServices>,
): Effect.Effect<readonly Placed<S>[], StoreFailure, DueCheckServices> =>
  Effect.gen(function* () {
    const registry = yield* SandboxRegistry;

    const placed = yield* Effect.forEach(registry.cloudProviders, (provider) =>
      registry.cloud(provider).pipe(
        Effect.option,
        Effect.tap((api) =>
          Option.isNone(api)
            ? Effect.logWarning("a provider's sandboxes were not read: it did not open").pipe(
                Effect.annotateLogs({ provider }),
              )
            : Effect.void,
        ),
        Effect.flatMap(
          Option.match({
            onNone: () => Effect.succeed([]),
            onSome: (api) =>
              Effect.map(read(api), (sandboxes) => sandboxes.map((sandbox) => ({ api, sandbox }))),
          }),
        ),
      ),
    );

    return placed.flat();
  });

const holdingFreeRunner = <E, R>(agentId: string, body: Effect.Effect<boolean, E, R>) =>
  Effect.map(
    holdingRunnerIfFree(agentId, body.pipe(Effect.timeout(PUT_AWAY.RUN_BOUND))),
    Option.getOrElse(() => false),
  );

const idleSandboxes = (now: number, usedBy: Date, limit: number, only?: string) =>
  onEachProvider((api) => {
    const usedAfter =
      api.untouchedLifetime === undefined || api.pausedSavedAfter !== undefined
        ? undefined
        : earlier(now, Duration.sum(api.untouchedLifetime, SANDBOX_STOP_AFTER));

    return idleAgentSandboxes(
      homeOf(api),
      usedBy,
      usedAfter,
      earlier(now, SANDBOX_BOOT_LIMIT),
      limit,
      CLOUD_PROVIDERS,
      only,
    );
  });

const idleNamed = (sandboxName: string) =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const [idle] = yield* idleSandboxes(now, earlier(now, SANDBOX_LEASE_TTL), 1, sandboxName);

    return idle;
  });

const heldByTurn = (sandboxName: string) =>
  Effect.gen(function* () {
    const row = yield* agentSandboxRelease(sandboxName);

    if (Option.isNone(row) || row.value.state !== AGENT_SANDBOX_STATE.LIVE) return false;
    const usedBy = earlier(yield* Clock.currentTimeMillis, SANDBOX_LEASE_TTL);

    return row.value.usedAt <= usedBy && (yield* hasTurnAtWork(row.value.conversationId));
  });

const idlePutAway = (sandboxName: string) =>
  Effect.gen(function* () {
    const idle = yield* idleNamed(sandboxName);

    if (idle === undefined) return false;

    return yield* holdingFreeRunner(
      idle.sandbox.agentId,
      Effect.gen(function* () {
        if ((yield* idleNamed(sandboxName)) === undefined) return false;

        return yield* Effect.provideService(sandboxPutAwayClaimed(idle.sandbox), Sandbox, idle.api);
      }),
    );
  });

export const SANDBOX_IDLE_CHECK: DueCheckHandler = {
  handle: (sandboxName) =>
    Effect.gen(function* () {
      if (yield* idlePutAway(sandboxName)) return DUE_CHECK_ACTED;

      const held =
        (yield* heldByTurn(sandboxName)) || (yield* idleNamed(sandboxName)) !== undefined;

      return held ? yield* checkedAgain : DUE_CHECK_SETTLED;
    }),
  overdue: (now, graceMs, limit) =>
    Effect.map(
      idleSandboxes(
        now,
        earlier(now, Duration.sum(SANDBOX_LEASE_TTL, Duration.millis(graceMs))),
        limit,
      ),
      (idle) => idle.map(({ sandbox }) => ({ id: sandbox.sandboxName, dueAt: now })),
    ),
};

const takingSandboxes = (since: Date, limit: number, only?: string) =>
  onEachProvider((api) => takingSessionSandboxes(homeOf(api), since, limit, only));

export const SANDBOX_SNAPSHOT_CHECK: DueCheckHandler = {
  handle: (sessionId) =>
    Effect.gen(function* () {
      const by = earlier(yield* Clock.currentTimeMillis, SNAPSHOT_TAKING_GRACE);
      const [taking] = yield* takingSandboxes(by, 1, sessionId);

      if (taking === undefined) return DUE_CHECK_SETTLED;

      const settled = yield* holdingFreeRunner(
        taking.sandbox.agentId,
        putAwayResumed(taking.api, taking.sandbox),
      );

      return settled ? DUE_CHECK_ACTED : yield* checkedAgain;
    }),
  overdue: (now, graceMs, limit) =>
    Effect.map(
      takingSandboxes(
        earlier(now, Duration.sum(SNAPSHOT_TAKING_GRACE, Duration.millis(graceMs))),
        limit,
      ),
      (taking) => taking.map(({ sandbox }) => ({ id: sandbox.sessionId, dueAt: now })),
    ),
};

const savePutOff = (sandbox: IdleAgentSandbox, unusedSince: Date) =>
  Effect.gen(function* () {
    const at = yield* DateTime.nowAsDate;
    const row = yield* agentSandboxRelease(sandbox.sandboxName);

    if (Option.isNone(row) || row.value.usedAt > unusedSince) return;
    yield* recordSessionSandboxPaused(sandbox.sessionId, sandbox.sandboxName, at);
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`an unsaved sandbox kept its place in the queue: ${failure._tag}`),
    ),
  );

const stillUnused = (sandbox: IdleAgentSandbox, unusedSince: Date) =>
  Effect.gen(function* () {
    const row = yield* agentSandboxRelease(sandbox.sandboxName);

    if (Option.isNone(row) || row.value.usedAt > unusedSince) return false;

    return !(yield* hasOpenTurn(row.value.conversationId));
  });

const saveStarted = (api: SandboxService, sandbox: IdleAgentSandbox, unusedSince: Date) =>
  Effect.gen(function* () {
    const unused = stillUnused(sandbox, unusedSince);

    if (!(yield* unused)) return false;

    return yield* withSaveClaim(
      sandbox.sessionId,
      Effect.gen(function* () {
        const resumed = yield* pausedRunnerRetired(sandbox, (command) =>
          pausedSandboxResumedForSave(api, sandbox, command, unused),
        );

        if (resumed === undefined) return false;

        return yield* pausedSandboxSaveStarted(api, sandbox, resumed);
      }),
    );
  }).pipe(
    Effect.onExit((exit) =>
      Exit.isSuccess(exit) && exit.value ? Effect.void : savePutOff(sandbox, unusedSince),
    ),
  );

const unusedSandboxes = (now: number, limit: number, only?: string) =>
  onEachProvider((api) =>
    api.pausedSavedAfter === undefined
      ? Effect.succeed([])
      : pausedAgentSandboxesUnused(homeOf(api), earlier(now, api.pausedSavedAfter), limit, only),
  );

export const SANDBOX_SAVE_CHECK: DueCheckHandler = {
  handle: (sandboxName) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const [unused] = yield* unusedSandboxes(now, 1, sandboxName);

      if (unused === undefined) return DUE_CHECK_SETTLED;
      const { api, sandbox } = unused;

      const started = yield* holdingFreeRunner(
        sandbox.agentId,
        saveStarted(api, sandbox, earlier(now, api.pausedSavedAfter ?? Duration.zero)),
      );

      return started ? DUE_CHECK_ACTED : yield* checkedAgain;
    }),
  overdue: (now, _graceMs, limit) =>
    Effect.map(unusedSandboxes(now, limit), (unused) =>
      unused.slice(0, PUT_AWAY.SAVES_PER_RECONCILE).map(({ sandbox }, place) => ({
        id: sandbox.sandboxName,
        dueAt:
          now +
          Math.floor(place / PUT_AWAY.SAVES_AT_ONCE) * Duration.toMillis(PUT_AWAY.SAVES_APART),
      })),
    ),
};

const deletePendingSandboxes = (limit: number, only?: string) =>
  onEachProvider((api) => deletePendingAgentSandboxes(homeOf(api), limit, only));

export const SANDBOX_DELETE_CHECK: DueCheckHandler = {
  handle: (sandboxName) =>
    Effect.gen(function* () {
      const [pending] = yield* deletePendingSandboxes(1, sandboxName);

      if (pending === undefined) return DUE_CHECK_SETTLED;

      const deleted = yield* holdingFreeRunner(
        pending.sandbox.agentId,
        putAwayDeleteRetried(pending.api, sandboxName),
      );

      return deleted ? DUE_CHECK_ACTED : yield* checkedAgain;
    }),
  overdue: (now, _graceMs, limit) =>
    Effect.map(deletePendingSandboxes(limit), (pending) =>
      pending.map(({ sandbox }) => ({ id: sandbox.sandboxName, dueAt: now })),
    ),
};
