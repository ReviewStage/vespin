import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { conversations, messages } from "@repo/database/schemas/storage";
import { CONVERSATION_KIND } from "@repo/database/storage-vocabulary";
import { getTestDB } from "@repo/database/testing";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { MESSAGE_ROLE } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { type StoredToolPart, TOOL_PART_STATE, toolPartType } from "@repo/wire/ui-messages";
import { eq, sql } from "drizzle-orm";
import { Effect, Layer } from "effect";
import { openGithubUser } from "../testing/github-app-fake.js";
import {
  CONNECTOR_ASKED_NOTHING,
  firstIntegrationAccount,
  integrationConnectOf,
} from "../testing/integration-connect.js";
import { integrationAccountSeams } from "./integration-account-seams.js";
import { beginIntegrationSignIn, completeIntegrationSignIn } from "./integration-store.js";
import { disconnectAccount } from "./integrations-procedures.js";

const GMAIL = INTEGRATION_PROVIDER.GMAIL;

const REVOKING = integrationConnectOf(() => ({
  ...CONNECTOR_ASKED_NOTHING,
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

it.layer(Layer.mergeAll(getTestDB(), noNetwork, REVOKING))(
  "disconnecting a Google integration",
  (it) => {
    it.effect(
      "deletes what that Gmail account answered and leaves another account's and another integration's",
      () =>
        Effect.gen(function* () {
          const db = yield* Database;
          const userId = yield* openGithubUser();
          yield* beginIntegrationSignIn(userId, firstIntegrationAccount(userId, GMAIL), "state");
          yield* completeIntegrationSignIn(userId, GMAIL, "state");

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

          yield* disconnectAccount(integrationAccountSeams(), userId, {
            provider: GMAIL,
            connectionName: GMAIL,
          });

          const [line] = yield* db
            .select({
              outputs: sql<
                readonly string[]
              >`(select jsonb_agg(coalesce(part -> 'output', part -> 'errorText')) from jsonb_array_elements(${messages.parts}) part)`,
            })
            .from(messages)
            .where(eq(messages.conversationId, conversationId));

          assert.deepEqual(line?.outputs, [
            "Deleted when this Gmail account was disconnected.",
            "Deleted when this Gmail account was disconnected.",
            "Subject: second inbox",
            "STAG-1: fix the build",
          ]);
        }),
    );
  },
);
