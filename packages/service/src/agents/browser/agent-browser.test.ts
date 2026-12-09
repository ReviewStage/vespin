import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { DatabaseServices } from "@repo/database/core/query";
import { getTestDB, openAccount } from "@repo/database/testing";
import { SANDBOX_STATUS, SandboxRegistry, type SandboxService } from "@repo/sandbox";
import { Context, Duration, Effect, Fiber, Layer } from "effect";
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
import { agentBrowserOver } from "./agent-browser.js";
import { startBrowser } from "./sandbox-browser.js";

const SESSION = "wrun_browser_connect";

const RETRIED_SESSION = "wrun_browser_retried";

const PROXY_NOT_STARTED = { exitCode: 6, stdout: "", stderr: "" } as const;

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
