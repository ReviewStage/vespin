import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { DatabaseServices } from "@repo/database/core/query";
import { markSessionSnapshotTaking } from "@repo/database/models/agent-session-sandboxes";
import { getTestDB, openAccount } from "@repo/database/testing";
import { SandboxRegistry } from "@repo/sandbox";
import { Clock, Context, Duration, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import {
  FAKE_IMAGE,
  fakeCdpDialer,
  fakeCdpPeer,
  fakeSandboxApi,
  recordedFakeSandbox,
} from "../../testing/agent-browser-fake.js";
import { agentBrowserOver } from "./agent-browser.js";

const SESSION = "wrun_browser_fixture";

const RECORDED_NAME = "agent-sandbox-browser-fixture";

it.layer(getTestDB())("an agent's browser", (it) => {
  it.effect("never starts in a running sandbox whose put-away's snapshot is marked", () =>
    Effect.gen(function* () {
      const sandbox = fakeSandboxApi({ status: "running", sessionId: SESSION });
      yield* recordedFakeSandbox(yield* openAccount, SESSION);

      yield* markSessionSnapshotTaking(
        { sessionId: SESSION, source: "put-away-fixture" },
        RECORDED_NAME,
        new Date(yield* Clock.currentTimeMillis),
      );

      const browser = agentBrowserOver(
        sandbox.api,
        fakeCdpDialer(yield* fakeCdpPeer()),
        FAKE_IMAGE,
        Context.add(yield* Effect.context<DatabaseServices>(), SandboxRegistry, sandbox.registry),
      );

      const ensuring = yield* Effect.forkChild(Effect.flip(browser.ensure(SESSION)));

      while (ensuring.pollUnsafe() === undefined) yield* TestClock.adjust(Duration.seconds(2));
      yield* Fiber.join(ensuring);

      assert.deepEqual(sandbox.ran, []);
    }),
  );
});
