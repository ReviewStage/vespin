import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { UPDATE_STATUS } from "@repo/settings/update";
import { Effect } from "effect";
import { type UpdaterEngine, type UpdaterEngineEvents, UpdateService } from "./update-service.js";

const OFFLINE = "net::ERR_INTERNET_DISCONNECTED";

const READY_ON = (latestVersion: string) => ({
  status: UPDATE_STATUS.READY,
  currentVersion: "1.0.0",
  installSupported: true,
  latestVersion,
});

const serviceFixture = () =>
  Effect.gen(function* () {
    const asked: string[] = [];
    let heard: UpdaterEngineEvents | undefined;

    const engine: UpdaterEngine = {
      wire: (events) => {
        heard = events;
      },
      checkForUpdates: () => {
        asked.push("check");

        return new Promise<void>(() => undefined);
      },
      quitAndInstall: () => {
        asked.push("quit and install");
      },
      clearCachedUpdate: async () => undefined,
    };

    const service = yield* UpdateService.make({
      currentVersion: "1.0.0",
      onChange: () => undefined,
      engine,
      report: () => undefined,
    });

    const events = () => {
      assert.ok(heard, "the service wires the engine as it is made");

      return heard;
    };

    return { service, events, asked };
  });

it.effect("a ready update that checks and finds a newer release ends ready on the newer one", () =>
  Effect.gen(function* () {
    const { service, events, asked } = yield* serviceFixture();
    events().onDownloaded("2.0.0");

    void service.check();
    events().onChecking();
    events().onAvailable("2.1.0");
    assert.deepEqual(service.snapshot(), READY_ON("2.0.0"));
    events().onDownloaded("2.1.0");

    assert.deepEqual(asked, ["check"]);
    assert.deepEqual(service.snapshot(), READY_ON("2.1.0"));
  }).pipe(Effect.scoped),
);

it.effect("a ready update whose check cannot reach the feed stays ready", () =>
  Effect.gen(function* () {
    const { service, events } = yield* serviceFixture();
    events().onDownloaded("2.0.0");

    void service.check();
    events().onError(OFFLINE);

    assert.deepEqual(service.snapshot(), READY_ON("2.0.0"));
  }).pipe(Effect.scoped),
);

it.effect("an install in flight never checks or swaps its download", () =>
  Effect.gen(function* () {
    const { service, events, asked } = yield* serviceFixture();
    events().onDownloaded("2.0.0");
    service.install();

    void service.check();
    events().onDownloaded("2.1.0");

    assert.deepEqual(asked, ["quit and install"]);
    assert.deepEqual(service.snapshot(), READY_ON("2.0.0"));
  }).pipe(Effect.scoped),
);
