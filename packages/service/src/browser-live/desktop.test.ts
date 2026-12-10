import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { Effect, Option } from "effect";
import { desktopLiveDependencies } from "./desktop.js";
import type { BrowserLiveDependencies } from "./relay.js";

const AGENT = "5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d";
const PLACE = { agentId: AGENT };
const FIRST = "member-1";
const SECOND = "member-2";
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
  userId: FIRST,
  conversationId: "conversation-1",
  taskId: "0f9e8d7c-6b5a-4f3e-8d2c-1b0a9f8e7d6c",
  githubAccess: GITHUB_ACCESS.APP,
  createdAt: new Date(0),
};

it.effect(
  "one member drives an agent's desktop at a time, and the desktop reads as driven until they hand it back",
  () =>
    Effect.gen(function* () {
      const desktop = yield* desktopLiveDependencies(TAB_ROUTE, {
        readAgent: (_userId, agentId) =>
          Effect.succeed(agentId === AGENT ? Option.some(AGENT_ROW) : Option.none()),
        connect: unused,
      });

      const driverOf = Effect.map(desktop.readTab(SECOND, PLACE, "desktop"), (read) =>
        Option.map(read, ({ tab }) => tab.driverUserId),
      );

      assert.equal(yield* desktop.takeOver(AGENT, FIRST, HELD, NOW), true);
      assert.deepEqual(yield* driverOf, Option.some(FIRST));
      assert.equal(
        yield* desktop.takeOver(AGENT, SECOND, HELD, NOW),
        false,
        "a second member is refused while the first drives",
      );
      assert.equal(yield* desktop.renew(AGENT, SECOND, HELD, NOW), false);
      assert.equal(yield* desktop.handBack(AGENT, FIRST), true);
      assert.deepEqual(yield* driverOf, Option.some(null));
      assert.equal(yield* desktop.takeOver(AGENT, SECOND, HELD, NOW), true);
      assert.equal(
        yield* desktop.takeOver(AGENT, FIRST, new Date(HELD.getTime() + 1), HELD),
        true,
        "a hold that lapsed no longer keeps anyone out",
      );
      assert.deepEqual(
        yield* desktop.readTab(FIRST, { taskId: AGENT_ROW.taskId }, "desktop"),
        Option.none(),
        "a desktop is reached through its agent, never its task",
      );
    }),
);
