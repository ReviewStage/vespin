import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openAccount,
  openWorkspace,
} from "@repo/database/testing";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import { EMOJI_SKIN_TONE } from "@repo/features/emoji-model";
import { VIEW_CHOICES_READ } from "@repo/features/view-choice-live";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { MANAGER_SORT } from "@repo/features/workspace-managers-model";
import { HTTP_METHOD, type WireRecord } from "@repo/wire";
import { Clock, Effect, Layer, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { viewChoicesRead } from "../live/reads/view-choices.js";
import { sessionOfBearer } from "../testing/bearer-session.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { viewChoicesProcedures } from "./view-choices-procedures.js";

const ORIGIN = "https://app.test";
const KEY = VIEW_CHOICE_KEY.MANAGER_SORT;

const openTeam = Effect.gen(function* () {
  const [owner, teammate, outsider] = [yield* openAccount, yield* openAccount, yield* openAccount];

  const workspaceId = yield* openWorkspace(owner);
  yield* joinWorkspace(workspaceId, teammate);

  return { owner, teammate, outsider, workspaceId };
});

const procedures = viewChoicesProcedures({
  resolveUserId: sessionOfBearer,
});

const write = (userId: string, choice: WireRecord) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, client),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
    );

    const request = new Request(new URL(HOSTED_SERVICE_PATH.ACCOUNT_VIEW_CHOICES, ORIGIN), {
      method: HTTP_METHOD.PUT,
      headers: { authorization: `Bearer ${userId}`, "content-type": "application/json" },
      body: JSON.stringify({ id: randomUUID(), ...choice }),
    });

    const response = yield* hostedAnswer({ account: procedures }, services, request);

    return response.status;
  });

const liveChoicesOf = (userId: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(viewChoicesRead.statements({ userId }));
    const sqlClient = yield* SqlClient.SqlClient;
    const rows = yield* sqlClient.unsafe(statements.choices.sql, [...statements.choices.params]);

    const { choices } = yield* Schema.decodeUnknownEffect(VIEW_CHOICES_READ.rows)({
      choices: rows,
    });

    return Object.fromEntries(choices.map((row) => [row.workspaceId ?? "account", row.value]));
  });

it.layer(getTestDB())("the account's view choices", (it) => {
  it.effect("are kept only as their key declares them, in a workspace the account is in", () =>
    Effect.gen(function* () {
      const { owner, outsider, workspaceId } = yield* openTeam;
      const OK = HOSTED_HTTP_STATUS.OK;
      const INVALID = HOSTED_HTTP_STATUS.BAD_REQUEST;

      assert.equal(yield* write(owner, { key: KEY, workspaceId, value: MANAGER_SORT.NAME }), OK);
      assert.equal(yield* write(owner, { key: KEY, workspaceId, value: "by mood" }), INVALID);
      assert.equal(
        yield* write(owner, { key: KEY, workspaceId: null, value: MANAGER_SORT.NAME }),
        INVALID,
      );
      assert.equal(
        yield* write(outsider, { key: KEY, workspaceId, value: MANAGER_SORT.CREATED }),
        HOSTED_HTTP_STATUS.NOT_FOUND,
      );
      assert.deepEqual(yield* liveChoicesOf(owner), { [workspaceId]: MANAGER_SORT.NAME });
      assert.deepEqual(yield* liveChoicesOf(outsider), {});

      assert.equal(yield* write(owner, { key: KEY, workspaceId, value: null }), OK);
      assert.deepEqual(yield* liveChoicesOf(owner), {});
    }),
  );

  it.effect("are read live by their own account alone, none of a workspace it left", () =>
    Effect.gen(function* () {
      const { owner, teammate, workspaceId } = yield* openTeam;
      yield* write(owner, { key: KEY, workspaceId, value: MANAGER_SORT.NAME });
      yield* write(teammate, { key: KEY, workspaceId, value: MANAGER_SORT.CREATED });

      assert.deepEqual(yield* liveChoicesOf(owner), { [workspaceId]: MANAGER_SORT.NAME });
      assert.deepEqual(yield* liveChoicesOf(teammate), { [workspaceId]: MANAGER_SORT.CREATED });

      yield* leaveWorkspace(workspaceId, teammate);
      assert.deepEqual(yield* liveChoicesOf(teammate), {});

      const tones = [{ emoji: "👋", tone: EMOJI_SKIN_TONE.MEDIUM }];
      yield* write(owner, { key: VIEW_CHOICE_KEY.EMOJI_TONES, workspaceId: null, value: tones });
      yield* write(teammate, { key: VIEW_CHOICE_KEY.EMOJI_TONES, workspaceId: null, value: [] });
      assert.deepEqual((yield* liveChoicesOf(owner)).account, tones);
      assert.deepEqual(yield* liveChoicesOf(teammate), { account: [] });
    }),
  );
});
