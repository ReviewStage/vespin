import { expect, it } from "@effect/vitest";
import { UPDATE_FAILURE, UPDATE_STATUS } from "@repo/settings/update";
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
  vmsRunning: false,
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

it.effect.each([
  ["404 Not Found\nHeaders: {}", UPDATE_FAILURE.HTTP],
  ["Cannot find channel update info: HttpError: 503", UPDATE_FAILURE.HTTP],
  ["net::ERR_CERT_DATE_INVALID", UPDATE_FAILURE.NETWORK],
  ["ENOSPC: no space left on device, write", UPDATE_FAILURE.DISK_SPACE],
  ["ditto: /private/tmp/update: No space left on device", UPDATE_FAILURE.DISK_SPACE],
  ["sha512 checksum mismatch, expected a, got b", UPDATE_FAILURE.CHECKSUM],
  ["ditto: Couldn't read PKZip signature", UPDATE_FAILURE.EXTRACT],
  ["Failed to copy bundle a to directory b", UPDATE_FAILURE.INSTALL],
  ["Code signature at URL a did not pass validation", UPDATE_FAILURE.SIGNATURE],
  ["something no pattern names", undefined],
] as const)("an update that failed with %j is told as %s", ([message, failure]) =>
  Effect.gen(function* () {
    const { service, events } = yield* serviceFixture();
    void service.check();
    events().onChecking();
    events().onError(message);

    const snapshot = service.snapshot();
    expect(snapshot.status).toBe(UPDATE_STATUS.ERROR);
    expect("failure" in snapshot ? snapshot.failure : undefined).toBe(failure);
  }),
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

it.effect("a focused window, unsaved work, a running VM, or the setting holds the restart", () =>
  Effect.gen(function* () {
    let reading: IdleRestartReading = { ...AWAY, windowFocused: true };
    const { events, installs } = yield* serviceFixture(() => reading);
    events().onDownloaded("2.0.0");

    yield* TestClock.adjust(MINUTE_MS);
    reading = { ...AWAY, atStake: true };
    yield* TestClock.adjust(MINUTE_MS);
    reading = { ...AWAY, vmsRunning: true };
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

it.effect("a listener that throws on a change throws to the event that made it", () =>
  Effect.gen(function* () {
    const broken = new Error("the menu could not be drawn");
    let heard: UpdaterEngineEvents | undefined;

    yield* UpdateService.make({
      currentVersion: "1.0.0",
      onChange: () => {
        throw broken;
      },
      engine: {
        wire: (events) => {
          heard = events;
        },
        checkForUpdates: () => new Promise<void>(() => undefined),
        quitAndInstall: () => undefined,
        clearCachedUpdate: async () => undefined,
      },
      report: () => undefined,
    });

    expect(() => heard?.onDownloaded("2.0.0")).toThrow(broken);
  }).pipe(Effect.scoped),
);
