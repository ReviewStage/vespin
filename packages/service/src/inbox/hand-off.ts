import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import { chiefOfStaffOf } from "@repo/database/models/chief-of-staff";
import type { StoreWriter } from "@repo/database/models/writer";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  INBOX_SETTLED_REASON,
  INBOX_STATUS,
  type InboxItem,
  inboxWaitsOn,
  openAskOf,
} from "@repo/features/inbox-wire";
import { agentName } from "@repo/features/model-label";
import { cutLine } from "@repo/features/plain-words";
import { Effect, Option } from "effect";
import { FORK_KEY } from "../agents/coder-host/fork-key.js";
import { steerMemberWords } from "../agents/coder-host/steer.js";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../http/http-effect.js";
import {
  handOffInboxItem,
  type InboxItemWritten,
  readInboxItem,
  readInboxItemHome,
  type StoredInboxItem,
  withdrawInboxHandOff,
} from "./inbox-store.js";
import { settledForAgent, undeliveredUndone, waiterRefreshedAround } from "./member-answer.js";

const HAND_OFF_ASK_CHARS = 600;

function handOffMessage(
  item: Pick<InboxItem, "id" | "title" | "agentId" | "thread">,
  agent: string,
): string {
  const title = item.title.replace(/\s+/gu, " ").trim();
  const asking = openAskOf(item.thread ?? []);

  return [
    `I'm handing you "${title}" from my Inbox, from ${agent} (agentId ${item.agentId}, threadId ${item.id}). It's closed for me as With Chief of Staff.`,
    ...(asking === undefined
      ? []
      : [`Its open ask: ${cutLine(asking.message.text.trim(), HAND_OFF_ASK_CHARS)}`]),
    `Follow up with ${agent} (\`${AGENT_TOOL.MESSAGE_AGENT}\`) and see it through. If you still need me, ask me in a thread of your own.`,
  ].join("\n\n");
}

function handedOffUnder(standing: StoredInboxItem, clientKey: string): boolean {
  return (
    standing.answerKey === clientKey &&
    standing.item.status === INBOX_STATUS.CLOSED &&
    standing.item.closedReason === INBOX_SETTLED_REASON.WITH_CHIEF_OF_STAFF
  );
}

export const handOffAsMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  writer: Effect.Effect<StoreWriter>,
  db: MemberDatabase,
  itemId: string,
  asked: { readonly revision: number; readonly clientKey: string },
) {
  const { revision, clientKey } = asked;
  const stored = yield* hostedStoreOrUnavailable(readInboxItem(db, itemId));
  const home = yield* hostedStoreOrUnavailable(readInboxItemHome(db, itemId));

  if (Option.isNone(stored) || Option.isNone(home)) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  const before = stored.value.item;

  if (inboxWaitsOn(before)?.userId !== db.userId) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }

  const chiefId = yield* hostedStoreOrUnavailable(
    chiefOfStaffOf({ userId: db.userId, workspaceId: home.value.workspaceId }),
  );

  const chief = Option.isNone(chiefId)
    ? Option.none()
    : yield* hostedStoreOrUnavailable(readVisibleAgent(db.userId, chiefId.value));

  if (Option.isNone(chief)) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);
  const retried = handedOffUnder(stored.value, clientKey);

  const written: InboxItemWritten | undefined = retried
    ? before
    : before.status !== INBOX_STATUS.OPEN || before.revision !== revision
      ? undefined
      : Option.getOrUndefined(
          yield* hostedStoreOrUnavailable(
            waiterRefreshedAround(itemId, handOffInboxItem(db, itemId, revision, clientKey)),
          ),
        );

  if (written === undefined) {
    const now = yield* hostedStoreOrUnavailable(readInboxItem(db, itemId));

    if (Option.isNone(now)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return { item: now.value.item, taken: handedOffUnder(now.value, clientKey) };
  }

  const { txid, ...taken } = written;
  const writtenIn = txid === undefined ? {} : { txid };
  const asker = yield* hostedStoreOrUnavailable(readVisibleAgent(db.userId, before.agentId));
  const askerName = Option.match(asker, { onNone: () => "its agent", onSome: agentName });

  yield* steerMemberWords(writer, db.userId, chief.value, {
    text: handOffMessage(before, askerName),
    clientKey,
    forkKey: FORK_KEY.inboxItem(itemId),
  }).pipe(
    Effect.onError(() =>
      retried
        ? Effect.void
        : undeliveredUndone(itemId, withdrawInboxHandOff(db, itemId, clientKey)),
    ),
  );

  yield* settledForAgent(taken.agentId, itemId);

  return { item: taken, taken: true, ...writtenIn };
});
