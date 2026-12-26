import { randomUUID } from "node:crypto";
import { expect, it, vi } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { recordApprovalAsked } from "@repo/database/models/agent-approvals";
import { agentTable } from "@repo/database/schemas/agent";
import { agentApproval } from "@repo/database/schemas/agent-approval";
import { openPrivateTask, openRunningTurn, openTaskAgent } from "@repo/database/testing";
import { APPROVAL_ANSWER } from "@repo/features/agent-approval-wire";
import type { UnparsedWireValue } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import {
  IsolationTenants,
  isolationTenants,
  openCaller,
  restoreRows,
  storedRows,
} from "../../testing/isolation-tenants.js";

type Ask = readonly [resource: string, procedure: string, input: UnparsedWireValue];

const openPrivateSide = Effect.gen(function* () {
  const { one } = yield* IsolationTenants;
  const { userId, workspaceId, privateManagerId: id, now } = one;
  const db = yield* Database;
  const task = yield* openPrivateTask(userId, workspaceId, id, "Private work");
  const coderId = yield* openTaskAgent(userId, workspaceId, task.id);

  const [manager] = yield* db
    .select({ conversationId: agentTable.conversationId })
    .from(agentTable)
    .where(eq(agentTable.id, id));

  if (manager === undefined) return yield* Effect.die("the private Manager was not seeded");
  const turnId = yield* openRunningTurn({ userId, ...manager }, [{ member: userId }]);

  yield* recordApprovalAsked({
    ...manager,
    turnId,
    requestId: randomUUID(),
    toolUseId: randomUUID(),
    subagentId: null,
    toolName: "Bash",
    title: "Run a command",
    description: null,
    input: {},
    commandPrefix: null,
    at: now,
  });

  const [approval] = yield* db
    .select({ id: agentApproval.id })
    .from(agentApproval)
    .where(eq(agentApproval.agentId, id));

  if (approval === undefined) return yield* Effect.die("the approval was not written");

  return { id, taskId: task.id, coderId, approvalId: approval.id };
});

type PrivateSide = Effect.Success<typeof openPrivateSide>;

const asksOfLive = ({ id, taskId, coderId, approvalId }: PrivateSide): readonly Ask[] => {
  const params = { id };
  const address = "https://app.test";

  return [
    ["agents", "read", params],
    ["agents", "change", { params, body: { title: "Renamed" } }],
    ["agents", "change", { params, body: { archived: true } }],
    ["agents", "change", { params, body: { pinned: true } }],
    ["agents", "change", { params, body: { instructions: "Rewritten." } }],
    ["agents", "stop", params],
    ["agents", "delete", params],
    ["agents", "boot", params],
    ["agents", "turnChanges", { id, messageId: randomUUID() }],
    [
      "agents",
      "answerApproval",
      { params: { id, approval: approvalId }, body: { answer: APPROVAL_ANSWER.ALLOW } },
    ],
    ["agents", "sandboxResume", params],
    ["agents", "sandboxReset", params],
    ["agents", "terminals", params],
    ["agentBrowserTabs", "agentList", params],
    ["agentBrowserTabs", "agentOpen", { params, body: { address } }],
    ["agentBrowserTabs", "list", { id: taskId }],
    ["agentBrowserTabs", "open", { params: { id: taskId }, body: { agentId: coderId, address } }],
    ["agentPorts", "list", params],
    ["agentPorts", "shared", params],
    ["agentPorts", "share", { params, body: { port: 3000 } }],
    ["agentPorts", "unshare", params],
    ["agentFollowers", "list", params],
    ["agentFollowers", "follow", params],
    ["agentFollowers", "unfollow", params],
    ["agentFollowers", "setMachines", { params, body: { machines: true } }],
    ["agentViewers", "view", params],
    ["agentEnvironment", "list", params],
    [
      "agentEnvironment",
      "save",
      { params, body: { variables: [{ name: "TOKEN", value: "value" }], secret: true } },
    ],
    ["agentEnvironment", "delete", { id, name: "TOKEN" }],
  ];
};

const asksOfArchived = ({ id }: PrivateSide): readonly Ask[] => {
  const terminal = randomUUID();
  const action = randomUUID();

  return [
    ["agents", "openTerminal", { params: { id }, body: { title: "Shell" } }],
    ["agents", "renameTerminal", { params: { id, terminal }, body: { title: "Shell" } }],
    ["agents", "endTerminal", { id, terminal }],
    ["agents", "runAction", { id, action }],
    ["agents", "runActionOutput", { id, action }],
    ["agents", "stopRunAction", { id, action }],
  ];
};

const provesReach = (asks: readonly Ask[]) =>
  Effect.gen(function* () {
    const { one, two } = yield* IsolationTenants;
    const call = yield* openCaller;
    const standing = yield* storedRows;
    const teammate = { ...one, userId: one.teammateId };

    for (const [resource, procedure, input] of asks) {
      const name = `${resource}.${procedure} ${JSON.stringify(input)}`;

      for (const caller of [teammate, two]) {
        const { status } = yield* call(caller, [resource, procedure], input);
        expect({ name, status }).toEqual({ name, status: HOSTED_HTTP_STATUS.NOT_FOUND });
        expect(new Set(yield* storedRows), name).toEqual(new Set(standing));
      }

      const { status } = yield* call(one, [resource, procedure], input);
      expect(status, `${name} reaches its member`).not.toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
      expect(status, name).toBeLessThan(HOSTED_HTTP_STATUS.INTERNAL_ERROR);
      yield* restoreRows(standing);
    }
  });

vi.stubEnv("BETTER_AUTH_SECRET", "isolation-test-secret-with-enough-length");

it.layer(isolationTenants, { excludeTestServices: true })(
  "a private Manager and its tasks' agents",
  (it) => {
    it.effect("answer their members alone, never a teammate or another workspace", () =>
      Effect.gen(function* () {
        const side = yield* openPrivateSide;
        yield* provesReach(asksOfLive(side));

        const db = yield* Database;
        yield* db
          .update(agentTable)
          .set({ archivedAt: new Date(0) })
          .where(eq(agentTable.id, side.id));
        yield* provesReach(asksOfArchived(side));
      }),
    );
  },
);
