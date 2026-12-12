import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import { ensureChiefOfStaff } from "@repo/database/models/chief-of-staff";
import { currentInboxRanking } from "@repo/database/models/inbox-rankings";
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
import { INBOX_PRIORITY_TIER, INBOX_STATUS } from "@repo/features/inbox-wire";
import { ACTION_RESULT_STATUS, isRecord, type WireRecord } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { AGENT_CALLER, type AgentReadCall } from "../agent-tools.js";
import { runListOpenAsks, runRankInbox } from "./inbox-rank-tools.js";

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

const openChief = (userId: string, workspaceId: string) =>
  Effect.gen(function* () {
    const made = yield* ensureChiefOfStaff({ userId, workspaceId }, CHOICE);
    const agentId = Option.getOrThrow(made);

    return { agentId, call: yield* callAs(userId, agentId) };
  });

const openMember = Effect.gen(function* () {
  const userId = yield* openAccount;
  const workspaceId = yield* openWorkspace(userId);
  const chief = yield* openChief(userId, workspaceId);
  const { id: askerId } = yield* openManagerAgent(userId, workspaceId);

  return { userId, workspaceId, chief, askerId };
});

const listedIds = (answer: WireRecord) =>
  Array.isArray(answer.items)
    ? answer.items.map((item) => (isRecord(item) ? item.itemId : undefined))
    : undefined;

const rankedIds = (userId: string, agentId: string) =>
  Effect.map(currentInboxRanking(userId, agentId), (ranking) =>
    Option.map(ranking, ({ ranks }) => ranks.map((rank) => rank.itemId)),
  );

it.layer(getTestDB())("a Chief of Staff's Inbox ranking tools", (it) => {
  it.effect(
    "list and rank only its member's open items in its own workspace, saying which ids they dropped",
    () =>
      Effect.gen(function* () {
        const member = yield* openMember;
        const { userId, workspaceId, chief, askerId } = member;
        const first = yield* openInboxItem(userId, workspaceId, null, askerId, true);
        const second = yield* openInboxItem(userId, workspaceId, null, askerId, true);
        const notice = yield* openInboxItem(userId, workspaceId, null, askerId, false);
        const closed = yield* openInboxItem(userId, workspaceId, null, askerId, true);

        yield* Database.use((db) =>
          db.update(inboxItem).set({ status: INBOX_STATUS.CLOSED }).where(eq(inboxItem.id, closed)),
        );

        const elsewhere = yield* openWorkspace(userId);
        const { id: elsewhereAsker } = yield* openManagerAgent(userId, elsewhere);
        const otherWorkspace = yield* openInboxItem(userId, elsewhere, null, elsewhereAsker, true);
        const stranger = yield* openMember;

        const strangers = yield* openInboxItem(
          stranger.userId,
          stranger.workspaceId,
          null,
          stranger.askerId,
          true,
        );

        const listed = yield* runListOpenAsks(chief.call, {});

        expect(listed.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
        expect(listedIds(listed)?.toSorted()).toEqual([first, second].toSorted());
        expect(
          Array.isArray(listed.items) && isRecord(listed.items[0])
            ? listed.items[0].ask
            : undefined,
        ).toEqual({
          type: "decide",
          options: ["Approve", "Decline"],
        });

        const ranked = yield* runRankInbox(chief.call, {
          items: [
            { itemId: second, tier: INBOX_PRIORITY_TIER.NOW, reason: "Unblocks release" },
            { itemId: notice, tier: INBOX_PRIORITY_TIER.NOW, reason: "Plain notice" },
            { itemId: closed, tier: INBOX_PRIORITY_TIER.NOW, reason: "Already closed" },
            { itemId: otherWorkspace, tier: INBOX_PRIORITY_TIER.NEXT, reason: "Elsewhere" },
            { itemId: strangers, tier: INBOX_PRIORITY_TIER.NEXT, reason: "Not theirs" },
            { itemId: second, tier: INBOX_PRIORITY_TIER.LATER, reason: "Ranked twice" },
          ],
        });

        expect(ranked).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          ranked: 1,
          dropped: [
            { itemId: notice },
            { itemId: closed },
            { itemId: otherWorkspace },
            { itemId: strangers },
            { itemId: second },
          ],
          unranked: [first],
        });
        expect(yield* rankedIds(userId, chief.agentId)).toEqual(Option.some([second]));
        expect(yield* rankedIds(stranger.userId, chief.agentId)).toEqual(Option.none());
      }),
  );

  it.effect(
    "never rank another member's Inbox, nor run for an agent that is not a Chief of Staff",
    () =>
      Effect.gen(function* () {
        const member = yield* openMember;
        const stranger = yield* openMember;

        const item = yield* openInboxItem(
          member.userId,
          member.workspaceId,
          null,
          member.askerId,
          true,
        );

        const asked = {
          items: [{ itemId: item, tier: INBOX_PRIORITY_TIER.NOW, reason: "Unblocks release" }],
        };

        expect(listedIds(yield* runListOpenAsks(stranger.chief.call, {}))).toEqual([]);
        expect(yield* runRankInbox(stranger.chief.call, asked)).toMatchObject({
          status: ACTION_RESULT_STATUS.REJECTED,
          dropped: [{ itemId: item }],
        });
        expect(yield* rankedIds(stranger.userId, stranger.chief.agentId)).toEqual(Option.none());

        const manager = yield* callAs(member.userId, member.askerId);

        expect((yield* runListOpenAsks(manager, {})).status).toBe(ACTION_RESULT_STATUS.REJECTED);
        expect((yield* runRankInbox(manager, asked)).status).toBe(ACTION_RESULT_STATUS.REJECTED);
        expect(yield* rankedIds(member.userId, member.askerId)).toEqual(Option.none());
      }),
  );

  it.effect("refuse a tier outside now, next, and later, and a reason past its bound", () =>
    Effect.gen(function* () {
      const { userId, workspaceId, chief, askerId } = yield* openMember;
      const item = yield* openInboxItem(userId, workspaceId, null, askerId, true);

      for (const rank of [
        { itemId: item, tier: "urgent", reason: "Unblocks release" },
        { itemId: item, tier: INBOX_PRIORITY_TIER.NOW, reason: "x".repeat(49) },
      ]) {
        expect((yield* runRankInbox(chief.call, { items: [rank] })).status).toBe(
          ACTION_RESULT_STATUS.REJECTED,
        );
      }

      expect(yield* rankedIds(userId, chief.agentId)).toEqual(Option.none());
    }),
  );
});
