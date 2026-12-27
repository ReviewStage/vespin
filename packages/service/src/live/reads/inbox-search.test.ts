import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  fakeWorkspaceSeams,
  getTestDB,
  joinWorkspace,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { CLIENT_PLATFORM, clientHeaders } from "@repo/features/client-identity";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import { INBOX_SEARCH_READ, inboxOfLiveRows } from "@repo/features/inbox-live";
import { INBOX_ASK } from "@repo/features/inbox-wire";
import { LIVE_USER_QUERY } from "@repo/features/live-wire";
import { Effect, Layer, Option, Result, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import { type InboxAgent, postInboxThread } from "../../inbox/inbox-store.js";
import { hostedAnswer } from "../../testing/hosted-route.js";
import { liveProcedures } from "../live-procedures.js";

const openUser = Effect.gen(function* () {
  const userId = `user-${randomUUID()}`;
  yield* Database.use((db) =>
    db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
  );

  return userId;
});

const openAgent = (
  userId: string,
  on: { readonly taskId: string } | { readonly taskId: null; readonly workspaceId: string },
  githubAccess: GitHubAccess = GITHUB_ACCESS.APP,
) =>
  Effect.gen(function* () {
    const started = yield* createAgent(userId, {
      ...on,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: on.taskId === null ? null : "acme/relay",
      githubAccess,
      descriptionSnapshot: null,
      prompt: "Keep an eye on the release.",
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    });

    const agent: InboxAgent = {
      userId,
      taskId: on.taskId,
      agentId: Option.getOrThrow(started).agent.id,
    };

    return agent;
  });

const post = (agent: InboxAgent, key: string, title: string, body: string) =>
  Effect.map(
    postInboxThread(agent, {
      key,
      title,
      body,
      ask: { type: INBOX_ASK.DO, steps: [] },
      needsReply: false,
    }),
    (posted) => Result.getOrThrow(posted).id,
  );

const ask = (userId: string, query: string) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
    );

    const procedures = liveProcedures({
      resolveUserId: (incoming) =>
        Effect.succeed(
          Option.fromNullishOr(incoming.headers.get("authorization")?.slice("Bearer ".length)),
        ),
      workspaces: yield* fakeWorkspaceSeams,
    });

    const url = new URL(INBOX_SEARCH_READ.path, "https://app.test");
    url.searchParams.set("query", query);
    url.searchParams.set(LIVE_USER_QUERY, userId);

    const built = clientHeaders({ platform: CLIENT_PLATFORM.DESKTOP, version: "1.0.0" });

    const response = yield* hostedAnswer(
      { live: procedures },
      services,
      new Request(url, { headers: { ...built, authorization: `Bearer ${userId}` } }),
    );

    return { status: response.status, text: yield* Effect.promise(() => response.text()) };
  });

const searchedBy = (...asked: Parameters<typeof ask>) =>
  Effect.gen(function* () {
    const answered = yield* ask(...asked);
    assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);

    const { queries } = Schema.decodeUnknownSync(INBOX_SEARCH_READ.answer)(
      JSON.parse(answered.text),
    );

    const rows = Schema.decodeUnknownSync(INBOX_SEARCH_READ.rows)({
      stamps: queries.stamps.rows,
      items: queries.items.rows,
      messages: queries.messages.rows,
      files: queries.files.rows,
      tasks: queries.tasks.rows,
      agents: queries.agents.rows,
    });

    const items = inboxOfLiveRows(rows);
    assert.deepEqual(
      rows.stamps.map((stamp) => stamp.id).toSorted(),
      items.map((item) => item.id).toSorted(),
      "every hit comes stamped and whole",
    );

    return {
      items: items.map((item) => item.id).toSorted(),
      tasks: rows.tasks.map((row) => row.id).toSorted(),
      agents: rows.agents.map((row) => row.id).toSorted(),
    };
  });

const foundBy = (...asked: Parameters<typeof ask>) =>
  Effect.map(searchedBy(...asked), ({ items }) => items);

it.layer(getTestDB())("the Inbox search read", (it) => {
  it.effect(
    "finds no item a teammate cannot see, nor one of a workspace the account is not in, and answers no holder the account cannot see",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const teammate = yield* openUser;
        const outsider = yield* openUser;
        yield* openWorkspace(outsider);

        const shared = yield* startTask(owner, {
          name: "Teammate invitations",
          repository: "acme/relay",
          githubAccess: GITHUB_ACCESS.APP,
        });

        yield* joinWorkspace(shared.workspaceId, teammate);

        const poster = yield* openAgent(owner, { taskId: shared.id });
        const seen = yield* post(poster, "seen", "Cut the release?", "The branch is green.");
        const tokened = yield* openAgent(owner, { taskId: shared.id }, GITHUB_ACCESS.TOKEN);

        const hidden = yield* startTask(owner, {
          name: "Billing",
          repository: "acme/relay",
          githubAccess: GITHUB_ACCESS.TOKEN,
        });

        const hiddenAgent = yield* openAgent(owner, { taskId: hidden.id }, GITHUB_ACCESS.TOKEN);

        const unseen = yield* post(
          hiddenAgent,
          "unseen",
          "Release the invoices",
          "They wait on a review.",
        );

        assert.deepEqual(yield* searchedBy(owner, "release"), {
          items: [seen, unseen].toSorted(),
          tasks: [shared.id, hidden.id].toSorted(),
          agents: [poster.agentId, tokened.agentId, hiddenAgent.agentId].toSorted(),
        });
        assert.deepEqual(yield* searchedBy(teammate, "release"), {
          items: [seen],
          tasks: [shared.id],
          agents: [poster.agentId],
        });
        assert.deepEqual(yield* foundBy(owner, "release green"), [seen], "every word is held");
        assert.deepEqual(yield* foundBy(outsider, "release"), []);
      }),
  );
});
