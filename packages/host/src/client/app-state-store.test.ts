import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { SyncTelemetry } from "@repo/sync";
import { recordingTelemetry } from "@repo/sync/testing";
import { Context } from "effect";
import { vi } from "vitest";
import { sessionReplayBootstrap } from "../app-state.js";
import { TEST_RUN, testAppState } from "../testing/app-state.js";
import { AppStateStore, initialAppState } from "./app-state-store.js";

it("a device that does not share usage data never records, nor one whose settings are not read yet", () => {
  const app = testAppState();
  app.update({ sessionReplay: { permitted: true, accountId: "person", halted: false } });

  assert.equal(sessionReplayBootstrap(app.snapshot(), false).permitted, false);
  assert.equal(sessionReplayBootstrap(app.snapshot(), undefined).permitted, false);
});

it("an unpackaged build reads flags and never records, and reads none offline or once halted", () => {
  const app = testAppState();
  const run = { ...app.snapshot().run, packaged: false };
  const online = { permitted: true, accountId: "person", halted: false };

  const word = (sessionReplay: typeof online, packaged = false) => {
    const { flags, permitted } = sessionReplayBootstrap(
      { run: { ...run, packaged }, sessionReplay },
      true,
    );

    return { flags, permitted };
  };

  assert.deepEqual(word(online), { flags: true, permitted: false });
  assert.deepEqual(word(online, true), { flags: true, permitted: true });
  assert.deepEqual(word({ ...online, permitted: false }), { flags: false, permitted: false });
  assert.deepEqual(word({ ...online, halted: true }), { flags: false, permitted: false });
});

it("a patch that hands a slice back is not walked, and moves neither it nor the document", () => {
  const app = testAppState();
  let walked = 0;

  const waiting = new Proxy(app.snapshot().inbox.waiting, {
    ownKeys: (held) => {
      walked += 1;

      return Reflect.ownKeys(held);
    },
    getOwnPropertyDescriptor: (held, key) => {
      walked += 1;

      return Reflect.getOwnPropertyDescriptor(held, key);
    },
  });

  app.update({ inbox: { ...app.snapshot().inbox, waiting } });
  const held = app.snapshot();
  walked = 0;
  app.update({ inbox: held.inbox });
  assert.equal(app.snapshot(), held);

  app.update({ inbox: held.inbox, network: { online: false, reachable: false } });
  assert.equal(app.snapshot().inbox, held.inbox);
  assert.equal(app.snapshot().version, held.version + 1);
  assert.equal(walked, 0);
});

it("a write that holds the document over 50ms is reported, and a quicker one is not", ({
  onTestFinished,
}) => {
  let now = 0;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  onTestFinished(() => clock.mockRestore());
  const telemetry = recordingTelemetry();

  const app = new AppStateStore(
    initialAppState(TEST_RUN, true, []),
    Context.make(SyncTelemetry, telemetry.sink),
  );

  const writtenIn = (milliseconds: number, online: boolean) =>
    app.update({
      get network() {
        now += milliseconds;

        return { online, reachable: online };
      },
    });

  writtenIn(50, false);
  assert.deepEqual(telemetry.of("host.delivery.slow"), []);
  writtenIn(60, true);
  assert.deepEqual(telemetry.of("host.delivery.slow"), [
    { name: "host.delivery.slow", value: 60, attributes: { phase: "app_state_store" } },
  ]);
});
