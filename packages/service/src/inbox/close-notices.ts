import { type MemberDatabase, memberDb } from "@repo/database/core/scoped-db";
import { type StoreWriter, storeWriter } from "@repo/database/models/writer";
import type { AgentAttachment } from "@repo/features/agent-wire";
import { chatClosedMessage, type InboxItem, inboxClosedMessage } from "@repo/features/inbox-wire";
import { THREAD_LINE_EVENT } from "@repo/wire";
import { Data, Effect, Option } from "effect";
import { FORK_KEY } from "../agents/coder-host/fork-key.js";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { steerAgent } from "../agents/coder-host/steer.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { memberSenderOf } from "../auth/caller-connection.js";
import { reconsiderRunArchive } from "../automations/run-archive.js";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckHandler,
  type DueCheckServices,
} from "../due-checks/due-check-handler.js";
import { HOSTED_REFUSAL, type HostedRefusal } from "../http/http-effect.js";
import {
  claimedCloseNotice,
  closeNoticeTold,
  overdueCloseNotices,
  readInboxItem,
} from "./inbox-store.js";
import { agentHearing, heardAs, retiredRefusal, threadLine } from "./member-answer.js";

export const closeHandedOver = /* @__PURE__ */ Effect.fnUntraced(
  function* (
    writer: Effect.Effect<StoreWriter>,
    db: MemberDatabase,
    item: InboxItem,
    close: {
      readonly text: string;
      readonly files: readonly AgentAttachment[];
      readonly clientKey: string;
      readonly inThread: boolean;
    },
  ) {
    const { text, files, clientKey, inThread } = close;
    const agent = yield* agentHearing(db.userId, item.agentId);

    if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_RETIRED);
    const agentSessions = yield* routedSessions(db.userId);

    const heard = yield* heardAs(
      db.userId,
      agent.value,
      { text: inboxClosedMessage(item, text), clientKey },
      inThread ? { item, note: text, said: chatClosedMessage(item, text) } : undefined,
    );

    yield* steerAgent(agentSessions, writer, db.userId, agent.value, {
      ...heard,
      attachments: files,
      clientKey,
      sender: yield* memberSenderOf(db.userId),
      metadata: threadLine(THREAD_LINE_EVENT.CLOSE, item.id),
      forkKey: heard.chat === undefined ? FORK_KEY.inboxItem(item.id) : FORK_KEY.thread(heard.chat),
    });
  },
  Effect.catchIf(retiredRefusal, () => Effect.void),
);

class CloseNoticeUnsent extends Data.TaggedError("CloseNoticeUnsent")<{
  readonly reason: { readonly _tag: string };
}> {}

const PASSING_REFUSALS: ReadonlySet<HostedRefusal["error"]> = new Set([
  HOSTED_REFUSAL.UNAVAILABLE.error,
  HOSTED_REFUSAL.UPSTREAM_ERROR.error,
]);

const noticeRefused = (refusal: HostedRefusal) =>
  PASSING_REFUSALS.has(refusal.error)
    ? Effect.fail(new CloseNoticeUnsent({ reason: { _tag: refusal.error.replaceAll("-", "_") } }))
    : Effect.logWarning(`a resolved item's agent could not be told: ${refusal.error}`);

const closeTold = (
  itemId: string,
  closedBy: string,
): Effect.Effect<void, unknown, DueCheckServices> =>
  Effect.gen(function* () {
    const db = yield* memberDb(closedBy);
    const stored = yield* readInboxItem(db, itemId);

    if (Option.isNone(stored) || stored.value.answerKey === null) return;
    const { item, answerKey } = stored.value;

    yield* closeHandedOver(storeWriter({ tools: CODER_TOOL_SET }), db, item, {
      text: "",
      files: [],
      clientKey: answerKey,
      inThread: (item.thread ?? []).some((message) => message.clientKey === answerKey),
    }).pipe(Effect.catch(noticeRefused));
  });

export const inboxCloseNoticeDueCheck: DueCheckHandler = {
  handle: (itemId, dueAt) =>
    Effect.gen(function* () {
      const claimed = yield* claimedCloseNotice(itemId, dueAt);

      if (Option.isNone(claimed)) return DUE_CHECK_SETTLED;
      const { agentId, closedBy } = claimed.value;

      if (closedBy !== null) yield* closeTold(itemId, closedBy);
      yield* closeNoticeTold(itemId, dueAt);
      yield* reconsiderRunArchive(agentId);

      return DUE_CHECK_ACTED;
    }),
  overdue: (now, graceMs, limit) => overdueCloseNotices(now - graceMs, limit),
};
