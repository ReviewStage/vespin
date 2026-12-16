import { expect, it } from "@effect/vitest";
import { UPDATE_STATUS } from "@repo/settings/update";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import {
  type IdleRestartReading,
  INSTALL_MODE,
  type InstallMode,
  type UpdaterEngine,
  type UpdaterEngineEvents,
  UpdateService,
} from "./update-service.js";

const READY_ON = (latestVersion: string) => ({
  status: UPDATE_STATUS.READY,
  currentVersion: "1.0.0",
  installSupported: true,
  latestVersion,
});

const AWAY: IdleRestartReading = {
  enabled: true,
  windowFocused: false,
  screenLocked: true,
  idleMs: 0,
  atStake: false,
};

const MINUTE_MS = 60 * 1000;

const serviceFixture = (reading?: () => IdleRestartReading) =>
  Effect.gen(function* () {
    const asked: string[] = [];
    const installs: InstallMode[] = [];
    let heard: UpdaterEngineEvents | undefined;

    const engine: UpdaterEngine = {
      wire: (events) => {
        heard = events;
      },
      checkForUpdates: () => {
        asked.push("check");

        return new Promise<void>(() => undefined);
      },
      quitAndInstall: (mode) => {
        asked.push("quit and install");
        installs.push(mode);
      },
      clearCachedUpdate: async () => undefined,
    };

    const service = yield* UpdateService.make({
      currentVersion: "1.0.0",
      onChange: () => undefined,
      engine,
      idleRestart: reading === undefined ? undefined : { read: reading },
      report: () => undefined,
    });

    const events = () => {
      if (heard === undefined) throw new Error("the service wires the engine as it is made");

      return heard;
    };

    return { service, events, asked, installs };
  });

it.effect("a ready update that checks and finds a newer release ends ready on the newer one", () =>
  Effect.gen(function* () {
    const { service, events, asked } = yield* serviceFixture();
    events().onDownloaded("2.0.0");

    void service.check();
    events().onChecking();
    events().onAvailable("2.1.0");
    expect(service.snapshot()).toEqual(READY_ON("2.0.0"));
    events().onDownloaded("2.1.0");

    expect(asked).toEqual(["check"]);
    expect(service.snapshot()).toEqual(READY_ON("2.1.0"));
  }).pipe(Effect.scoped),
);

it.effect("a ready update whose refresh fails stays ready and checks again", () =>
  Effect.gen(function* () {
    const { service, events, asked } = yield* serviceFixture();
    events().onDownloaded("2.0.0");

    void service.check();
    events().onError("HttpError: 404 Not Found");
    void service.check();

    expect(asked).toEqual(["check", "check"]);
    expect(service.snapshot()).toEqual(READY_ON("2.0.0"));
  }).pipe(Effect.scoped),
);

it.effect("a refresh or a restart in flight starts no second check", () =>
  Effect.gen(function* () {
    const { service, events, asked } = yield* serviceFixture();
    events().onDownloaded("2.0.0");

    void service.check();
    void service.check();
    service.install();
    events().onDownloaded("2.1.0");
    void service.check();

    expect(asked).toEqual(["check", "quit and install"]);
    expect(service.snapshot()).toEqual(READY_ON("2.1.0"));
  }).pipe(Effect.scoped),
);

it.effect("a ready update installs on its own once the Mac is locked and nothing is at stake", () =>
  Effect.gen(function* () {
    const { events, installs } = yield* serviceFixture(() => AWAY);
    events().onDownloaded("2.0.0");

    yield* TestClock.adjust(MINUTE_MS);

    expect(installs).toEqual([INSTALL_MODE.IDLE]);
  }).pipe(Effect.scoped),
);

it.effect("a ready update installs on its own only after fifteen idle minutes", () =>
  Effect.gen(function* () {
    let idleMs = 14 * MINUTE_MS;

    const { events, installs } = yield* serviceFixture(() => ({
      ...AWAY,
      screenLocked: false,
      idleMs,
    }));

    events().onDownloaded("2.0.0");

    yield* TestClock.adjust(MINUTE_MS);
    expect(installs).toEqual([]);
    idleMs = 15 * MINUTE_MS;
    yield* TestClock.adjust(MINUTE_MS);

    expect(installs).toEqual([INSTALL_MODE.IDLE]);
  }).pipe(Effect.scoped),
);

it.effect("a focused window, unsaved work, or the setting turned off holds the restart", () =>
  Effect.gen(function* () {
    let reading: IdleRestartReading = { ...AWAY, windowFocused: true };
    const { events, installs } = yield* serviceFixture(() => reading);
    events().onDownloaded("2.0.0");

    yield* TestClock.adjust(MINUTE_MS);
    reading = { ...AWAY, atStake: true };
    yield* TestClock.adjust(MINUTE_MS);
    reading = { ...AWAY, enabled: false };
    yield* TestClock.adjust(MINUTE_MS);
    expect(installs).toEqual([]);
    reading = AWAY;
    yield* TestClock.adjust(MINUTE_MS);

    expect(installs).toEqual([INSTALL_MODE.IDLE]);
  }).pipe(Effect.scoped),
);

it.effect("an idle install that did not restart is not tried again for the same version", () =>
  Effect.gen(function* () {
    const { events, installs } = yield* serviceFixture(() => AWAY);
    events().onDownloaded("2.0.0");

    yield* TestClock.adjust(MINUTE_MS);
    yield* TestClock.adjust(10 * MINUTE_MS);
    expect(installs).toEqual([INSTALL_MODE.IDLE]);
    events().onDownloaded("2.1.0");
    yield* TestClock.adjust(MINUTE_MS);

    expect(installs).toEqual([INSTALL_MODE.IDLE, INSTALL_MODE.IDLE]);
  }).pipe(Effect.scoped),
);

it.effect("a wake checks for an update unless one was checked in the last half hour", () =>
  Effect.gen(function* () {
    const { service, events, asked } = yield* serviceFixture();
    service.start();
    yield* TestClock.adjust(0);
    events().onNotAvailable();
    service.woke();
    expect(asked).toEqual(["check"]);
    yield* TestClock.adjust(30 * MINUTE_MS);
    service.woke();

    expect(asked).toEqual(["check", "check"]);
  }).pipe(Effect.scoped),
);
