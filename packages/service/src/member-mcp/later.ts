import { type MemberDatabase, memberDb } from "@repo/database/core/scoped-db";
import {
  LATER_FILTER,
  type LaterFilter,
  laterFilterOf,
  laterList,
  laterShown,
} from "@repo/features/later-model";
import { LATER_SUBJECT, type LaterRow, type LaterSubject } from "@repo/features/later-wire";
import { MEMBER_MCP_TOOL } from "@repo/features/member-mcp-tool";
import { Clock, Effect, Option } from "effect";
import { agentToolRejected } from "../agents/agent-tools.js";
import { ACTION_RESULT_STATUS, HOSTED_API_ERROR, type WireRecord } from "../core.js";
import type { HostedRefusal } from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import { changeLater, laterRowOf, putLater, removeLater } from "../later/later-writes.js";
import { laterServed } from "../live/reads/later.js";

const MEMBER_LATER_REFUSAL = {
  PLACE:
    "Not done: name the message's threadId for a message of an inbox thread, or its agentId " +
    "for a message of a Manager's chat, and not both.",
  NO_MESSAGE: `Not done: the member reaches no such message; ${MEMBER_MCP_TOOL.READ_INBOX} names each message of a thread by its id.`,
  UNWRITTEN: "Not done: it could not be written just now; try again in a moment.",
  UNREAD: "Not read: the member's Later list could not be read just now; try again in a moment.",
  PAST: "Not set: that time is not after now; name a time to come, or null to end the reminder.",
} as const;

interface MemberLaterMessage {
  readonly messageId: string;
  readonly threadId?: string;
  readonly agentId?: string;
}

function subjectOf({ messageId, threadId, agentId }: MemberLaterMessage): LaterSubject | undefined {
  if (threadId !== undefined && agentId === undefined) {
    return { kind: LATER_SUBJECT.MESSAGE, itemId: threadId, messageId };
  }

  if (agentId !== undefined && threadId === undefined) {
    return { kind: LATER_SUBJECT.MESSAGE, agentId, chatId: messageId };
  }

  return undefined;
}

function instantOf(at: number | null): string | null {
  return at === null ? null : new Date(at).toISOString();
}

function subjectLineOf(subject: LaterRow["subject"]): WireRecord {
  if (subject.kind !== LATER_SUBJECT.MESSAGE) return { kind: subject.kind };

  return {
    kind: subject.kind,
    messageId: subject.chatId ?? subject.messageId,
    ...(subject.chatId === null ? { threadId: subject.itemId } : { agentId: subject.agentId }),
    taskId: subject.taskId,
    title: subject.title,
    from: subject.authorName,
    fromUserId: subject.authorUserId,
    text: subject.preview,
    sentAt: instantOf(subject.sentAt),
  };
}

function laterLineOf(row: LaterRow, now: number): WireRecord {
  return {
    id: row.id,
    standing: laterFilterOf(row, now),
    remindAt: instantOf(row.remindAt),
    savedAt: instantOf(row.savedAt),
    completedAt: instantOf(row.completedAt),
    subject: subjectLineOf(row.subject),
  };
}

function refusedAs(refusal: HostedRefusal): WireRecord {
  return agentToolRejected(
    refusal.error === HOSTED_API_ERROR.NOT_FOUND
      ? MEMBER_LATER_REFUSAL.NO_MESSAGE
      : MEMBER_LATER_REFUSAL.UNWRITTEN,
  );
}

function accepted(fields: WireRecord): WireRecord {
  return { status: ACTION_RESULT_STATUS.ACCEPTED, ...fields };
}

const putAsMember = (db: MemberDatabase, subject: LaterSubject, at: number | null, now: number) =>
  Effect.map(putLater(db, { subject, remindAt: at }), ({ item }) =>
    accepted({ item: laterLineOf(item, now) }),
  );

export function remindMessageAsMember(
  userId: string,
  asked: MemberLaterMessage & { readonly at: number | null },
) {
  return Effect.gen(function* () {
    const db = yield* memberDb(userId);
    const subject = subjectOf(asked);

    if (subject === undefined) return agentToolRejected(MEMBER_LATER_REFUSAL.PLACE);
    const now = yield* Clock.currentTimeMillis;

    if (asked.at !== null && asked.at <= now) return agentToolRejected(MEMBER_LATER_REFUSAL.PAST);

    if (asked.at === null) {
      const standing = yield* laterRowOf(db, subject);

      if (Option.isSome(standing)) {
        const { item } = yield* changeLater(db, standing.value.id, { remindAt: null });

        return accepted({ item: laterLineOf(item, now) });
      }
    }

    return yield* putAsMember(db, subject, asked.at, now);
  }).pipe(Effect.catch((refusal) => Effect.succeed(refusedAs(refusal))));
}

export function saveMessageAsMember(
  userId: string,
  asked: MemberLaterMessage & { readonly saved: boolean },
) {
  return Effect.gen(function* () {
    const db = yield* memberDb(userId);
    const subject = subjectOf(asked);

    if (subject === undefined) return agentToolRejected(MEMBER_LATER_REFUSAL.PLACE);
    const now = yield* Clock.currentTimeMillis;
    const standing = yield* laterRowOf(db, subject);

    if (asked.saved) {
      if (Option.isSome(standing)) return accepted({ item: laterLineOf(standing.value, now) });

      return yield* putAsMember(db, subject, null, now);
    }

    if (Option.isSome(standing)) yield* removeLater(db, standing.value.id);

    return accepted({ messageId: asked.messageId, saved: false });
  }).pipe(Effect.catch((refusal) => Effect.succeed(refusedAs(refusal))));
}

export function listLaterAsMember(userId: string, filter: LaterFilter | undefined) {
  return Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const { items: rows } = yield* laterServed.read({ userId, input: undefined });
    const { counts } = laterList(rows, LATER_FILTER.OVERDUE, now);

    return {
      items: laterShown(rows, filter, now).map((row) => laterLineOf(row, now)),
      counts,
    } satisfies WireRecord;
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(agentToolRejected(MEMBER_LATER_REFUSAL.UNREAD))),
  );
}
