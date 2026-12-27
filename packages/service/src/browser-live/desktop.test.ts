import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { Effect, Option } from "effect";
import type { BrowserLiveDependencies } from "./contract.js";
import { desktopLiveDependencies } from "./desktop.js";

const AGENT = "5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d";
const PLACE = { agentId: AGENT };
const OWNER = "member-1";
const HELD = new Date(1_060_000);

const unused = () => Effect.die("not reached in this test");

const TAB_ROUTE: BrowserLiveDependencies = {
  readTab: unused,
  sessionOf: unused,
  browser: { connect: unused },
  takeOver: unused,
  renew: unused,
  handBack: unused,
  letGo: unused,
  counted: unused,
  holdSandbox: unused,
  releaseSandbox: unused,
  notePage: unused,
};

const DESKTOP = {
  agent: {
    id: AGENT,
    userId: OWNER,
    conversationId: "conversation-1",
    taskId: "0f9e8d7c-6b5a-4f3e-8d2c-1b0a9f8e7d6c",
    githubAccess: GITHUB_ACCESS.APP,
    createdAt: new Date(0),
  },
  driver: { userId: OWNER, heldUntil: HELD },
};

it.effect("an agent's desktop is reached only through its agent, driven by its member's hold", () =>
  Effect.gen(function* () {
    const desktop = desktopLiveDependencies(TAB_ROUTE, {
      readDesktop: (_userId, agentId) =>
        Effect.succeed(agentId === AGENT ? Option.some(DESKTOP) : Option.none()),
      connect: unused,
      takeOver: unused,
      renew: unused,
      handBack: unused,
    });

    assert.deepEqual(
      yield* Effect.map(desktop.readTab(OWNER, PLACE, "desktop"), (read) =>
        Option.map(read, ({ tab }) => ({
          driverUserId: tab.driverUserId,
          heldUntil: tab.heldUntil,
        })),
      ),
      Option.some({ driverUserId: OWNER, heldUntil: HELD }),
    );
    assert.deepEqual(
      yield* desktop.readTab(OWNER, { taskId: DESKTOP.agent.taskId }, "desktop"),
      Option.none(),
    );
  }),
);
