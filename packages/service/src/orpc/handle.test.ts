import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { implement } from "@orpc/server";
import { Database } from "@repo/database/core/query";
import { user } from "@repo/database/schemas/auth";
import { task } from "@repo/database/schemas/task";
import { getTestDB, startTask } from "@repo/database/testing";
import { declaredProcedure, HOSTED_ERRORS } from "@repo/features/contract";
import { HTTP_METHOD, Viewer, type WireRecord } from "@repo/wire";
import {
  defineOperations,
  mutation,
  OPERATION_SCOPE,
  query,
  toContract,
} from "@repo/wire/operation";
import { eq } from "drizzle-orm";
import { Effect, Layer, Option, Schema } from "effect";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { accountMiddleware, type HostedContext } from "./base.js";
import { handle } from "./handle.js";

const ORIGIN = "https://app.test";

const viewerNamed = query({
  name: "fixture.viewer",
  scope: OPERATION_SCOPE.ACCOUNT,
  since: 38,
  method: HTTP_METHOD.GET,
  path: "/fixture/viewer",
  output: Schema.Struct({ viewer: Viewer }),
});

const taskNamed = mutation({
  name: "fixture.task",
  scope: OPERATION_SCOPE.TASK,
  since: 38,
  method: HTTP_METHOD.POST,
  path: "/fixture/tasks/{id}",
  input: Schema.Struct({ id: Schema.String, after: Schema.DateFromString }),
  output: Schema.Struct({ names: Schema.Array(Schema.String), after: Schema.DateFromString }),
});

const contract = toContract(
  defineOperations([viewerNamed, taskNamed]),
  declaredProcedure,
  HOSTED_ERRORS,
);

const fixture = implement(contract)
  .$context<HostedContext>()
  .fixture.use(
    accountMiddleware((request) =>
      Effect.succeed(Option.fromNullishOr(request.headers.get("authorization"))),
    ),
  );

const router = {
  fixture: fixture.router({
    viewer: handle(viewerNamed, function* ({ viewer }) {
      return yield* Effect.succeed({ viewer });
    }),
    task: handle(taskNamed, function* ({ db, input }) {
      const rows = yield* db.selectTasks({ name: task.name }, eq(task.id, input.id));

      return { names: rows.map(({ name }) => name), after: input.after };
    }),
  }),
};

const asked = (userId: string, method: string, path: string, body?: WireRecord) =>
  Effect.gen(function* () {
    const response = yield* hostedAnswer(
      router,
      Layer.succeed(Database, yield* Database),
      new Request(new URL(path, ORIGIN), {
        method,
        headers: { authorization: userId, "content-type": "application/json" },
        ...(body === undefined ? undefined : { body: JSON.stringify(body) }),
      }),
    );

    return { status: response.status, answer: yield* Effect.promise(() => response.json()) };
  });

const openUser = Effect.gen(function* () {
  const userId = `user-${randomUUID()}`;
  yield* Database.use((db) =>
    db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
  );

  return userId;
});

it.layer(getTestDB())("a table entry's handler", (it) => {
  it.effect("is handed the caller as its viewer", () =>
    Effect.gen(function* () {
      const userId = yield* openUser;

      assert.deepEqual(yield* asked(userId, HTTP_METHOD.GET, "/fixture/viewer"), {
        status: HOSTED_HTTP_STATUS.OK,
        answer: { viewer: Viewer.cases.Member.make({ userId }) },
      });
    }),
  );

  it.effect("reads through its viewer's rows alone, its input decoded and its output encoded", () =>
    Effect.gen(function* () {
      const [owner, outsider] = [yield* openUser, yield* openUser];
      const { id } = yield* startTask(owner, { name: "Release" });
      const after = "2026-12-24T00:00:00.000Z";
      const path = `/fixture/tasks/${id}`;

      assert.deepEqual(yield* asked(owner, HTTP_METHOD.POST, path, { after }), {
        status: HOSTED_HTTP_STATUS.OK,
        answer: { names: ["Release"], after },
      });
      assert.deepEqual(yield* asked(outsider, HTTP_METHOD.POST, path, { after }), {
        status: HOSTED_HTTP_STATUS.OK,
        answer: { names: [], after },
      });
    }),
  );
});
