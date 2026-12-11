import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { Effect, Option } from "effect";
import { desktopLiveDependencies } from "./desktop.js";
import type { BrowserLiveDependencies } from "./relay.js";

const AGENT = "5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d";
const PLACE = { agentId: AGENT };
const OWNER = "member-1";
const NOW = new Date(1_000_000);
const HELD = new Date(1_060_000);

const unused = () => Effect.die("not reached in this test");

const TAB_ROUTE: BrowserLiveDependencies = {
  readTab: unused,
  sessionOf: unused,
  browser: { connect: unused },
  takeOver: unused,
  renew: unused,
  handBack: unused,
  counted: unused,
  holdSandbox: unused,
  releaseSandbox: unused,
  notePage: unused,
};

const AGENT_ROW = {
  id: AGENT,
  userId: OWNER,
  conversationId: "conversation-1",
  taskId: "0f9e8d7c-6b5a-4f3e-8d2c-1b0a9f8e7d6c",
  githubAccess: GITHUB_ACCESS.APP,
  createdAt: new Date(0),
};

it.effect(
  "no member can take over an agent's desktop, which is reached only through its agent",
  () =>
    Effect.gen(function* () {
      const desktop = desktopLiveDependencies(TAB_ROUTE, {
        readAgent: (_userId, agentId) =>
          Effect.succeed(agentId === AGENT ? Option.some(AGENT_ROW) : Option.none()),
        connect: unused,
      });

      assert.equal(yield* desktop.takeOver(AGENT, OWNER, HELD, NOW), false);
      assert.equal(yield* desktop.renew(AGENT, OWNER, HELD, NOW), false);
      assert.deepEqual(
        yield* Effect.map(desktop.readTab(OWNER, PLACE, "desktop"), (read) =>
          Option.map(read, ({ tab }) => tab.driverUserId),
        ),
        Option.some(null),
      );
      assert.deepEqual(
        yield* desktop.readTab(OWNER, { taskId: AGENT_ROW.taskId }, "desktop"),
        Option.none(),
      );
    }),
);
