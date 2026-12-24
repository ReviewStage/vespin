import { ConfigProvider, Context, Deferred, Effect, Layer, Stream } from "effect";
import * as FileSystem from "effect/FileSystem";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Path from "effect/Path";
import {
  ACCOUNT_PROVIDER,
  ACCOUNT_STATUS,
} from "../../../packages/credentials/src/account/snapshot.js";
import type { PRODUCT_PLATFORM } from "../../../packages/features/src/analytics/index.js";
import { INBOX_ITEMS_READ } from "../../../packages/features/src/inbox-live.js";
import { LIVE_POLL } from "../../../packages/features/src/live-wire.js";
import { SYNC_SWITCHES } from "../../../packages/features/src/sync-families.js";
import { TASKS_READ } from "../../../packages/features/src/tasks-view.js";
import { RUN_PROFILE } from "../../../packages/host/src/app-state.js";
import {
  AppStateStore,
  initialAppState,
} from "../../../packages/host/src/client/app-state-store.js";
import { createOperatorClient } from "../../../packages/host/src/client/operator-client.js";
import { hostAssemblyLayer } from "../../../packages/host/src/compose-host.js";
import { HostAssemblyTag, hostStandingLayer } from "../../../packages/host/src/effect/host.js";
import { hostKernelLayer } from "../../../packages/host/src/effect/kernel.js";
import {
  AppIdentity,
  Environment,
  ExternalOpener,
  IdSource,
  RunMode,
  reporterLayer,
  ServiceOrigin,
  ShutdownSignal,
  StateRoot,
} from "../../../packages/host/src/effect/seams.js";
import { FirstDrawn } from "../../../packages/host/src/first-drawn.js";
import {
  ALL_CLIENT_CAPABILITIES,
  hostCapabilities,
} from "../../../packages/host/src/host-concerns.js";
import { runModeFor } from "../../../packages/host/src/run-mode.js";
import { SettingsStore } from "../../../packages/host/src/settings-store.js";
import { fixedAccountSource } from "../../../packages/host/src/testing/fixed-account-source.js";
import {
  ACCOUNT,
  type AccountSize,
  type FirstSync,
  REPLICA,
  type Replica,
  type Stall,
} from "./account.js";

const TICK_MS = 4;

const NOTED_MS = 50;

const LONG_MS = 100;

const QUIET_MS = 1_500;

const DEADLINE_MS = 300_000;

const IDENTITY = { appVersion: "0.0.0-first-sync", packaged: true } as const;

export interface Placement {
  readonly origin: string;
  readonly stateRoot: string;
  readonly platform: (typeof PRODUCT_PLATFORM)["WEB" | "DESKTOP"];
  readonly replica: Replica;
  readonly size: AccountSize;
}

function stallsSeen() {
  const stalls: Stall[] = [];
  let last = performance.now();
  let longest = 0;
  let timer: ReturnType<typeof setTimeout>;

  const tick = () => {
    const at = performance.now();
    const ms = at - last - TICK_MS;

    longest = Math.max(longest, ms);

    if (ms >= NOTED_MS) stalls.push({ at: last, ms });
    last = at;
    timer = setTimeout(tick, TICK_MS);
  };

  timer = setTimeout(tick, TICK_MS);

  return { stalls, longest: () => longest, stop: () => clearTimeout(timer) };
}

interface InboxWatchedFetch {
  readonly fetch: typeof fetch;
  readonly wholeInboxAt: () => number | undefined;
}

function inboxWatchedFetch(): InboxWatchedFetch {
  let wholeAt: number | undefined;

  return {
    wholeInboxAt: () => wholeAt,
    fetch: (input, init) => {
      const { pathname, searchParams } = new URL(input instanceof Request ? input.url : input);

      const asksWhatMoved =
        (searchParams.get(LIVE_POLL.SYNC) ?? "") !== "" &&
        (searchParams.get(LIVE_POLL.PAGE) ?? "") === "";

      if (pathname === INBOX_ITEMS_READ.path && asksWhatMoved) wholeAt ??= performance.now();

      return fetch(input, init);
    },
  };
}

const replicaChosen = (stateRoot: string, replica: Replica) =>
  Effect.gen(function* () {
    if (replica === REPLICA.MEMORY) return;

    const settings = new SettingsStore({
      directory: () => stateRoot,
      cipher: undefined,
      sessionAccountEmail: () => Effect.succeed(ACCOUNT.EMAIL),
      fileSystem: yield* FileSystem.FileSystem,
      path: yield* Path.Path,
    });

    yield* settings.cacheExperiments(
      ACCOUNT.EMAIL,
      Object.fromEntries(SYNC_SWITCHES.map((family) => [family, true])),
    );
  });

export const firstSync = ({ origin, stateRoot, platform, replica, size }: Placement) =>
  Effect.gen(function* () {
    yield* replicaChosen(stateRoot, replica);
    const services = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
    const drawn = yield* Deferred.make<void>();
    const { fetch: watched, wholeInboxAt } = inboxWatchedFetch();

    const http = FetchHttpClient.layer.pipe(
      Layer.provide(Layer.succeed(FetchHttpClient.Fetch, watched)),
    );

    const seams = Layer.mergeAll(
      Layer.succeed(StateRoot, stateRoot),
      Layer.succeed(FirstDrawn, Deferred.await(drawn)),
      Layer.succeed(RunMode, runModeFor({ capture: false, fixture: false })),
      Layer.succeed(AppIdentity, { ...IDENTITY, platform }),
      Layer.succeed(Environment, ConfigProvider.fromEnvRecord({})),
      Layer.succeed(IdSource, { create: () => crypto.randomUUID() }),
      Layer.succeed(ExternalOpener, { open: async () => undefined }),
      reporterLayer(() => undefined),
      Layer.succeed(ShutdownSignal, { notify: undefined }),
      Layer.succeed(ServiceOrigin, origin),
      fixedAccountSource({
        account: {
          status: ACCOUNT_STATUS.SIGNED_IN,
          id: ACCOUNT.ID,
          email: ACCOUNT.EMAIL,
          provider: ACCOUNT_PROVIDER.GITHUB,
        },
      }),
      http,
      Layer.succeedContext(services),
    );

    const seen = stallsSeen();
    yield* Effect.addFinalizer(() => Effect.sync(seen.stop));
    const startedAt = performance.now();

    const assembled = yield* Layer.build(
      hostAssemblyLayer([]).pipe(Layer.provide(Layer.provideMerge(hostKernelLayer, seams))),
    );

    const assembly = Context.get(assembled, HostAssemblyTag);
    const running: Context.Context<never> = yield* Effect.context();

    const state = new AppStateStore(
      initialAppState(
        {
          launch: { profile: RUN_PROFILE.IDLE, captureMode: false, fixtureMode: false },
          runMode: { requiresAccount: true, sendsNetwork: true },
          ...IDENTITY,
          platform: "darwin",
        },
        false,
        hostCapabilities(assembly.concerns, ALL_CLIENT_CAPABILITIES),
      ),
      running,
    );

    let firstListAt: number | undefined;
    let wholeListAt: number | undefined;
    let longestBlockBeforeListMs = 0;
    let changedAt = startedAt;

    yield* Effect.forkScoped(
      Stream.runForEach(state.changes, ({ tasks }) =>
        Effect.sync(() => {
          changedAt = performance.now();

          if (tasks.listStatus !== TASKS_READ.READY) return;
          const listed = state.taskList();

          if (firstListAt === undefined && listed.tasks.length > 0) {
            firstListAt = changedAt;
            longestBlockBeforeListMs = seen.longest();
            Deferred.doneUnsafe(drawn, Effect.void);
          }

          if (listed.tasks.length === size.tasks && listed.taskAgents?.length === size.agents) {
            wholeListAt ??= changedAt;
          }
        }),
      ),
    );

    const operator = yield* createOperatorClient({
      report: () => undefined,
      gateway: assembly.gateway,
      acts: assembly.acts,
      state,
    });

    yield* Layer.build(hostStandingLayer.pipe(Layer.provide(Layer.succeedContext(assembled))));
    yield* operator.start();

    const synced = () => {
      const inboxAt = wholeInboxAt();

      return wholeListAt === undefined || inboxAt === undefined
        ? undefined
        : Math.max(wholeListAt, inboxAt);
    };

    const quiet = () => {
      const syncedAt = synced();

      if (syncedAt === undefined) return false;
      const last = seen.stalls.at(-1);
      const busyUntil = Math.max(syncedAt, changedAt, last === undefined ? 0 : last.at + last.ms);

      return performance.now() - busyUntil >= QUIET_MS;
    };

    while (!quiet()) {
      if (performance.now() - startedAt > DEADLINE_MS) {
        return yield* Effect.die(
          new Error(
            `the first sync did not settle: ${JSON.stringify({ firstListAt, wholeListAt, wholeInboxAt: wholeInboxAt(), tasks: state.taskList().tasks.length })}`,
          ),
        );
      }

      yield* Effect.sleep(100);
    }

    const { tasks, taskAgents } = state.taskList();

    const listMs = (firstListAt ?? Number.NaN) - startedAt;
    const stalls = seen.stalls.map(({ at, ms }) => ({ at: at - startedAt, ms }));
    const long = stalls.filter(({ ms }) => ms >= LONG_MS);

    return {
      firstListMs: listMs,
      firstSyncMs: (synced() ?? Number.NaN) - startedAt,
      longestBlockMs: seen.longest(),
      longestBlockBeforeListMs,
      blocksOver100: long.length,
      blockedOver100Ms: long.reduce((sum, { ms }) => sum + ms, 0),
      tasks: tasks.length,
      agents: taskAgents?.length ?? 0,
      stalls,
    } satisfies FirstSync;
  }).pipe(Effect.scoped);
