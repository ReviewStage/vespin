import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { DatabaseServices } from "@repo/database/core/query";
import { getTestDB, openAccount } from "@repo/database/testing";
import { SandboxRegistry } from "@repo/sandbox";
import { Context, Effect, Layer } from "effect";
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
});
