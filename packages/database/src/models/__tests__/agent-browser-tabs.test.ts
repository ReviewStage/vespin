import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_BROWSER_TAB_OPENER } from "@repo/features/agent-browser-tab-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { task } from "../../schemas/task.js";
import { CONVERSATION_RUNTIME } from "../../storage-vocabulary.js";
import { getTestDB, joinWorkspace, openWorkspace } from "../../testing/index.js";
import {
  type BrowserTabAction,
  listAgentBrowserTabs,
  listBrowserTabs,
  readBrowserTab,
  upsertBrowserTab,
} from "../agent-browser-tabs.js";
import { createAgent } from "../agent-store.js";
import { deleteConversations } from "../conversation-delete.js";
import { createTask } from "../task-store.js";

/**
 * The Browser tabs open in agents' browsers, over a real dialect: an
 * agent's action writes its tab once and moves its page on; a task's tabs
 * are listed only to a member who reaches the task and sees the agent, each
 * with the coding agent whose browser holds it; a takeover is a
 * check-and-set two members never both win, which lapses on its own; and a
 * tab goes with its agent's conversation, the purge's delete among them.
 *
 * Synthetic accounts, workspaces, tasks, agents, and pages throughout.
 */

/** A new account, answering its id. */
const openAccount = Effect.gen(function* () {
  const id = `user-${randomUUID()}`;
  yield* Database.use((db) =>
    db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` }),
  );

  return id;
});

/** A starter's coding agent on the task named, its browser named by its own conversation. */
const startAgent = (starter: string, taskId: string) =>
  Effect.map(
    createAgent(starter, {
      taskId,
      descriptionSnapshot: "# Checkout",
      prompt: null,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: "acme/shop",
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    }),
    (started) => Option.getOrThrow(started).agent,
  );

/** A starter's task in a workspace a teammate shares, and two coding agents on it. */
const openTask = Effect.gen(function* () {
  const [starter, teammate, outsider] = [
    yield* openAccount,
    yield* openAccount,
    yield* openAccount,
  ];

  const workspace = yield* openWorkspace(starter);
  yield* joinWorkspace(workspace, teammate);
  yield* openWorkspace(outsider);
  const started = yield* createTask(starter, { organizationId: workspace, name: "Checkout" });
  const agent = yield* startAgent(starter, started.id);
  const other = yield* startAgent(starter, started.id);

  return { starter, teammate, outsider, taskId: started.id, agent, other };
});

/** An agent's report of a page in a tab its browser names. */
const action = (conversationId: string, targetId: string, address: string): BrowserTabAction => ({
  conversationId,
  targetId,
  address,
  title: `Title of ${address}`,
  openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
});

it.layer(getTestDB())("an agent's Browser tabs", (it) => {
  it.effect(
    "a task's tabs are listed to the members who reach it, each with the agent whose browser holds it, and to no one else",
    () =>
      Effect.gen(function* () {
        const { starter, teammate, outsider, taskId, agent, other } = yield* openTask;

        const coders = yield* upsertBrowserTab(
          action(agent.conversationId, "target-1", "http://localhost:3000/"),
        );

        yield* TestClock.adjust("1 second");

        const others = yield* upsertBrowserTab(
          action(other.conversationId, "target-1", "https://docs.test/"),
        );

        for (const member of [starter, teammate]) {
          const listed = Option.getOrThrow(yield* listBrowserTabs(member, { taskId }));
          assert.deepEqual(
            listed.map(({ tab, agent: holder }) => [tab.id, holder.id]),
            [
              [coders.id, agent.id],
              [others.id, other.id],
            ],
          );
        }

        assert.ok(Option.isNone(yield* listBrowserTabs(outsider, { taskId })));
        assert.ok(Option.isNone(yield* readBrowserTab(outsider, { taskId }, coders.id)));
        assert.ok(Option.isNone(yield* listBrowserTabs(starter, { taskId: randomUUID() })));
        const read = Option.getOrThrow(yield* readBrowserTab(teammate, { taskId }, coders.id));
        assert.deepEqual(read.agent, {
          id: agent.id,
          userId: starter,
          githubAccess: GITHUB_ACCESS.APP,
        });
      }),
  );

  it.effect(
    "an agent's tabs are kept from a teammate who reaches the agent but not its task on its starter's own token",
    () =>
      Effect.gen(function* () {
        const { starter, teammate, taskId, agent } = yield* openTask;
        yield* Database.use((db) =>
          db.update(task).set({ githubAccess: GITHUB_ACCESS.TOKEN }).where(eq(task.id, taskId)),
        );

        const tab = yield* upsertBrowserTab(
          action(agent.conversationId, "target-1", "https://shop.test/"),
        );

        const place = { agentId: agent.id };

        assert.deepEqual(
          Option.getOrThrow(yield* listBrowserTabs(starter, place)).map(({ tab }) => tab.id),
          [tab.id],
        );
        assert.ok(Option.isNone(yield* listBrowserTabs(teammate, place)));
        assert.ok(Option.isNone(yield* readBrowserTab(teammate, place, tab.id)));
      }),
  );

  it.effect(
    "a tab goes with its agent's conversation when a delete removes it, and with its task",
    () =>
      Effect.gen(function* () {
        const { starter, taskId, agent, other } = yield* openTask;
        yield* upsertBrowserTab(action(agent.conversationId, "target-1", "https://shop.test/"));
        yield* upsertBrowserTab(action(other.conversationId, "target-1", "https://docs.test/"));

        yield* deleteConversations([agent.conversationId]);

        assert.deepEqual(yield* listAgentBrowserTabs(agent.conversationId), []);
        assert.deepEqual(
          Option.getOrThrow(yield* listBrowserTabs(starter, { taskId })).map(
            ({ tab }) => tab.address,
          ),
          ["https://docs.test/"],
        );
        yield* Database.use((db) => db.delete(task).where(eq(task.id, taskId)));
        assert.deepEqual(yield* listAgentBrowserTabs(other.conversationId), []);
      }),
  );
});
