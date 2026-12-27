import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { childConversationId } from "@repo/database/models/ids";
import { agentDelegationTable, agentTable } from "@repo/database/schemas/agent";
import { conversations, messages, turns } from "@repo/database/schemas/storage";
import { CONVERSATION_KIND } from "@repo/database/storage-vocabulary";
import { createTask, openRunningTurn, openTaskAgent } from "@repo/database/testing";
import { TRANSCRIPT_HEAD } from "@repo/features/agent-transcript-live";
import type { UnparsedWireValue } from "@repo/wire";
import { TURN_STATUS } from "@repo/wire";
import { eq, inArray } from "drizzle-orm";
import { Effect } from "effect";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import {
  IsolationTenants,
  isolationTenants,
  openCaller,
  storedRows,
} from "../../testing/isolation-tenants.js";

type Ask = readonly [resource: string, procedure: string, input: UnparsedWireValue];

const WORKER_CALL = "call-worker";

const SAID = "Look over what changed today.";

const openOwnerlessAgent = Effect.gen(function* () {
  const { one } = yield* IsolationTenants;
  const { userId, workspaceId, now } = one;
  const db = yield* Database;
  const task = yield* createTask(userId, { organizationId: workspaceId, name: "Left behind" });
  const id = yield* openTaskAgent(userId, workspaceId, task.id);

  const [agent] = yield* db
    .select({ conversationId: agentTable.conversationId })
    .from(agentTable)
    .where(eq(agentTable.id, id));

  if (agent === undefined) return yield* Effect.die("the agent was not seeded");
  const { conversationId } = agent;
  const workerId = childConversationId(conversationId, WORKER_CALL);
  yield* db.insert(conversations).values({
    id: workerId,
    userId,
    kind: CONVERSATION_KIND.CHILD,
    parentConversationId: conversationId,
  });
  yield* db.insert(agentDelegationTable).values({
    childConversationId: workerId,
    callId: WORKER_CALL,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
  });
  const both = [conversationId, workerId];

  for (const each of both) {
    yield* openRunningTurn({ userId, conversationId: each }, [{ member: userId }]);
  }

  yield* db
    .update(turns)
    .set({ status: TURN_STATUS.SETTLED, settledAt: now, userId: null })
    .where(inArray(turns.conversationId, both));
  yield* db
    .update(messages)
    .set({ userId: null, senderUserId: null })
    .where(inArray(messages.conversationId, both));
  yield* db.update(conversations).set({ userId: null }).where(inArray(conversations.id, both));
  yield* db.update(agentTable).set({ userId: null }).where(eq(agentTable.id, id));

  return { id, taskId: task.id, workspaceId };
});

const transcriptAsks = (id: string): readonly Ask[] => [
  ["messages", "agent", { id, wait: "none" }],
  ["messages", "agentNewest", { id }],
  ["messages", "agentWorker", { id, call: WORKER_CALL, wait: "none" }],
  ["messages", "agentWorkerNewest", { id, call: WORKER_CALL }],
];

const actsOn = (id: string): readonly Ask[] => {
  const params = { id };

  return [
    ["messages", "send", { params, body: { text: "Carry on.", clientKey: randomUUID() } }],
    ["agents", "change", { params, body: { title: "Renamed" } }],
    ["agents", "change", { params, body: { archived: true } }],
    ["agents", "stop", params],
    ["agents", "boot", params],
    ["agents", "sandboxResume", params],
    ["agents", "sandboxReset", params],
    ["agents", "terminals", params],
    ["agents", "delete", params],
  ];
};

it.layer(isolationTenants, { excludeTestServices: true })("an agent with no owner", (it) => {
  it.effect(
    "is read by its workspace and never another's, starts and changes for no one, and goes with its task",
    () =>
      Effect.gen(function* () {
        const { one, two } = yield* IsolationTenants;
        const { id, taskId, workspaceId } = yield* openOwnerlessAgent;
        const call = yield* openCaller;
        const teammate = { ...one, userId: one.teammateId };

        const live = (userId: string): Ask => [
          "live",
          "agentTranscript",
          { id, userId, [TRANSCRIPT_HEAD.QUERY]: TRANSCRIPT_HEAD.ASKED },
        ];

        for (const caller of [one, teammate]) {
          for (const [resource, procedure, input] of [...transcriptAsks(id), live(caller.userId)]) {
            const { status, text } = yield* call(caller, [resource, procedure], input);
            expect({ procedure, status }).toEqual({ procedure, status: HOSTED_HTTP_STATUS.OK });
            expect(text, procedure).toContain(SAID);
          }

          for (const [procedure, input] of [
            ["read", { id }],
            ["listOfTask", { id: taskId }],
            ["listOfWorkspace", { workspaceId }],
          ] as const) {
            const { status, text } = yield* call(caller, ["agents", procedure], input);
            expect({ procedure, status }).toEqual({ procedure, status: HOSTED_HTTP_STATUS.OK });
            expect(text, procedure).toContain(id);
          }
        }

        const standing = yield* storedRows;

        for (const [resource, procedure, input] of [
          ["agents", "read", { id }],
          ...transcriptAsks(id),
          live(two.userId),
          ...actsOn(id),
        ] satisfies readonly Ask[]) {
          const { status } = yield* call(two, [resource, procedure], input);
          expect({ procedure, status }).toEqual({
            procedure,
            status: HOSTED_HTTP_STATUS.NOT_FOUND,
          });
        }

        for (const caller of [one, teammate]) {
          for (const [resource, procedure, input] of actsOn(id)) {
            const name = `${resource}.${procedure} ${JSON.stringify(input)}`;
            const { status } = yield* call(caller, [resource, procedure], input);
            expect({ name, status }).toEqual({ name, status: HOSTED_HTTP_STATUS.NOT_FOUND });
          }
        }

        expect(new Set(yield* storedRows)).toEqual(new Set(standing));

        const { status } = yield* call(teammate, ["tasks", "delete"], { id: taskId });
        expect(status).toBe(HOSTED_HTTP_STATUS.OK);

        const left = yield* (yield* Database)
          .select({ id: agentTable.id })
          .from(agentTable)
          .where(eq(agentTable.id, id));

        expect(left).toEqual([]);
      }),
  );
});
