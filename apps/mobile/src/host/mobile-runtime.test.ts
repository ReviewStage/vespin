import { NodeFileSystem } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { ACCOUNT_PROVIDER } from "@repo/credentials/snapshot";
import { ACT_KIND } from "@repo/host/acts";
import { recordingTelemetry } from "@repo/host/testing/recording-telemetry";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Effect } from "effect";
import { expect, vi } from "vitest";
import { expoSqliteDriver } from "./expo-sqlite-driver.js";
import { startMobileHost } from "./mobile-runtime.js";
import { nodeOpenDatabase, nodeOpenDatabaseAsync } from "./node-sqlite-stand-in.js";
import { stubAuthFetch, stubAuthSession } from "./stub-auth-server.js";

it.live("the host's store and live reads measure into the telemetry the app starts it with", () =>
  Effect.gen(function* () {
    vi.spyOn(globalThis, "fetch").mockImplementation(stubAuthFetch);
    const stateRoot = yield* temporaryDirectoryScoped("mobile-runtime-");
    const telemetry = recordingTelemetry();
    let vaulted: string | undefined;

    const host = yield* Effect.acquireRelease(
      Effect.promise(() =>
        startMobileHost({
          fixture: undefined,
          fixtureScenario: {},
          appVersion: "0.1.0",
          stateRoot,
          errorReporting: telemetry.layer,
          device: {
            fileSystem: NodeFileSystem.layer,
            createId: () => crypto.randomUUID(),
            deviceZone: () => "UTC",
            openExternal: () => Promise.resolve(),
            openSheet: () => Promise.resolve(),
            openSocket: () => Effect.succeed({ unreachable: true }),
            onAppActiveChanged: () => () => undefined,
            onNetworkChanged: () => () => undefined,
            tokenVault: {
              read: Effect.sync(() => vaulted),
              write: (tokens) =>
                Effect.sync(() => {
                  vaulted = tokens;
                }),
              clear: Effect.sync(() => {
                vaulted = undefined;
              }),
            },
            authSession: stubAuthSession,
            keepShareToken: () => true,
            setBadgeCount: () => undefined,
            localDatabaseDriver: expoSqliteDriver(nodeOpenDatabase, nodeOpenDatabaseAsync),
          },
        }),
      ),
      (standing) => Effect.promise(() => standing.close()),
    );

    yield* Effect.promise(() =>
      host.acts[ACT_KIND.ACCOUNT_BEGIN_SIGN_IN]({ provider: ACCOUNT_PROVIDER.GITHUB }),
    );
    host.begin();

    yield* Effect.promise(() =>
      vi.waitFor(() => expect(telemetry.named("storage.sqlite.open")).not.toEqual([])),
    );

    const stop = host.follow(
      () => Promise.reject(new Error("refused")),
      () => undefined,
    );

    yield* Effect.promise(() =>
      vi.waitFor(() => expect(telemetry.named("sync.stream.failures")).not.toEqual([])),
    );
    stop();
  }).pipe(
    Effect.scoped,
    Effect.provide(NodeFileSystem.layer),
    Effect.ensuring(Effect.sync(() => vi.restoreAllMocks())),
  ),
);
