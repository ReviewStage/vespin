import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { proposeWorkspaceRule } from "@repo/database/models/workspace-rule-store";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { task } from "@repo/database/schemas/task";
import {
  getTestDB,
  joinWorkspace,
  openAgentOnOwnTask,
  openWorkspace,
} from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import {
  WORKSPACE_RULE_BOUNDS,
  WORKSPACE_RULE_STATE,
  WORKSPACE_RULE_WRITTEN,
  type WorkspaceRulesAnswer,
  type WorkspaceRuleWriteAnswer,
  workspaceRulesAnswerSchema,
  workspaceRuleWriteAnswerSchema,
} from "@repo/features/workspace-rule-wire";
import { HTTP_METHOD, unparsedWire, type WireBoundaryInput, type WireRecord } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { eq } from "drizzle-orm";
import { Clock, Effect, Layer, Option, Result, type Schema } from "effect";
import { SqlClient } from "effect/sql";
import { expect } from "vitest";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { workspaceRulesProcedures } from "./workspace-rules-procedures.js";

const ORIGIN = "https://app.test";
const RULES_PATH = "/api/workspaces/rules";
const APPROVE_PATH = "/api/workspaces/rules/approve";
const DISMISS_PATH = "/api/workspaces/rules/dismiss";

const SCREENSHOTS = "Every UI change comes with screenshots, taken on fixture data.";
const DEPENDENCIES = "Ask before adding a new dependency to any package.";
const TESTS = "Run the tests for the files you changed before pushing.";

interface Answer {
  readonly status: number;
  readonly body: WireBoundaryInput;
}

const openTeam = Effect.gen(function* () {
  const db = yield* Database;
  const [owner, teammate, outsider] = [randomUUID(), randomUUID(), randomUUID()];

  for (const [id, name] of [
    [owner, "Olive Owner"],
    [teammate, "Tom Teammate"],
    [outsider, "Ola Outsider"],
  ] as const) {
    yield* db.insert(user).values({ id, name, email: `${id}@app.test` });
  }

  const workspaceId = yield* openWorkspace(owner);
  yield* joinWorkspace(workspaceId, teammate);
  const elsewhere = yield* openWorkspace(outsider);

  const procedures = workspaceRulesProcedures({
    resolveUserId: (incoming) =>
      Effect.succeed(
        Option.fromNullishOr(
          [owner, teammate, outsider].find(
            (id) => incoming.headers.get("authorization") === `Bearer ${id}`,
          ),
        ),
      ),
  });

  const ask = (request: Request) => answer(procedures, request);

  return { owner, teammate, outsider, workspaceId, elsewhere, ask };
});

const answer = (procedures: ReturnType<typeof workspaceRulesProcedures>, request: Request) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, client),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
    );

    const response = yield* hostedAnswer({ workspaceRules: procedures }, services, request);
    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return { status: response.status, body } satisfies Answer;
  });

function request(path: string, userId: string, method: string, body?: WireRecord) {
  return new Request(new URL(path, ORIGIN), {
    method,
    headers: {
      authorization: `Bearer ${userId}`,
      ...(body === undefined ? undefined : { "content-type": "application/json" }),
    },
    ...(body === undefined ? undefined : { body: JSON.stringify(body) }),
  });
}

const query = (fields: Record<string, string>) => new URLSearchParams(fields).toString();

const list = (userId: string, workspaceId: string) =>
  request(`${RULES_PATH}?${query({ workspaceId })}`, userId, HTTP_METHOD.GET);

const add = (userId: string, workspaceId: string, text: string) =>
  request(RULES_PATH, userId, HTTP_METHOD.POST, { workspaceId, text });

const edit = (userId: string, workspaceId: string, id: string, text: string) =>
  request(RULES_PATH, userId, HTTP_METHOD.PATCH, { workspaceId, id, text });

const remove = (userId: string, workspaceId: string, id: string) =>
  request(`${RULES_PATH}?${query({ workspaceId, id })}`, userId, HTTP_METHOD.DELETE);

const approve = (userId: string, workspaceId: string, id: string, text?: string) =>
  request(APPROVE_PATH, userId, HTTP_METHOD.POST, {
    workspaceId,
    id,
    ...(text === undefined ? undefined : { text }),
  });

const dismiss = (userId: string, workspaceId: string, id: string) =>
  request(DISMISS_PATH, userId, HTTP_METHOD.POST, { workspaceId, id });

function wireOf<A>(schema: Schema.Codec<A, unknown>, answered: Answer): A {
  expect(answered.status, JSON.stringify(answered.body)).toBe(HOSTED_HTTP_STATUS.OK);
  const read = readEither(schema)(unparsedWire(answered.body));

  if (Result.isFailure(read)) throw new Error(`not the wire's: ${read.failure.refusal}`);

  return read.success;
}

const written = (answered: Answer): WorkspaceRuleWriteAnswer =>
  wireOf(workspaceRuleWriteAnswerSchema, answered);

const listed = (answered: Answer): WorkspaceRulesAnswer =>
  wireOf(workspaceRulesAnswerSchema, answered);

const textsOf = (answered: Answer) => {
  const { pinned, proposed } = listed(answered);

  return { pinned: pinned.map((rule) => rule.text), proposed: proposed.map((rule) => rule.text) };
};

const refusal = (status: number, error: string): Answer => ({ status, body: { error } });

const NOT_FOUND = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

const proposedBy = (agentId: string, workspaceId: string, text: string) =>
  Effect.gen(function* () {
    const proposed = yield* proposeWorkspaceRule(workspaceId, text, { agentId });

    if (!("rule" in proposed)) return yield* Effect.die(`not proposed: ${proposed.kind}`);

    return proposed.rule.id;
  });

it.layer(getTestDB())("the workspace rules procedures", (it) => {
  it.effect(
    "refuse an account outside the workspace every list and write as not found, and leave the workspace's rules as they stood",
    () =>
      Effect.gen(function* () {
        const { owner, outsider, workspaceId, elsewhere, ask } = yield* openTeam;
        const pinned = written(yield* ask(add(owner, workspaceId, SCREENSHOTS))).rule.id;
        const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
        const proposal = yield* proposedBy(agentId, workspaceId, DEPENDENCIES);

        const answers = yield* Effect.forEach(
          [
            list(outsider, workspaceId),
            add(outsider, workspaceId, TESTS),
            edit(outsider, workspaceId, pinned, TESTS),
            remove(outsider, workspaceId, pinned),
            approve(outsider, workspaceId, proposal),
            dismiss(outsider, workspaceId, proposal),
            edit(outsider, elsewhere, pinned, TESTS),
            remove(outsider, elsewhere, pinned),
            approve(outsider, elsewhere, proposal),
          ],
          ask,
        );

        expect(answers).toEqual(answers.map(() => NOT_FOUND));
        expect(textsOf(yield* ask(list(owner, workspaceId)))).toEqual({
          pinned: [SCREENSHOTS],
          proposed: [DEPENDENCIES],
        });
        expect(textsOf(yield* ask(list(outsider, elsewhere)))).toEqual({
          pinned: [],
          proposed: [],
        });
      }),
  );

  it.effect(
    "let a plain member add, edit, approve with edited words, dismiss, and delete, each answering what it did and who did it",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, workspaceId, ask } = yield* openTeam;
        const tom = { userId: teammate, name: "Tom Teammate" };
        const olive = { userId: owner, name: "Olive Owner" };

        const added = written(yield* ask(add(teammate, workspaceId, `  ${SCREENSHOTS}  `)));
        const again = written(yield* ask(add(owner, workspaceId, SCREENSHOTS.toUpperCase())));
        const edited = written(yield* ask(edit(owner, workspaceId, added.rule.id, TESTS)));
        const second = written(yield* ask(add(teammate, workspaceId, DEPENDENCIES)));
        const collided = written(yield* ask(edit(teammate, workspaceId, second.rule.id, TESTS)));

        expect(added).toMatchObject({
          outcome: WORKSPACE_RULE_WRITTEN.PINNED,
          rule: { text: SCREENSHOTS, state: WORKSPACE_RULE_STATE.PINNED, addedBy: tom },
        });
        expect(again).toEqual({ outcome: WORKSPACE_RULE_WRITTEN.ALREADY_PINNED, rule: added.rule });
        expect(edited).toMatchObject({
          outcome: WORKSPACE_RULE_WRITTEN.EDITED,
          rule: { id: added.rule.id, text: TESTS, addedBy: tom, editedBy: olive },
        });
        expect(collided).toEqual({
          outcome: WORKSPACE_RULE_WRITTEN.ALREADY_PINNED,
          rule: edited.rule,
        });

        const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
        const kept = yield* proposedBy(agentId, workspaceId, SCREENSHOTS);
        const dropped = yield* proposedBy(agentId, workspaceId, "Squash every pull request.");

        const proposals = listed(yield* ask(list(teammate, workspaceId))).proposed;
        expect(proposals.map((rule) => rule.source)).toEqual([
          {
            agentId,
            agentName: expect.any(String),
            taskId: expect.any(String),
            taskName: "Flaky tests",
          },
          {
            agentId,
            agentName: expect.any(String),
            taskId: expect.any(String),
            taskName: "Flaky tests",
          },
        ]);

        const approved = written(
          yield* ask(approve(teammate, workspaceId, kept, `${SCREENSHOTS} Crop to the change.`)),
        );

        const dismissed = written(yield* ask(dismiss(teammate, workspaceId, dropped)));
        const deleted = written(yield* ask(remove(teammate, workspaceId, second.rule.id)));

        expect(approved).toMatchObject({
          outcome: WORKSPACE_RULE_WRITTEN.PINNED,
          rule: {
            id: kept,
            text: `${SCREENSHOTS} Crop to the change.`,
            state: WORKSPACE_RULE_STATE.PINNED,
            addedBy: tom,
            source: { agentId, taskName: "Flaky tests" },
          },
        });
        expect(dismissed).toMatchObject({
          outcome: WORKSPACE_RULE_WRITTEN.REMOVED,
          rule: { id: dropped, source: { agentId, taskName: "Flaky tests" } },
        });
        expect(deleted).toMatchObject({
          outcome: WORKSPACE_RULE_WRITTEN.REMOVED,
          rule: { id: second.rule.id, text: DEPENDENCIES },
        });
        expect(textsOf(yield* ask(list(owner, workspaceId)))).toEqual({
          pinned: [TESTS, `${SCREENSHOTS} Crop to the change.`],
          proposed: [],
        });

        const settled = yield* Effect.forEach(
          [
            approve(owner, workspaceId, kept),
            dismiss(owner, workspaceId, kept),
            dismiss(owner, workspaceId, dropped),
            remove(owner, workspaceId, second.rule.id),
            edit(owner, workspaceId, second.rule.id, DEPENDENCIES),
          ],
          ask,
        );

        expect(settled).toEqual(settled.map(() => NOT_FOUND));
      }),
  );

  it.effect(
    "refuse a pin past the workspace's most as full, and words past the most a rule holds as an invalid request",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId, ask } = yield* openTeam;

        for (let place = 0; place < WORKSPACE_RULE_BOUNDS.MAX_PINNED; place += 1) {
          written(yield* ask(add(owner, workspaceId, `Rule number ${place}.`)));
        }

        const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
        const proposal = yield* proposedBy(agentId, workspaceId, DEPENDENCIES);
        const full = refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.WORKSPACE_RULES_FULL);

        expect(yield* ask(add(owner, workspaceId, TESTS))).toEqual(full);
        expect(yield* ask(approve(owner, workspaceId, proposal))).toEqual(full);
        expect(yield* ask(add(owner, workspaceId, "Rule number 3"))).toMatchObject({
          status: HOSTED_HTTP_STATUS.OK,
          body: { outcome: WORKSPACE_RULE_WRITTEN.ALREADY_PINNED },
        });

        const tooLong = "x".repeat(WORKSPACE_RULE_BOUNDS.MAX_CHARS + 1);

        expect((yield* ask(add(owner, workspaceId, tooLong))).body).toEqual({
          error: HOSTED_API_ERROR.INVALID_REQUEST,
        });
        expect((yield* ask(approve(owner, workspaceId, proposal, "   "))).body).toEqual({
          error: HOSTED_API_ERROR.INVALID_REQUEST,
        });
        expect(listed(yield* ask(list(owner, workspaceId))).pinned).toHaveLength(
          WORKSPACE_RULE_BOUNDS.MAX_PINNED,
        );
      }),
  );

  it.effect("name a proposal's source only to a member who can see its agent's task", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const { owner, teammate, workspaceId, ask } = yield* openTeam;
      const agentId = yield* openAgentOnOwnTask(owner, workspaceId);
      yield* proposedBy(agentId, workspaceId, DEPENDENCIES);

      const [agent] = yield* db
        .select({ taskId: agentTable.taskId })
        .from(agentTable)
        .where(eq(agentTable.id, agentId));

      yield* db
        .update(task)
        .set({ githubAccess: GITHUB_ACCESS.TOKEN, repository: "acme/private" })
        .where(eq(task.id, agent?.taskId ?? ""));

      const [ownersView] = listed(yield* ask(list(owner, workspaceId))).proposed;
      const [teammatesView] = listed(yield* ask(list(teammate, workspaceId))).proposed;

      expect(ownersView?.source).toMatchObject({ agentId, taskName: "Flaky tests" });
      expect(teammatesView).toMatchObject({ text: DEPENDENCIES, source: null });
    }),
  );
});
