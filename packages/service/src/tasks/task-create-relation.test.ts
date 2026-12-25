import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readTaskBlocks } from "@repo/database/models/task-block-store";
import { listTasks } from "@repo/database/models/task-store";
import { createTask, fakeWorkspaceSeams, getTestDB, openWorkspace } from "@repo/database/testing";
import { HOSTED_API_ERROR } from "@repo/features";
import { TASK_CREATE_RELATION_KIND, type TaskCreateRequest } from "@repo/features/task-wire";
import { Clock, type Context, Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { sessionSandboxesLayer } from "../agents/session-sandboxes.js";
import type { WebServices } from "../runtime.js";
import {
  fakeGitHub,
  GITHUB_APP_WITH_TOKENS,
  memberRepositoryJson,
  openTokenMember,
  overNoGitHub,
  type SentToGitHub,
} from "../testing/github-app-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { keepAwakeDetached } from "../testing/session-sandboxes-fake.js";
import { tasksProcedures } from "./tasks-procedures.js";

const ORIGIN = "https://app.test";
const SIDE = { owner: "octo-member", name: "side" } as const;

function answer(sent: SentToGitHub): Response {
  return new URL(sent.url).pathname === `/repos/${SIDE.owner}/${SIDE.name}`
    ? Response.json(memberRepositoryJson(SIDE, true))
    : Response.json({ message: "Not Found" }, { status: 404 });
}

const starting = (bearers: ReadonlyMap<string, string>) =>
  Effect.gen(function* () {
    const github = fakeGitHub(answer, GITHUB_APP_WITH_TOKENS);

    const services = yield* Effect.context<never>().pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
          Layer.succeed(Database, yield* Database),
          Layer.succeed(Clock.Clock, yield* Clock.Clock),
          github.layer,
        ),
      ),
    );

    const handle = hostedFetchAsClient({
      tasks: tasksProcedures({
        resolveUserId: (incoming: Request) =>
          Effect.succeed(
            Option.fromNullishOr(bearers.get(incoming.headers.get("authorization") ?? "")),
          ),
        sessionSandboxes: sessionSandboxesLayer,
        keepAwake: keepAwakeDetached,
        workspaces: yield* fakeWorkspaceSeams,
      }),
    });

    // SAFETY: a start yields the store, the clock, and GitHub alone, which is all a test provides of the web runtime's services.
    const webServices = services as Context.Context<WebServices>;

    return (bearer: string, body: TaskCreateRequest) =>
      Effect.promise(async () => {
        const response = await handle(
          new Request(new URL("/api/tasks", ORIGIN), {
            method: "POST",
            headers: { authorization: bearer, "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
          webServices,
        );

        return { status: response.status, body: JSON.parse(await response.text()) };
      });
  });

const listedIds = (userId: string) =>
  Effect.map(Effect.flatMap(memberDb(userId), listTasks), (tasks) =>
    tasks.map((each) => each.id).sort(),
  );

it.layer(getTestDB())("a plan started in a relation to another", (it) => {
  it.effect(
    "a start related to a plan its member does not reach, or of another workspace, is not found, one under its id is refused as taken, and nothing is made",
    () =>
      Effect.gen(function* () {
        const owner = yield* openTokenMember();
        const stranger = yield* openTokenMember({ token: "fixture-stranger-token" });
        const workspace = yield* openWorkspace(owner);
        const elsewhere = yield* openWorkspace(owner);
        const { id: side } = yield* createTask(owner, { organizationId: workspace, name: "S" });
        const strangerWorkspace = yield* openWorkspace(stranger);

        const { id: own } = yield* createTask(stranger, {
          organizationId: strangerWorkspace,
          name: "O",
        });

        const send = yield* starting(
          new Map([
            ["Bearer owner", owner],
            ["Bearer stranger", stranger],
          ]),
        );

        const byStranger = yield* send("Bearer stranger", {
          name: "Blocked",
          workspaceId: strangerWorkspace,
          relations: [
            { kind: TASK_CREATE_RELATION_KIND.BLOCKS, taskId: own },
            { kind: TASK_CREATE_RELATION_KIND.BLOCKED_BY, taskId: side },
          ],
        });

        const acrossWorkspaces = yield* send("Bearer owner", {
          name: "Parent",
          workspaceId: elsewhere,
          relation: { kind: TASK_CREATE_RELATION_KIND.PARENT_OF, taskId: side },
        });

        const underItsId = yield* send("Bearer stranger", {
          id: side,
          name: "Taken",
          workspaceId: strangerWorkspace,
        });

        const notFound = { status: 404, body: { error: HOSTED_API_ERROR.NOT_FOUND } };
        assert.deepEqual(
          [byStranger, acrossWorkspaces, underItsId],
          [notFound, notFound, { status: 409, body: { error: HOSTED_API_ERROR.ID_TAKEN } }],
        );
        assert.deepEqual(yield* listedIds(owner), [side]);
        assert.deepEqual(yield* listedIds(stranger), [own]);
        assert.deepEqual(
          yield* readTaskBlocks(yield* memberDb(stranger), own),
          Option.some({ blockedBy: [], blocks: [] }),
        );
        assert.deepEqual(
          yield* readTaskBlocks(yield* memberDb(owner), side),
          Option.some({ blockedBy: [], blocks: [] }),
        );
      }).pipe(Effect.provide(overNoGitHub(GITHUB_APP_WITH_TOKENS))),
  );
});
