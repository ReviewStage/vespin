import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  fakeWorkspaceSeams,
  getTestDB,
  openAccount,
  openManagerAgent,
  openWorkspace,
} from "@repo/database/testing";
import { CLIENT_PLATFORM, clientHeaders } from "@repo/features/client-identity";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { LIVE_USER_QUERY } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import {
  MESSAGE_SEARCH_FIELD,
  MESSAGE_SEARCH_KIND,
  MESSAGE_SEARCH_READ,
} from "@repo/features/message-search-live";
import { messageSearchAsked } from "@repo/features/message-search-query";
import { Effect, Layer, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import { hostedAnswer } from "../../testing/hosted-route.js";
import { liveProcedures } from "../live-procedures.js";

const ask = (userId: string, params: Readonly<Record<string, string>>) =>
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

    const url = new URL(MESSAGE_SEARCH_READ.path, "https://app.test");

    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    url.searchParams.set(LIVE_USER_QUERY, userId);

    const response = yield* hostedAnswer(
      { live: procedures },
      services,
      new Request(url, {
        headers: {
          ...clientHeaders({ platform: CLIENT_PLATFORM.DESKTOP, version: "1.0.0" }),
          authorization: `Bearer ${userId}`,
        },
      }),
    );

    return { status: response.status, text: yield* Effect.promise(() => response.text()) };
  });

it.layer(getTestDB())("the message search read", (it) => {
  it.effect("answers each hit whole, its highlights as marks, and refuses malformed filters", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const manager = yield* openManagerAgent(owner, workspaceId);
      const sql = yield* SqlClient.SqlClient;
      const chatId = `chat-${randomUUID()}`;
      const face = { character: MANAGER_FACE_CHARACTER.PLANET, color: MANAGER_FACE_COLOR.GREEN };
      yield* sql`update agents.agent set face = ${JSON.stringify(face)}::jsonb where id = ${manager.id}`;

      yield* sql`insert into comms.inbox_message (agent_id, chat_id, author, author_name, text, created_at)
        values (${manager.id}, ${`chat-${randomUUID()}`}, ${INBOX_MESSAGE_AUTHOR.AGENT}, 'Manager', 'Ready when you are.', now())`;

      yield* sql`insert into comms.inbox_message (agent_id, chat_id, author, user_id, author_name, text, created_at)
        values (${manager.id}, ${chatId}, ${INBOX_MESSAGE_AUTHOR.MEMBER}, ${owner}, 'Ada Quill', ${"The  flimbrook\ncheck passed 😀 flimbrook."}, now())`;

      const asked = messageSearchAsked("flimbrook", "UTC") ?? {};
      const answered = yield* ask(owner, asked);

      expect(answered.status).toBe(HOSTED_HTTP_STATUS.OK);

      const { queries } = Schema.decodeUnknownSync(MESSAGE_SEARCH_READ.answer)(
        JSON.parse(answered.text),
      );

      const { hits } = Schema.decodeUnknownSync(MESSAGE_SEARCH_READ.rows)({
        hits: queries.hits.rows,
      });

      expect(hits).toEqual([
        expect.objectContaining({
          rank: 0,
          kind: MESSAGE_SEARCH_KIND.MANAGER_CHAT,
          field: MESSAGE_SEARCH_FIELD.MESSAGE,
          placeId: manager.id,
          workspaceId,
          agentId: manager.id,
          chatId,
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: owner,
          snippet: "flimbrook check passed 😀 flimbrook",
          marks: [
            [0, 9],
            [26, 35],
          ],
          context: { before: "Ready when you are.", after: null },
          agentModel: manager.model,
          agentFace: face,
          taskStatus: null,
          itemKind: null,
        }),
      ]);

      const refused = yield* ask(owner, { query: "flimbrook", filters: `{"from":[{"kind":"x"}]}` });

      expect(refused.status).toBe(HOSTED_HTTP_STATUS.BAD_REQUEST);

      const misspelled = yield* ask(owner, { query: "flimbrook", filters: `{"befor":0}` });

      expect(misspelled.status).toBe(HOSTED_HTTP_STATUS.BAD_REQUEST);

      const unsorted = yield* ask(owner, { query: "flimbrook", sort: "oldest" });

      expect(unsorted.status).toBe(HOSTED_HTTP_STATUS.BAD_REQUEST);

      const longest = yield* ask(owner, { query: "flimbrook".padEnd(200, "x") });
      const overlong = yield* ask(owner, { query: "flimbrook".padEnd(201, "x") });

      expect([longest.status, overlong.status]).toEqual([
        HOSTED_HTTP_STATUS.OK,
        HOSTED_HTTP_STATUS.BAD_REQUEST,
      ]);
    }),
  );
});
