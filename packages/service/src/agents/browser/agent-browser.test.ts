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
  fakeSandboxApi,
  recordedFakeSandbox,
} from "../../testing/agent-browser-fake.js";
import { PORT_PROXY_SOURCE } from "../sandbox-port-proxy.js";
import { AgentBrowser, agentBrowserOver } from "./agent-browser.js";
import { runBrowserTool } from "./browser-tool.js";

const SESSION = "wrun_agent_browser_fixture";

const LIST = { actions: [{ action: "list" }] };

const browsing = (routed: boolean) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    yield* recordedFakeSandbox(userId, SESSION);
    const peer = yield* fakeCdpPeer();

    const sandbox = fakeSandboxApi({
      status: "running",
      sessionId: SESSION,
      ...(routed ? undefined : { unrouted: true }),
    });

    const browser = agentBrowserOver(
      sandbox.api,
      fakeCdpDialer(peer),
      FAKE_IMAGE,
      Context.add(yield* Effect.context<DatabaseServices>(), SandboxRegistry, sandbox.registry),
    );

    const call = {
      browserSession: SESSION,
      conversationId: crypto.randomUUID(),
      transcript: { userId, conversationId: crypto.randomUUID() },
      openSandbox: async () => undefined,
    };

    const answer = yield* runBrowserTool(call, LIST).pipe(
      Effect.provide(Layer.succeed(AgentBrowser, browser)),
    );

    const proxyStarted = sandbox.ran.some(({ ask }) => ask.args.includes(PORT_PROXY_SOURCE));

    return { answer, proxyStarted, commands: sandbox.ran.length };
  });

it.layer(getTestDB())("the agent's browser", (it) => {
  it.effect(
    "on a machine that routes no ports, the browser answers that it isn't available there yet, without starting Chromium or the proxy",
    () =>
      Effect.gen(function* () {
        const host = yield* browsing(false);
        assert.deepEqual(host.answer, {
          status: "not-run",
          reason: "Not run: the browser isn't available yet on the Mac you run on.",
        });
        assert.equal(host.commands, 0);

        const cloud = yield* browsing(true);
        assert.equal(cloud.answer.status, "ran");
        assert.equal(cloud.proxyStarted, true);
      }),
  );
});
