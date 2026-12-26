import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { memberDb } from "@repo/database/core/scoped-db";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { getTestDB, openManagerAgent } from "@repo/database/testing";
import { SandboxUnavailable } from "@repo/sandbox";
import { Clock, Effect, Exit, Layer, Redacted } from "effect";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import { PageLinks } from "../pages/page-links.js";
import { openGithubUser } from "../testing/github-app-fake.js";
import { shareAgentPort } from "./agent-ports.js";
import { SANDBOX_BROWSER } from "./browser/sandbox-browser.js";
import { runListPorts } from "./port-tools.js";
import { AgentSandbox, type AgentSandboxService } from "./terminal/agent-sandbox.js";

const unused = () => Effect.die("the share test reaches only share");

const SHARING: AgentSandboxService = {
  terminals: unused,
  listeningPorts: unused,
  share: () => Effect.succeed(true),
  unshare: unused,
  preview: unused,
  revivePreview: unused,
  shared: unused,
  start: unused,
  rename: unused,
  kill: unused,
  run: unused,
  stop: unused,
  resume: unused,
  attach: unused,
  open: unused,
  setCredential: unused,
  output: unused,
};

const SHARE_UNREADABLE: AgentSandboxService = {
  ...SHARING,
  listeningPorts: () => Effect.succeed({ running: true, ports: [3000] }),
  shared: () => Effect.fail(new SandboxUnavailable({})),
};

const openManagerSession = Effect.gen(function* () {
  const userId = yield* openGithubUser();
  const manager = yield* openManagerAgent(userId);
  const now = new Date(yield* Clock.currentTimeMillis);
  yield* claimRuntimeSession(
    { userId, conversationId: manager.conversationId },
    `wrun_${randomUUID()}`,
    now,
  );

  return { userId, manager };
});

const PREVIEWS = Layer.succeed(PageLinks, {
  sandbox: {
    origin: "https://previews.test",
    key: Redacted.make("preview-key"),
    appOrigins: [],
  },
});

it.layer(getTestDB())("agent ports", (it) => {
  it.effect("a Manager, on no task, shares a port by a preview link named after itself", () =>
    Effect.gen(function* () {
      const { userId, manager } = yield* openManagerSession;

      const shared = yield* shareAgentPort(yield* memberDb(userId), manager.id, 3000).pipe(
        Effect.provide(Layer.merge(Layer.succeed(AgentSandbox, SHARING), PREVIEWS)),
      );

      assert.equal(shared.url, `https://${manager.id.replaceAll("-", "")}.previews.test/`);
    }),
  );

  it.effect("list_ports says so when the share could not be read, and answers the ports", () =>
    Effect.gen(function* () {
      const { userId, manager } = yield* openManagerSession;

      const listed = yield* runListPorts({ db: yield* memberDb(userId), agentId: manager.id }).pipe(
        Effect.provide(Layer.merge(Layer.succeed(AgentSandbox, SHARE_UNREADABLE), PREVIEWS)),
      );

      assert.deepEqual(listed, {
        status: "accepted",
        running: true,
        ports: [3000],
        note: "Whether a port is shared could not be read just now. The call may be made again.",
      });
    }),
  );

  it.effect("refuses to share the sandbox browser's DevTools port", () =>
    Effect.gen(function* () {
      const { userId, manager } = yield* openManagerSession;

      const outcome = yield* Effect.exit(
        shareAgentPort(yield* memberDb(userId), manager.id, SANDBOX_BROWSER.DEVTOOLS_PORT).pipe(
          Effect.provide(Layer.merge(Layer.succeed(AgentSandbox, SHARING), PREVIEWS)),
        ),
      );

      expect(outcome).toEqual(Exit.fail(HOSTED_REFUSAL.INVALID_REQUEST));
    }),
  );
});
