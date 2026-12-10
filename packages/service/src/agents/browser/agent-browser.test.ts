import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { DatabaseServices } from "@repo/database/core/query";
import { markSessionSnapshotTaking } from "@repo/database/models/agent-session-sandboxes";
import { getTestDB, openAccount } from "@repo/database/testing";
import {
  SANDBOX_STATUS,
  SandboxCredentialRefused,
  SandboxRegistry,
  type SandboxService,
  SandboxUnavailable,
} from "@repo/sandbox";
import { Clock, Context, Duration, Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import {
  FAKE_IMAGE,
  fakeCdpDialer,
  fakeCdpPeer,
  fakePortProxyKey,
  fakeSandboxApi,
  recordedFakeSandbox,
} from "../../testing/agent-browser-fake.js";
import { PORT_PROXY_SOURCE } from "../sandbox-port-proxy.js";
import { agentBrowserOver, BROWSER_UNREACHABLE } from "./agent-browser.js";
import { startBrowser } from "./sandbox-browser.js";

const SESSION = "wrun_browser_connect";

const RETRIED_SESSION = "wrun_browser_retried";

const TAKING_SESSION = "wrun_browser_taking";

const RECORDED_NAME = "agent-sandbox-browser-fixture";

const REFUSED_SESSION = "wrun_browser_refused_fixture";

const PROXY_NOT_STARTED = { exitCode: 6, stdout: "", stderr: "" } as const;

it.layer(Layer.mergeAll(getTestDB(), fakePortProxyKey))("an agent's browser", (it) => {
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
        sessionId: REFUSED_SESSION,
        resumeRefusal: failure,
        resumeRefusals: 1,
      });

      yield* recordedFakeSandbox(yield* openAccount, REFUSED_SESSION);

      const browser = agentBrowserOver(
        sandbox.api,
        fakeCdpDialer(yield* fakeCdpPeer()),
        FAKE_IMAGE,
        Context.add(yield* Effect.context<DatabaseServices>(), SandboxRegistry, sandbox.registry),
      );

      const ensuring = yield* Effect.forkChild(Effect.flip(browser.ensure(REFUSED_SESSION)));
      yield* TestClock.adjust(Duration.minutes(2));
      const unreached = yield* Fiber.join(ensuring);

      assert.equal(unreached.reason, reason);
    }),
  );
});

it.layer(Layer.mergeAll(getTestDB(), fakePortProxyKey))("a browser connect", (it) => {
  it.effect("starts the browser and the port proxy once each", () =>
    Effect.gen(function* () {
      const sandbox = fakeSandboxApi({ status: "running", sessionId: SESSION });
      yield* recordedFakeSandbox(yield* openAccount, SESSION);

      const browser = agentBrowserOver(
        sandbox.api,
        fakeCdpDialer(yield* fakeCdpPeer()),
        FAKE_IMAGE,
        Context.add(yield* Effect.context<DatabaseServices>(), SandboxRegistry, sandbox.registry),
      );

      yield* Effect.scoped(browser.connect(SESSION));

      const browserStart = startBrowser().args.join(" ");

      assert.deepEqual(
        {
          browser: sandbox.ran.filter(({ ask }) => ask.args.join(" ") === browserStart).length,
          proxy: sandbox.ran.filter(({ ask }) => ask.args.includes(PORT_PROXY_SOURCE)).length,
        },
        { browser: 1, proxy: 1 },
      );
    }),
  );

  it.effect(
    "ensures the browser again on a bridge retry, so a sandbox that restarted is reached",
    () =>
      Effect.gen(function* () {
        const sandbox = fakeSandboxApi({
          status: SANDBOX_STATUS.STOPPED,
          sessionId: RETRIED_SESSION,
        });

        yield* recordedFakeSandbox(yield* openAccount, RETRIED_SESSION);
        let proxyRefusals = 1;

        const api: SandboxService = {
          ...sandbox.api,
          run: (target, ask) =>
            ask.args.includes(PORT_PROXY_SOURCE) && proxyRefusals-- > 0
              ? Effect.succeed(PROXY_NOT_STARTED)
              : sandbox.api.run(target, ask),
        };

        const browser = agentBrowserOver(
          api,
          fakeCdpDialer(yield* fakeCdpPeer()),
          FAKE_IMAGE,
          Context.add(yield* Effect.context<DatabaseServices>(), SandboxRegistry, sandbox.registry),
        );

        const connecting = yield* Effect.forkChild(Effect.scoped(browser.connect(RETRIED_SESSION)));
        yield* TestClock.adjust(Duration.seconds(5));
        yield* Fiber.join(connecting);

        const browserStart = startBrowser().args.join(" ");

        assert.equal(
          sandbox.ran.filter(({ ask }) => ask.args.join(" ") === browserStart).length,
          2,
        );
      }),
  );
});

it.layer(Layer.mergeAll(getTestDB(), fakePortProxyKey))("a put-away's browser", (it) => {
  it.effect("never starts in a running sandbox whose put-away's snapshot is marked", () =>
    Effect.gen(function* () {
      const sandbox = fakeSandboxApi({ status: SANDBOX_STATUS.RUNNING, sessionId: TAKING_SESSION });
      yield* recordedFakeSandbox(yield* openAccount, TAKING_SESSION);

      yield* markSessionSnapshotTaking(
        { sessionId: TAKING_SESSION, source: "put-away-fixture" },
        RECORDED_NAME,
        new Date(yield* Clock.currentTimeMillis),
      );

      const browser = agentBrowserOver(
        sandbox.api,
        fakeCdpDialer(yield* fakeCdpPeer()),
        FAKE_IMAGE,
        Context.add(yield* Effect.context<DatabaseServices>(), SandboxRegistry, sandbox.registry),
      );

      const ensuring = yield* Effect.forkChild(Effect.flip(browser.ensure(TAKING_SESSION)));

      while (ensuring.pollUnsafe() === undefined) yield* TestClock.adjust(Duration.seconds(2));
      yield* Fiber.join(ensuring);

      assert.deepEqual(sandbox.ran, []);
    }),
  );
});
