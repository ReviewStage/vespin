import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAgent, pinAgentCommitted } from "@repo/database/models/agent-store";
import { user } from "@repo/database/schemas/auth";
import { task as taskTable } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { fakeWorkspaceSeams, getTestDB, startTask } from "@repo/database/testing";
import { ACCOUNT_INBOX_OUTSIDE } from "@repo/features/account-inbox-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { ACCOUNT_INBOX_READ } from "@repo/features/inbox-live";
import { LIVE_POLL, LIVE_USER_QUERY } from "@repo/features/live-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { inArray } from "drizzle-orm";
import { Clock, Effect, Layer, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { postInboxThread } from "../../inbox/inbox-store.js";
import { hostedAnswer } from "../../testing/hosted-route.js";
import { liveProcedures } from "../live-procedures.js";

const NOW = Date.parse("2026-10-15T09:00:00Z");

const YEAR = 365 * 24 * 60 * 60 * 1000;

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

const startAgentOn = (
  userId: string,
  place: { readonly taskId: string } | { readonly taskId: null; readonly workspaceId: string },
) =>
  Effect.map(
    createAgent(userId, {
      ...place,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: "acme/relay",
      githubAccess: GITHUB_ACCESS.APP,
      descriptionSnapshot: null,
      prompt: "Watch the release.",
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    }),
    (started) => Option.getOrThrow(started).agent.id,
  );

const openTask = (userId: string, name: string, posts: boolean) =>
  Effect.gen(function* () {
    const task = yield* startTask(userId, {
      name,
      repository: "acme/relay",
      githubAccess: GITHUB_ACCESS.APP,
    });

    const agentId = yield* startAgentOn(userId, { taskId: task.id });

    if (posts) {
      const agent = { userId, taskId: task.id, agentId };
      yield* postInboxThread(agent, { key: name, title: `Merged ${name}`, body: "It is on main." });
    }

    return { task, agentId };
  });

const doneLongAgo = (taskIds: readonly string[]) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const at = new Date(NOW - YEAR);

    yield* db
      .update(taskTable)
      .set({ status: TASK_STATUS.DONE, completedAt: at, updatedAt: at })
      .where(inArray(taskTable.id, [...taskIds]));
  });

const askOutside = (bearer: string, asked: Readonly<Record<string, string>>) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
    );

    const procedures = liveProcedures({
      resolveUserId: () => Effect.succeed(Option.some(bearer)),
      workspaces: yield* fakeWorkspaceSeams,
    });

    const url = new URL(ACCOUNT_INBOX_READ.path, "https://app.test");
    url.searchParams.set(LIVE_USER_QUERY, bearer);
    url.searchParams.set(LIVE_POLL.QUERY, LIVE_POLL.ON);

    for (const [key, value] of Object.entries(asked)) url.searchParams.set(key, value);

    const response = yield* hostedAnswer(
      { live: procedures },
      services,
      new Request(url, { headers: { authorization: `Bearer ${bearer}` } }),
    );

    const body: unknown = JSON.parse(yield* Effect.promise(() => response.text()));
    const { queries } = Schema.decodeUnknownSync(ACCOUNT_INBOX_READ.answer)(body);
    const { outsideTasks, outsideAgents } = ACCOUNT_INBOX_READ.parts;

    return {
      tasks: Schema.decodeUnknownSync(Schema.Array(outsideTasks.row))(
        queries.outsideTasks?.rows ?? [],
      )
        .map((row) => row.id)
        .toSorted(),
      agents: Schema.decodeUnknownSync(Schema.Array(outsideAgents.row))(
        queries.outsideAgents?.rows ?? [],
      )
        .map((row) => row.id)
        .toSorted(),
    };
  });

const CARRY = { [ACCOUNT_INBOX_OUTSIDE.QUERY]: ACCOUNT_INBOX_OUTSIDE.CARRY };

it.layer(getTestDB())(
  "what waits on the account, beside the tasks it names outside the list",
  (it) => {
    it.effect(
      "carries each task it names that the live list holds not, with every agent of it, to an ask for them past no digest alone, and none of another account's",
      () =>
        Effect.gen(function* () {
          yield* TestClock.setTime(NOW);
          const reader = yield* openUser;
          const outsider = yield* openUser;
          const old = yield* openTask(reader, "Payroll", true);
          const idle = yield* startAgentOn(reader, { taskId: old.task.id });
          yield* openTask(reader, "Audit log", true);
          const unnamed = yield* openTask(reader, "Onboarding", false);
          const theirs = yield* openTask(outsider, "Billing export", true);
          yield* doneLongAgo([old.task.id, unnamed.task.id, theirs.task.id]);

          const manager = yield* startAgentOn(reader, {
            taskId: null,
            workspaceId: old.task.workspaceId,
          });

          yield* pinAgentCommitted(yield* memberDb(reader), manager, true);

          assert.deepEqual(
            yield* askOutside(reader, CARRY),
            { tasks: [old.task.id], agents: [old.agentId, idle].toSorted() },
            "the old task it names, with every agent of it, and neither the open one nor the one it names not",
          );
          assert.deepEqual(
            yield* askOutside(reader, {}),
            { tasks: [], agents: [] },
            "an ask that names none is carried none",
          );
          assert.deepEqual(
            yield* askOutside(reader, { ...CARRY, [LIVE_POLL.AFTER]: "behind" }),
            { tasks: [], agents: [] },
            "nor is a poll past a digest",
          );
          assert.deepEqual(
            yield* askOutside(outsider, CARRY),
            { tasks: [theirs.task.id], agents: [theirs.agentId] },
            "another account is carried its own alone",
          );
        }),
    );
  },
);
