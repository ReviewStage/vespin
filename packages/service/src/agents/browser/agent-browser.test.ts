import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { DatabaseServices } from "@repo/database/core/query";
import { getTestDB, openAccount } from "@repo/database/testing";
import {
  SANDBOX_STATUS,
  SandboxCredentialRefused,
  SandboxRegistry,
  SandboxUnavailable,
} from "@repo/sandbox";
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
  it.effect.each([
    {
      said: "its provider refuses for good to reopen is unreachable as refused",
      failure: new SandboxCredentialRefused({ detail: "token revoked" }),
      reason: BROWSER_UNREACHABLE.SANDBOX_REFUSED,
    },
    {
      said: "a reopen says is never worth taking again is unreachable as unavailable",
      failure: new SandboxUnavailable({ retryable: false, detail: "no base image" }),
      reason: BROWSER_UNREACHABLE.SANDBOX_UNAVAILABLE,
    },
  ])("on a stopped sandbox $said, never tried again", ({ failure, reason }) =>
    Effect.gen(function* () {
      const sandbox = fakeSandboxApi({
        status: SANDBOX_STATUS.STOPPED,
        sessionId: SESSION,
        resumeRefusal: failure,
        resumeRefusals: 1,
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
      const unreached = yield* Fiber.join(ensuring);

      assert.equal(unreached.reason, reason);
    }),
  );
});
