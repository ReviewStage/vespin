import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { getTestDB, openManagerAgent } from "@repo/database/testing";
import { Clock, Effect, Layer, Redacted } from "effect";
import { PageLinks } from "../pages/page-links.js";
import { openGithubUser } from "../testing/github-app-fake.js";
import { shareAgentPort } from "./agent-ports.js";
import { AgentSandbox, type AgentSandboxService } from "./terminal/agent-sandbox.js";

const unused = () => Effect.die("the share test reaches only share");

const SHARING: AgentSandboxService = {
  terminals: unused,
  listeningPorts: unused,
  share: () => Effect.succeed("https://sb-3000.sandbox.test"),
  unshare: unused,
  preview: unused,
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
};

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
      const userId = yield* openGithubUser();
      const manager = yield* openManagerAgent(userId);
      const now = new Date(yield* Clock.currentTimeMillis);
      yield* claimRuntimeSession(
        { userId, conversationId: manager.conversationId },
        `wrun_${randomUUID()}`,
        now,
      );

      const shared = yield* shareAgentPort(userId, manager.id, 3000).pipe(
        Effect.provide(Layer.merge(Layer.succeed(AgentSandbox, SHARING), PREVIEWS)),
      );

      assert.equal(shared.url, `https://${manager.id.replaceAll("-", "")}.previews.test/`);
    }),
  );
});
