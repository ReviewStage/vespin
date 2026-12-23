import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import { ensureChiefOfStaff } from "@repo/database/models/chief-of-staff";
import { closedItem } from "@repo/database/models/inbox-lifecycle";
import { inboxItem } from "@repo/database/schemas/inbox";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  openAccount,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
} from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { ACTION_RESULT_STATUS, isRecord, isWireArray, type WireRecord } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { AGENT_CALLER, type AgentReadCall } from "../agent-tools.js";
import { runListOpenAsks } from "./open-asks-tool.js";

const CHOICE = {
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
};

const callAs = (userId: string, agentId: string) =>
  Effect.map(
    readAgent(userId, agentId),
    (agent): AgentReadCall => ({
      caller: { kind: AGENT_CALLER.AGENT, agent: Option.getOrThrow(agent) },
    }),
  );

const openMember = Effect.gen(function* () {
  const userId = yield* openAccount;
  const workspaceId = yield* openWorkspace(userId);
  const chiefId = Option.getOrThrow(yield* ensureChiefOfStaff({ userId, workspaceId }, CHOICE));
  const chief = yield* callAs(userId, chiefId);
  const { id: askerId } = yield* openManagerAgent(userId, workspaceId);

  return { userId, workspaceId, chief, askerId };
});

const listedIds = (answer: WireRecord) =>
  isWireArray(answer.items)
    ? answer.items.map((item) => (isRecord(item) ? item.itemId : undefined))
    : undefined;

it.layer(getTestDB())("a Chief of Staff's open asks tool", (it) => {
  it.effect("lists only its member's open asks in its own workspace", () =>
    Effect.gen(function* () {
      const { userId, workspaceId, chief, askerId } = yield* openMember;
      const first = yield* openInboxItem(userId, workspaceId, null, askerId, true);
      const second = yield* openInboxItem(userId, workspaceId, null, askerId, true);
      yield* openInboxItem(userId, workspaceId, null, askerId, false);
      const closed = yield* openInboxItem(userId, workspaceId, null, askerId, true);

      yield* Database.use((db) =>
        db
          .update(inboxItem)
          .set(closedItem({ by: userId, key: randomUUID(), at: new Date() }))
          .where(eq(inboxItem.id, closed)),
      );

      const elsewhere = yield* openWorkspace(userId);
      const { id: elsewhereAsker } = yield* openManagerAgent(userId, elsewhere);
      yield* openInboxItem(userId, elsewhere, null, elsewhereAsker, true);
      const stranger = yield* openMember;

      const listed = yield* runListOpenAsks(chief, {});

      expect(listed.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
      expect(listedIds(listed)?.toSorted()).toEqual([first, second].toSorted());
      expect(
        isWireArray(listed.items) && isRecord(listed.items[0]) ? listed.items[0].ask : undefined,
      ).toEqual({ type: "decide", options: ["Approve", "Decline"] });
      expect(listedIds(yield* runListOpenAsks(stranger.chief, {}))).toEqual([]);
    }),
  );

  it.effect("refuses an agent that is not a Chief of Staff", () =>
    Effect.gen(function* () {
      const { userId, askerId } = yield* openMember;
      const manager = yield* callAs(userId, askerId);

      expect((yield* runListOpenAsks(manager, {})).status).toBe(ACTION_RESULT_STATUS.REJECTED);
    }),
  );
});
