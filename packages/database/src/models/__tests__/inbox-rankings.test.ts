import { expect, it } from "@effect/vitest";
import { INBOX_PRIORITY_TIER } from "@repo/features/inbox-wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { inboxItem } from "../../schemas/inbox.js";
import {
  getTestDB,
  openAccount,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { currentInboxRanking, keepInboxRanking } from "../inbox-rankings.js";

const openRanker = Effect.gen(function* () {
  const owner = yield* openAccount;
  const other = yield* openAccount;
  const workspaceId = yield* openWorkspace(owner);
  const { id: agentId } = yield* openManagerAgent(owner, workspaceId);
  const first = yield* openInboxItem(owner, workspaceId, null, agentId, true);
  const second = yield* openInboxItem(owner, workspaceId, null, agentId, true);

  return { owner, other, agentId, first, second };
});

const itemsOf = (ranking: Option.Option<{ readonly ranks: readonly { itemId: string }[] }>) =>
  Option.match(ranking, {
    onNone: () => undefined,
    onSome: ({ ranks }) => ranks.map((rank) => rank.itemId),
  });

it.layer(getTestDB())("a member's Inbox ranking", (it) => {
  it.effect("is the newest one their Chief of Staff kept, in the order it gave", () =>
    Effect.gen(function* () {
      const { owner, agentId, first, second } = yield* openRanker;

      yield* keepInboxRanking(owner, agentId, [
        { itemId: first, tier: INBOX_PRIORITY_TIER.NOW, reason: "Unblocks release" },
        { itemId: second, tier: INBOX_PRIORITY_TIER.LATER, reason: "Can wait" },
      ]);
      yield* TestClock.adjust("1 minute");

      const kept = yield* keepInboxRanking(owner, agentId, [
        {
          itemId: second,
          tier: INBOX_PRIORITY_TIER.NOW,
          reason: "Blocks two agents",
          why: "Both agents on the release wait on this answer.",
          bundle: "release",
        },
        { itemId: first, tier: INBOX_PRIORITY_TIER.NEXT, reason: "Unblocks release" },
      ]);

      expect(yield* currentInboxRanking(owner, agentId)).toEqual(
        Option.some({
          rankingId: kept.rankingId,
          rankedAt: kept.rankedAt,
          ranks: [
            {
              itemId: second,
              position: 0,
              tier: INBOX_PRIORITY_TIER.NOW,
              reason: "Blocks two agents",
              why: "Both agents on the release wait on this answer.",
              bundle: "release",
            },
            {
              itemId: first,
              position: 1,
              tier: INBOX_PRIORITY_TIER.NEXT,
              reason: "Unblocks release",
            },
          ],
        }),
      );
    }),
  );

  it.effect("is never read by another member", () =>
    Effect.gen(function* () {
      const { owner, other, agentId, first } = yield* openRanker;

      yield* keepInboxRanking(owner, agentId, [
        { itemId: first, tier: INBOX_PRIORITY_TIER.NOW, reason: "Unblocks release" },
      ]);

      expect(yield* currentInboxRanking(other, agentId)).toEqual(Option.none());
    }),
  );

  it.effect("drops an item once the item is deleted", () =>
    Effect.gen(function* () {
      const { owner, agentId, first, second } = yield* openRanker;

      yield* keepInboxRanking(owner, agentId, [
        { itemId: first, tier: INBOX_PRIORITY_TIER.NOW, reason: "Unblocks release" },
        { itemId: second, tier: INBOX_PRIORITY_TIER.NEXT, reason: "Can wait" },
      ]);
      yield* Database.use((db) => db.delete(inboxItem).where(eq(inboxItem.id, first)));

      expect(itemsOf(yield* currentInboxRanking(owner, agentId))).toEqual([second]);
    }),
  );
});
