import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { conversations, messages } from "@repo/database/schemas/storage";
import { CONVERSATION_KIND } from "@repo/database/storage-vocabulary";
import { getTestDB, openAgentConversation, openWorkspace } from "@repo/database/testing";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import {
  CANONICAL_TOOL,
  type CanonicalPartField,
  type StoredToolPart,
  TOOL_PART_STATE,
  toolPartType,
} from "@repo/wire/ui-messages";
import { eq, sql } from "drizzle-orm";
import { Effect, Layer, Result } from "effect";
import { SqlClient } from "effect/sql";
import { workspaceDelete } from "../accounts/workspace-delete.js";
import { AutomationCadence } from "../automations/automation-cadence.js";
import { accountDeletionTestServices } from "../testing/account-deletion-services.js";
import { fixtureGitHubApp, openGithubUser } from "../testing/github-app-fake.js";
import {
  CONNECTOR_ASKED_NOTHING,
  firstIntegrationAccount,
  integrationConnectOf,
  openIntegrationOwner,
} from "../testing/integration-connect.js";
import { integrationAccountSeams } from "./integration-account-seams.js";
import { INTEGRATION_CONNECT_FAILURE, IntegrationConnectFailure } from "./integration-connect.js";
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

const DELETION_SERVICES = Layer.mergeAll(
  accountDeletionTestServices,
  Layer.succeed(AutomationCadence, {
    keep: () => Effect.void,
    forget: () => Effect.void,
    publish: () => Effect.void,
    fireDue: Effect.succeed(0),
  }),
);

function remoteInput(connection: string | undefined) {
  return {
    remoteTool: "get_thread",
    parentCallId: randomUUID(),
    input: {},
    ...(connection === undefined ? undefined : { connection }),
  };
}

function remotePart(
  tool: string,
  output: string,
  connection?: string,
): StoredToolPart & CanonicalPartField {
  return {
    type: toolPartType(tool),
    toolCallId: randomUUID(),
    state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
    input: remoteInput(connection),
    output,
    canonical: { tool: CANONICAL_TOOL.MCP, input: {}, output, traits: { name: "get_thread" } },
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

const resultsIn = (userId: string, conversationId: string, parts = PARTS) =>
  Effect.flatMap(Database, (db) =>
    db.insert(messages).values({
      userId,
      conversationId,
      seq: 1,
      clientId: randomUUID(),
      role: MESSAGE_ROLE.ASSISTANT,
      parts,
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

const canonicalOutputsOf = (conversationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [line] = yield* db
      .select({
        outputs: sql`jsonb_path_query_array(${messages.parts}, '$[*].canonical.output')`,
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
        assert.deepEqual(yield* canonicalOutputsOf(conversationId), UNTOUCHED_OUTPUTS);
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

  it.effect("a disconnect deletes the canonical copy beside a result that is already deleted", () =>
    Effect.gen(function* () {
      const { owner } = yield* connectedGmailWithResults;
      const conversationId = yield* openAgentConversation(owner.userId, owner.organizationId);
      const deleted = "Deleted when access to this Gmail account ended.";
      yield* resultsIn(owner.userId, conversationId, [remotePart("gmail_remote", deleted)]);

      yield* disconnectAccount(integrationAccountSeams(), owner, {
        provider: GMAIL,
        connectionName: GMAIL,
      });

      assert.deepEqual(yield* outputsOf(conversationId), [deleted]);
      assert.deepEqual(yield* canonicalOutputsOf(conversationId), []);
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

  it.effect("a workspace's deletion that fails leaves its agents' results as they were", () =>
    Effect.gen(function* () {
      const { owner, userId } = yield* connectedGmailWithResults;
      const client = yield* SqlClient.SqlClient;
      const conversationId = yield* openAgentConversation(userId, owner.organizationId);
      yield* resultsIn(userId, conversationId);
      yield* client`create function refuse_delete() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$`;
      yield* client`create trigger refuse_delete before delete on organization for each row execute function refuse_delete()`;

      const deletion = workspaceDelete(yield* memberDb(userId), owner.organizationId, false).pipe(
        Effect.provide(DELETION_SERVICES),
      );

      assert.ok(Result.isFailure(yield* Effect.result(deletion)));
      assert.deepEqual(yield* outputsOf(conversationId), [
        "Subject: offer letter",
        "No thread matches from:alice@example.com",
        ...UNTOUCHED_OUTPUTS,
      ]);

      yield* client`drop trigger refuse_delete on organization`;
      yield* deletion;
      assert.equal(yield* outputsOf(conversationId), undefined);
    }),
  );
});
