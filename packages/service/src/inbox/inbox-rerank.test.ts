import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import { ensureChiefOfStaff } from "@repo/database/models/chief-of-staff";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import { keepInboxRanking } from "@repo/database/models/inbox-rankings";
import { messages } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  openAccount,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
} from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { INBOX_PRIORITY_TIER } from "@repo/features/inbox-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { DUE_CHECK_ACTED, DUE_CHECK_SETTLED } from "../due-checks/due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "../due-checks/due-check-handlers.js";
import { recordingHarness } from "../testing/native-harness-fake.js";
import { inboxRankedNow, inboxRerankArmed } from "./inbox-rerank.js";

const T0 = Date.UTC(2026, 11, 11, 15);

const MINUTE = 60_000;

const CHOICE = {
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
};

const withArmed = <A, E, R>(test: (armed: DueCheck[]) => Effect.Effect<A, E, R>) => {
  const armed: DueCheck[] = [];

  return test(armed).pipe(
    Effect.provideService(DueCheckListener, {
      heard: (check) => Effect.sync(() => void armed.push(check)),
    }),
    Effect.provide(Layer.mergeAll(noNetwork, memorySandbox().layer, recordingHarness().layer)),
  );
};

const openMember = Effect.gen(function* () {
  const userId = yield* openAccount;
  const workspaceId = yield* openWorkspace(userId);
  const chiefId = Option.getOrThrow(yield* ensureChiefOfStaff({ userId, workspaceId }, CHOICE));
  const { id: askerId } = yield* openManagerAgent(userId, workspaceId);

  return { userId, workspaceId, chiefId, askerId };
});

const rankChecks = (armed: readonly DueCheck[]) =>
  armed.filter((check) => check.kind === DUE_CHECK_KIND.INBOX_RANK);

const deliveredAt = (check: DueCheck | undefined, at: number | undefined) =>
  Effect.gen(function* () {
    if (check === undefined || at === undefined) return yield* Effect.die("no check was armed");
    yield* TestClock.setTime(at);

    return yield* DUE_CHECK_HANDLERS[check.kind].handle(check.id, check.dueAt);
  });

const toldOf = (userId: string, chiefId: string) =>
  Effect.gen(function* () {
    const chief = Option.getOrThrow(yield* readAgent(userId, chiefId));

    const rows = yield* Database.use((db) =>
      db
        .select({ parts: messages.parts })
        .from(messages)
        .where(eq(messages.conversationId, chief.conversationId)),
    );

    return rows.filter((row) => JSON.stringify(row.parts).includes("since your last ranking"))
      .length;
  });

it.layer(getTestDB())("a member's Inbox re-rank", (it) => {
  it.effect("coalesces every new ask in a 10-minute window into one check on the CoS", () =>
    withArmed((armed) =>
      Effect.gen(function* () {
        const { userId, workspaceId, chiefId } = yield* openMember;

        yield* TestClock.setTime(T0 + MINUTE);
        yield* inboxRerankArmed({ userId, workspaceId });
        yield* TestClock.setTime(T0 + 9 * MINUTE);
        yield* inboxRerankArmed({ userId, workspaceId });
        yield* TestClock.setTime(T0 + 10 * MINUTE);
        yield* inboxRerankArmed({ userId, workspaceId });

        expect(rankChecks(armed)).toEqual([
          { kind: DUE_CHECK_KIND.INBOX_RANK, id: chiefId, dueAt: T0 + 10 * MINUTE },
          { kind: DUE_CHECK_KIND.INBOX_RANK, id: chiefId, dueAt: T0 + 10 * MINUTE },
          { kind: DUE_CHECK_KIND.INBOX_RANK, id: chiefId, dueAt: T0 + 20 * MINUTE },
        ]);
      }),
    ),
  );

  it.effect("is armed on no one when the member has no Chief of Staff there", () =>
    withArmed((armed) =>
      Effect.gen(function* () {
        const { userId } = yield* openMember;
        const elsewhere = yield* openWorkspace(userId);

        yield* TestClock.setTime(T0);
        yield* inboxRerankArmed({ userId, workspaceId: elsewhere });

        expect(rankChecks(armed)).toEqual([]);
      }),
    ),
  );

  it.effect("asks the CoS to rank when an ask is unranked, and skips once it ranked", () =>
    withArmed((armed) =>
      Effect.gen(function* () {
        const { userId, workspaceId, chiefId, askerId } = yield* openMember;

        yield* TestClock.setTime(T0);
        const itemId = yield* openInboxItem(userId, workspaceId, null, askerId, true);
        yield* inboxRerankArmed({ userId, workspaceId });
        const [first] = rankChecks(armed);

        expect(yield* deliveredAt(first, first?.dueAt)).toEqual(DUE_CHECK_ACTED);
        expect(yield* toldOf(userId, chiefId)).toBe(1);

        yield* keepInboxRanking(userId, chiefId, [
          { itemId, tier: INBOX_PRIORITY_TIER.NOW, reason: "Unblocks release" },
        ]);
        yield* inboxRerankArmed({ userId, workspaceId });
        const [, second] = rankChecks(armed);

        expect(yield* deliveredAt(second, second?.dueAt)).toEqual(DUE_CHECK_SETTLED);
        expect(yield* toldOf(userId, chiefId)).toBe(1);

        yield* TestClock.setTime((second?.dueAt ?? T0) + MINUTE);
        yield* openInboxItem(userId, workspaceId, null, askerId, true);
        yield* inboxRerankArmed({ userId, workspaceId });
        const [, , third] = rankChecks(armed);

        expect(yield* deliveredAt(third, third?.dueAt)).toEqual(DUE_CHECK_ACTED);
        expect(yield* toldOf(userId, chiefId)).toBe(2);
      }),
    ),
  );

  it.effect("ranks now, past the window, only while an ask waits unranked", () =>
    withArmed((armed) =>
      Effect.gen(function* () {
        const { userId, workspaceId, chiefId, askerId } = yield* openMember;

        yield* TestClock.setTime(T0);
        expect(yield* inboxRankedNow({ userId, workspaceId })).toBe(false);

        yield* openInboxItem(userId, workspaceId, null, askerId, false);
        expect(yield* inboxRankedNow({ userId, workspaceId })).toBe(false);

        const itemId = yield* openInboxItem(userId, workspaceId, null, askerId, true);

        expect(yield* inboxRankedNow({ userId, workspaceId })).toBe(true);
        expect(yield* toldOf(userId, chiefId)).toBe(1);
        expect(rankChecks(armed)).toEqual([]);

        yield* keepInboxRanking(userId, chiefId, [
          { itemId, tier: INBOX_PRIORITY_TIER.NEXT, reason: "Can wait a day" },
        ]);

        expect(yield* inboxRankedNow({ userId, workspaceId })).toBe(false);
      }),
    ),
  );
});
