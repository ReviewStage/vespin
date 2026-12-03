import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { writePage } from "@repo/database/models/task-pages";
import { createTask } from "@repo/database/models/task-store";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
import {
  PAGE_OWNER,
  PAGE_SHOWER,
  taskPagesAnswerSchema,
  taskPageVersionAnswerSchema,
} from "@repo/features/page-wire";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { type Context, Effect, Option, Result } from "effect";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import type { WebServices } from "../runtime.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { agentPagesProcedures } from "./agent-pages-procedures.js";

/**
 * The pages an agent showed on no task, which stand on it, answered by the
 * hosted oRPC router the way the web route answers them, over a real
 * dialect: a member of the agent's workspace lists them and reads a version,
 * an outsider reads none, a page the agent showed on its task stands on the
 * task rather than the agent, and a path that names no UUID, or a version
 * that is no whole number, is refused.
 *
 * Synthetic accounts, bearers, workspaces, agents, and pages throughout.
 */

const ORIGIN = "https://app.test";

interface Answer {
  readonly status: number;
  readonly body: WireBoundaryInput;
}

const openAccount = Effect.gen(function* () {
  const id = `user-${randomUUID()}`;
  yield* Database.use((db) =>
    db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` }),
  );

  return id;
});

const answer = (bearers: ReadonlyMap<string, string>, request: Request) =>
  Effect.gen(function* () {
    // SAFETY: the procedures yield the database and the clock alone, which the test's own context holds.
    const services = (yield* Effect.context<never>()) as Context.Context<WebServices>;

    const handle = hostedFetchAsClient({
      agentPages: agentPagesProcedures({
        resolveUserId: (incoming) =>
          Effect.succeed(
            Option.fromNullishOr(bearers.get(incoming.headers.get("authorization") ?? "")),
          ),
      }),
    });

    const response = yield* Effect.promise(() => handle(request, services));
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = (yield* Effect.promise(() => response.json())) as WireBoundaryInput;

    return { status: response.status, body } satisfies Answer;
  });

const get = (userId: string, path: string) =>
  new Request(new URL(path, ORIGIN), { headers: { authorization: `Bearer ${userId}` } });

const pagesPath = (agentId: string) => `/api/agents/${agentId}/pages`;

const versionPath = (agentId: string, pageId: string, version: string) =>
  `${pagesPath(agentId)}/${pageId}/versions/${version}`;

function readOk<S extends Parameters<typeof readEither>[0]>(schema: S, answered: Answer) {
  assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);
  const read = readEither(schema)(unparsedWire(answered.body));

  if (Result.isFailure(read)) return assert.fail(`not the wire's: ${read.failure.refusal}`);

  return read.success;
}

it.layer(getTestDB())("an agent's pages on no task over HTTP", (it) => {
  it.effect(
    "a member lists an agent's pages on no task and reads a version, an outsider reads none, and a page shown on its task stands on the task",
    () =>
      Effect.gen(function* () {
        const starter = yield* openAccount;
        const teammate = yield* openAccount;
        const outsider = yield* openAccount;
        const workspace = yield* openWorkspace(starter);
        yield* joinWorkspace(workspace, teammate);
        yield* openWorkspace(outsider);
        const taskId = (yield* createTask(starter, { organizationId: workspace })).id;

        const started = yield* createAgent(starter, {
          taskId,
          descriptionSnapshot: null,
          prompt: "Chart the funnel",
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const agentId = Option.getOrThrow(started).agent.id;

        const chart = Option.getOrThrow(
          yield* writePage(
            starter,
            { kind: PAGE_OWNER.TASK, taskId },
            { title: "Funnel", html: "<h1>One</h1>" },
            { kind: PAGE_SHOWER.AGENT, agentId },
          ),
        );

        const manager = yield* createAgent(starter, {
          taskId: null,
          workspaceId: workspace,
          descriptionSnapshot: null,
          prompt: null,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const managerId = Option.getOrThrow(manager).agent.id;

        const plan = Option.getOrThrow(
          yield* writePage(
            starter,
            { kind: PAGE_OWNER.AGENT, agentId: managerId },
            { title: "Plan", html: "<h1>Plan</h1>" },
            { kind: PAGE_SHOWER.AGENT, agentId: managerId },
          ),
        );

        const people = [starter, teammate, outsider];
        const bearers = new Map(people.map((id) => [`Bearer ${id}`, id] as const));
        const ask = (userId: string, path: string) => answer(bearers, get(userId, path));

        const notFound = {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        };

        const listed = readOk(taskPagesAnswerSchema, yield* ask(teammate, pagesPath(managerId)));
        assert.deepEqual(
          listed.pages.map((page) => [page.id, page.title]),
          [[plan.id, "Plan"]],
        );
        assert.deepEqual(
          readOk(
            taskPageVersionAnswerSchema,
            yield* ask(teammate, versionPath(managerId, plan.id, "1")),
          ).page.html,
          "<h1>Plan</h1>",
        );
        assert.deepEqual(
          readOk(taskPagesAnswerSchema, yield* ask(outsider, pagesPath(managerId))),
          {
            pages: [],
          },
        );
        assert.deepEqual(yield* ask(outsider, versionPath(managerId, plan.id, "1")), notFound);
        assert.deepEqual(readOk(taskPagesAnswerSchema, yield* ask(teammate, pagesPath(agentId))), {
          pages: [],
        });
        assert.deepEqual(yield* ask(teammate, versionPath(agentId, chart.id, "1")), notFound);
        assert.deepEqual(yield* ask(teammate, versionPath("not-a-uuid", chart.id, "1")), notFound);
        assert.equal(
          (yield* ask(teammate, versionPath(agentId, chart.id, "zero"))).status,
          HOSTED_HTTP_STATUS.BAD_REQUEST,
        );
      }),
  );
});
