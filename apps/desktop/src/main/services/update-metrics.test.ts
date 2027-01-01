import { MainSleeps } from "@repo/host/main-stall";
import { INSTALL_MODE, type UpdaterEngineEvents } from "@repo/host/update-service";
import { expect, test, vi } from "vitest";
import { timedUpdater } from "./update-metrics";

const PROGRESS = { percent: 50, transferredBytes: 5, totalBytes: 10 };

function timed() {
  const distribution = vi.fn();
  const flush = vi.fn(async () => true);
  const sleeps = new MainSleeps();
  const clock = { at: 1_000 };
  let wired: UpdaterEngineEvents | undefined;

  const updater = timedUpdater(
    {
      wire: (events) => {
        wired = events;
      },
      checkForUpdates: async () => undefined,
      quitAndInstall: () => undefined,
      clearCachedUpdate: async () => undefined,
    },
    {
      sentry: { metrics: { distribution }, flush },
      sleeps,
      now: () => clock.at,
      appVersion: "1.2.3",
    },
  );

  const heard = {
    onChecking: vi.fn(),
    onAvailable: vi.fn(),
    onNotAvailable: vi.fn(),
    onProgress: vi.fn(),
    onDownloaded: vi.fn(),
    onError: vi.fn(),
  };

  updater.engine.wire(heard);

  if (wired === undefined) throw new Error("the updater wires its engine");

  const pass = (ms: number) => {
    clock.at += ms;
  };

  return { updater, events: wired, heard, distribution, flush, sleeps, clock, pass };
}

function sent(metric: string, ms: number, outcome: string, mode?: string) {
  return [
    metric,
    ms,
    {
      unit: "millisecond",
      attributes: {
        "update.outcome": outcome,
        ...(mode === undefined ? undefined : { "update.install_mode": mode }),
        "app.version": "1.2.3",
        "os.arch": process.arch,
      },
    },
  ];
}

test("a check and the download it starts are each timed with how they ended", async () => {
  const { updater, events, heard, distribution, pass } = timed();

  await updater.engine.checkForUpdates();
  pass(300);
  events.onAvailable("2.0.0");
  pass(9_000);
  events.onProgress(PROGRESS);
  events.onDownloaded("2.0.0");

  await updater.engine.checkForUpdates();
  pass(200);
  events.onAvailable("2.0.0");
  pass(50);
  events.onDownloaded("2.0.0");

  await updater.engine.checkForUpdates();
  pass(100);
  events.onNotAvailable();

  expect(distribution.mock.calls).toEqual([
    sent("desktop.update.check", 300, "available"),
    sent("desktop.update.download", 9_000, "downloaded"),
    sent("desktop.update.check", 200, "available"),
    sent("desktop.update.download", 50, "cached"),
    sent("desktop.update.check", 100, "up_to_date"),
  ]);
  expect(heard.onDownloaded).toHaveBeenCalledTimes(2);
});

test("a failure names only its stage and class, once, and never its message", async () => {
  const { updater, events, heard, distribution, pass } = timed();

  await updater.engine.checkForUpdates();
  pass(100);
  events.onError("net::ERR_INTERNET_DISCONNECTED");
  events.onError("net::ERR_INTERNET_DISCONNECTED");

  await updater.engine.checkForUpdates();
  events.onAvailable("2.0.0");
  pass(700);
  events.onError("sha512 checksum mismatch at https://example.test/secret.zip");

  expect(distribution.mock.calls).toEqual([
    sent("desktop.update.check", 100, "unreachable"),
    sent("desktop.update.check", 0, "available"),
    sent("desktop.update.download", 700, "failed"),
  ]);
  expect(heard.onError).toHaveBeenCalledTimes(3);
});

test("an install is sent before the app hands off, and one that does not restart is told", async () => {
  const { updater, events, distribution, flush, pass } = timed();

  const install = vi.fn(() => expect(flush).toHaveBeenCalledOnce());

  await updater.handOff({
    mode: INSTALL_MODE.ASKED,
    beforeRestart: async () => pass(800),
    install,
  });
  expect(distribution.mock.calls).toEqual([
    sent("desktop.update.install", 800, "handed_off", "asked"),
  ]);
  expect(install).toHaveBeenCalledOnce();

  pass(200);
  events.onError("Failed to copy bundle");

  await updater.handOff({
    mode: INSTALL_MODE.IDLE,
    beforeRestart: async () => undefined,
    install: () => undefined,
  });
  pass(60_000);
  await updater.stalled();

  expect(flush).toHaveBeenCalledTimes(3);

  expect(distribution.mock.calls.slice(1)).toEqual([
    sent("desktop.update.install", 1_000, "failed", "asked"),
    sent("desktop.update.install", 0, "handed_off", "idle"),
    sent("desktop.update.install", 60_000, "stalled", "idle"),
  ]);
});

test("an install goes ahead when its metric cannot be sent", async () => {
  const { updater, flush } = timed();
  const install = vi.fn();
  flush.mockRejectedValueOnce(new Error("Sentry is out of reach"));

  await expect(
    updater.handOff({ mode: INSTALL_MODE.ASKED, beforeRestart: async () => undefined, install }),
  ).rejects.toThrow("Sentry is out of reach");
  expect(install).toHaveBeenCalledOnce();
});

test("an install that fails while a refresh is in flight is told as the install", async () => {
  const { updater, events, distribution, pass } = timed();

  await updater.engine.checkForUpdates();
  await updater.handOff({
    mode: INSTALL_MODE.ASKED,
    beforeRestart: async () => undefined,
    install: () => undefined,
  });
  distribution.mockClear();
  pass(200);
  events.onError("Failed to copy bundle");

  expect(distribution.mock.calls).toEqual([sent("desktop.update.install", 200, "failed", "asked")]);
});

test("a download the Mac slept through is not timed", async () => {
  const { updater, events, distribution, sleeps, clock, pass } = timed();

  await updater.engine.checkForUpdates();
  events.onAvailable("2.0.0");
  distribution.mockClear();
  pass(1_000);
  sleeps.suspended(clock.at);
  pass(3_600_000);
  sleeps.resumed(clock.at);
  events.onDownloaded("2.0.0");

  expect(distribution).not.toHaveBeenCalled();
});
