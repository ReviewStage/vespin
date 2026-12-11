import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import { linkOrigins, recordOrigin } from "@repo/database/models/origins";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import { turns } from "@repo/database/schemas/storage";
import {
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openManagerAgent,
  openRunningTurn,
  openWorkspace,
  takeChatLine,
  takeRelayedLine,
} from "@repo/database/testing";
import { TURN_STATUS } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option, Result } from "effect";
import { expect } from "vitest";
import { carriedChatIds, causeCarriedBy, causeOfCall } from "./from-message.js";

const BIRTH = "a1a1a1a1";
const FOLLOW_UP = "b2b2b2b2";

it.layer(getTestDB())("the message a steered worker's new work came from", (it) => {
  it.effect(
    "a worker's work is credited to the message its latest turn carried, even once that turn settled, and to its birth message when the turn carried none",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const workerId = yield* openAgentOnOwnTask(owner, workspaceId);

        const worker = Option.getOrThrow(yield* readAgent(owner, workerId));
        const target = { userId: worker.userId, conversationId: worker.conversationId };

        const originOf = (chatId: string) =>
          Effect.gen(function* () {
            yield* takeChatLine(manager, { member: owner, chatId, turnId: null });

            return yield* recordOrigin({
              source: { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: manager.id, chatId },
              requesterUserId: owner,
            });
          });

        const birth = yield* originOf(BIRTH);
        const followUp = yield* originOf(FOLLOW_UP);

        yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: worker.id }, [
          { originId: birth, how: ORIGIN_LINK_HOW.INHERITED },
        ]);

        const credited = Effect.gen(function* () {
          const carried = carriedChatIds(yield* causeCarriedBy(worker));
          const called = Result.getOrThrow(yield* causeOfCall(worker, undefined));

          return [carried, carriedChatIds(called)];
        });

        yield* openRunningTurn(target, []);
        const born = yield* credited;

        const steered = yield* openRunningTurn(target, []);
        yield* takeRelayedLine(target, {
          sender: manager.id,
          turnId: steered,
          origins: [followUp],
        });
        const whileSteered = yield* credited;

        yield* Database.use((db) =>
          db.update(turns).set({ status: TURN_STATUS.SETTLED }).where(eq(turns.id, steered)),
        );
        const afterSteered = yield* credited;

        yield* openRunningTurn(target, []);
        const unsteered = yield* credited;

        expect([born, whileSteered, afterSteered, unsteered]).toEqual([
          [[BIRTH], [BIRTH]],
          [[FOLLOW_UP], [FOLLOW_UP]],
          [[FOLLOW_UP], [FOLLOW_UP]],
          [[BIRTH], [BIRTH]],
        ]);
      }),
  );
});
