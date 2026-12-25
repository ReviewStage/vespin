import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { conversations, messages } from "@repo/database/schemas/storage";
import { CONVERSATION_KIND } from "@repo/database/storage-vocabulary";
import { getTestDB, openAgentConversation, openWorkspace } from "@repo/database/testing";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { type StoredToolPart, TOOL_PART_STATE, toolPartType } from "@repo/wire/ui-messages";
import { eq, sql } from "drizzle-orm";
import { Effect, Layer, Result } from "effect";
import { fixtureGitHubApp, openGithubUser } from "../testing/github-app-fake.js";
import {
  CONNECTOR_ASKED_NOTHING,
  firstIntegrationAccount,
  integrationConnectOf,
  openIntegrationOwner,
} from "../testing/integration-connect.js";
import { integrationAccountSeams } from "./integration-account-seams.js";
import { INTEGRATION_CONNECT_FAILURE, IntegrationConnectFailure } from "./integration-connect.js";
import { backfillLapsedResults, LAPSED_RESULTS_BACKFILL } from "./integration-result-purge.js";
import { beginIntegrationSignIn, completeIntegrationSignIn } from "./integration-store.js";
import { grantAccessToken, INTEGRATION_GRANT_HOLDER } from "./integration-token.js";
import { disconnectAccount, toolsAnswer } from "./integrations-procedures.js";

const GMAIL = INTEGRATION_PROVIDER.GMAIL;

const REFUSING_GRANTS = integrationConnectOf(() => ({
  ...CONNECTOR_ASKED_NOTHING,
  token: () =>
    Effect.fail(
      new IntegrationConnectFailure({ reason: INTEGRATION_CONNECT_FAILURE.NOT_AUTHORIZED }),
    ),
  revoke: () => Effect.void,
}));

function remoteInput(connection: string | undefined) {
  return {
    remoteTool: "get_thread",
    parentCallId: randomUUID(),
    input: {},
    ...(connection === undefined ? undefined : { connection }),
  };
}

function remotePart(tool: string, output: string, connection?: string): StoredToolPart {
  return {
    type: toolPartType(tool),
    toolCallId: randomUUID(),
    state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
    input: remoteInput(connection),
    output,
  };
}

function failedPart(tool: string, errorText: string): StoredToolPart {
  return {
    type: toolPartType(tool),
    toolCallId: randomUUID(),
    state: TOOL_PART_STATE.OUTPUT_ERROR,
    input: remoteInput(undefined),
    errorText,
  };
}

const PARTS = [
  remotePart("gmail_remote", "Subject: offer letter"),
  failedPart("gmail_remote", "No thread matches from:alice@example.com"),
  remotePart("gmail_remote", "Subject: second inbox", "gmail-2"),
  remotePart("linear_remote", "STAG-1: fix the build"),
];

const resultsIn = (userId: string, conversationId: string) =>
  Effect.flatMap(Database, (db) =>
    db.insert(messages).values({
      userId,
      conversationId,
      seq: 1,
      clientId: randomUUID(),
      role: MESSAGE_ROLE.ASSISTANT,
      parts: PARTS,
      placedAt: new Date(),
    }),
  );

const connectedGmailWithResults = Effect.gen(function* () {
  const db = yield* Database;
  const owner = yield* openIntegrationOwner(yield* openGithubUser());
  const { userId } = owner;
  yield* beginIntegrationSignIn(owner, firstIntegrationAccount(userId, GMAIL), "state");
  yield* completeIntegrationSignIn(owner, GMAIL, "state");

  const [conversation] = yield* db
    .insert(conversations)
    .values({ userId, kind: CONVERSATION_KIND.AGENT })
    .returning({ id: conversations.id });

  const conversationId = conversation?.id ?? assert.fail("no conversation");
  yield* db.insert(messages).values({
    userId,
    conversationId,
    seq: 1,
    clientId: randomUUID(),
    role: MESSAGE_ROLE.ASSISTANT,
    parts: PARTS,
    placedAt: new Date(),
  });

  return { owner, userId, conversationId };
});

const outputsOf = (conversationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [line] = yield* db
      .select({
        outputs: sql<
          readonly string[]
        >`(select jsonb_agg(coalesce(part -> 'output', part -> 'errorText')) from jsonb_array_elements(${messages.parts}) part)`,
      })
      .from(messages)
      .where(eq(messages.conversationId, conversationId));

    return line?.outputs;
  });

const UNTOUCHED_OUTPUTS = ["Subject: second inbox", "STAG-1: fix the build"];

it.layer(
  Layer.mergeAll(
    getTestDB(),
    REFUSING_GRANTS,
    Layer.provideMerge(fixtureGitHubApp(undefined), noNetwork),
  ),
)("a Google integration whose access ends", (it) => {
  it.effect(
    "a disconnect deletes what that Gmail account answered and leaves another account's and another integration's",
    () =>
      Effect.gen(function* () {
        const { owner, conversationId } = yield* connectedGmailWithResults;

        yield* disconnectAccount(integrationAccountSeams(), owner, {
          provider: GMAIL,
          connectionName: GMAIL,
        });

        assert.deepEqual(yield* outputsOf(conversationId), [
          "Deleted when this Gmail account was disconnected.",
          "Deleted when this Gmail account was disconnected.",
          ...UNTOUCHED_OUTPUTS,
        ]);
      }),
  );

  it.effect(
    "a disconnect deletes what its workspace's agents read and leaves another workspace's agents' results",
    () =>
      Effect.gen(function* () {
        const { owner } = yield* connectedGmailWithResults;
        const elsewhere = yield* openWorkspace(owner.userId);
        const here = yield* openAgentConversation(owner.userId, owner.organizationId);
        const there = yield* openAgentConversation(owner.userId, elsewhere);
        yield* resultsIn(owner.userId, here);
        yield* resultsIn(owner.userId, there);

        yield* disconnectAccount(integrationAccountSeams(), owner, {
          provider: GMAIL,
          connectionName: GMAIL,
        });

        assert.deepEqual(yield* outputsOf(here), [
          "Deleted when this Gmail account was disconnected.",
          "Deleted when this Gmail account was disconnected.",
          ...UNTOUCHED_OUTPUTS,
        ]);
        assert.deepEqual(yield* outputsOf(there), [
          "Subject: offer letter",
          "No thread matches from:alice@example.com",
          ...UNTOUCHED_OUTPUTS,
        ]);
      }),
  );

  it.effect("a grant Google refuses deletes what that Gmail account answered", () =>
    Effect.gen(function* () {
      const { owner, userId, conversationId } = yield* connectedGmailWithResults;

      const answer = yield* grantAccessToken(
        {
          holder: INTEGRATION_GRANT_HOLDER.ACCOUNT,
          provider: GMAIL,
          organizationId: owner.organizationId,
          userId,
          connectionName: GMAIL,
          connectSubject: userId,
        },
        { fresh: false },
      );

      assert.ok(Result.isFailure(answer));
      assert.deepEqual(yield* outputsOf(conversationId), [
        "Deleted when access to this Gmail account ended.",
        "Deleted when access to this Gmail account ended.",
        ...UNTOUCHED_OUTPUTS,
      ]);
    }),
  );

  it.effect(
    "a grant Google refuses while listing its tools deletes what that Gmail account answered",
    () =>
      Effect.gen(function* () {
        const { owner, conversationId } = yield* connectedGmailWithResults;

        yield* toolsAnswer(integrationAccountSeams(), new Map(), owner, {
          provider: GMAIL,
          connectionName: GMAIL,
        });

        assert.deepEqual(yield* outputsOf(conversationId), [
          "Deleted when access to this Gmail account ended.",
          "Deleted when access to this Gmail account ended.",
          ...UNTOUCHED_OUTPUTS,
        ]);
      }),
  );
});

const mailIn = (userId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [conversation] = yield* db
      .insert(conversations)
      .values({ userId, kind: CONVERSATION_KIND.AGENT })
      .returning({ id: conversations.id });

    const conversationId = conversation?.id ?? assert.fail("no conversation");
    yield* db.insert(messages).values({
      userId,
      conversationId,
      seq: 1,
      clientId: randomUUID(),
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [remotePart("gmail_remote", "Subject: offer letter")],
      placedAt: new Date(),
    });

    return conversationId;
  });

const mailOutput = (conversationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [line] = yield* db
      .select({ output: sql<string>`${messages.parts} -> 0 ->> 'output'` })
      .from(messages)
      .where(eq(messages.conversationId, conversationId));

    return line?.output;
  });

it.layer(Layer.mergeAll(getTestDB(), noNetwork))("the backfill of lapsed Google results", (it) => {
  it.effect(
    "counts without deleting, then deletes only what a connection no longer standing answered",
    () =>
      Effect.gen(function* () {
        const lapsed = yield* openGithubUser();
        const connected = yield* openGithubUser();
        const owner = yield* openIntegrationOwner(connected);
        yield* beginIntegrationSignIn(
          owner,
          firstIntegrationAccount(connected, GMAIL),
          `state-${connected}`,
        );
        yield* completeIntegrationSignIn(owner, GMAIL, `state-${connected}`);
        const lapsedMail = yield* mailIn(lapsed);
        const connectedMail = yield* mailIn(connected);

        const counted = yield* backfillLapsedResults(LAPSED_RESULTS_BACKFILL.COUNT);

        assert.deepEqual(counted, {
          accounts: 1,
          connections: 1,
          parts: 1,
          pictures: 0,
          sessions: 0,
        });
        assert.equal(yield* mailOutput(lapsedMail), "Subject: offer letter");

        const deleted = yield* backfillLapsedResults(LAPSED_RESULTS_BACKFILL.DELETE);

        assert.deepEqual(deleted, counted);
        assert.equal(
          yield* mailOutput(lapsedMail),
          "Deleted when access to this Gmail account ended.",
        );
        assert.equal(yield* mailOutput(connectedMail), "Subject: offer letter");
        assert.deepEqual(yield* backfillLapsedResults(LAPSED_RESULTS_BACKFILL.DELETE), {
          accounts: 0,
          connections: 0,
          parts: 0,
          pictures: 0,
          sessions: 0,
        });
      }),
  );
});
