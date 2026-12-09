import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { DatabaseServices } from "@repo/database/core/query";
import { getTestDB, openAccount } from "@repo/database/testing";
import { SANDBOX_STATUS, SandboxCredentialRefused, SandboxRegistry } from "@repo/sandbox";
import { Context, Duration, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import {
  FAKE_IMAGE,
  fakeCdpDialer,
  fakeCdpPeer,
  fakeSandboxApi,
  recordedFakeSandbox,
} from "../../testing/agent-browser-fake.js";
import { agentBrowserOver, BROWSER_UNREACHABLE } from "./agent-browser.js";

const SESSION = "wrun_browser_refused_fixture";

it.layer(getTestDB())("an agent's browser", (it) => {
  it.effect(
    "on a stopped sandbox its provider refuses for good to reopen is unreachable as refused, never tried again",
    () =>
      Effect.gen(function* () {
        const sandbox = fakeSandboxApi({
          status: SANDBOX_STATUS.STOPPED,
          sessionId: SESSION,
          resumeRefusal: new SandboxCredentialRefused({ detail: "token revoked" }),
        });

        yield* recordedFakeSandbox(yield* openAccount, SESSION);

        const browser = agentBrowserOver(
          sandbox.api,
          fakeCdpDialer(yield* fakeCdpPeer()),
          FAKE_IMAGE,
          Context.add(yield* Effect.context<DatabaseServices>(), SandboxRegistry, sandbox.registry),
        );

        const ensuring = yield* Effect.forkChild(Effect.flip(browser.ensure(SESSION)));
        yield* TestClock.adjust(Duration.minutes(2));
        const failure = yield* Fiber.join(ensuring);

        assert.equal(failure.reason, BROWSER_UNREACHABLE.SANDBOX_REFUSED);
      }),
  );
});
