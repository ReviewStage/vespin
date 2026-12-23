import { Schema } from "effect";
import type { AgentAttachment } from "./agent-wire.js";
import { type ComposerDraftClear, composerDraftClearSchema } from "./composer-draft-clear.js";
import { failureFactsSchema } from "./failure-facts.js";
import { inboxRowOf } from "./inbox-digest.js";
import { answeredDraft, EMPTY_INBOX_DRAFT, type InboxDraft } from "./inbox-draft.js";
import { awaitsNod, knownAsk } from "./inbox-list-model.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  type InboxAnswers,
  type InboxItem,
  type InboxMessage,
  inboxAnswersSchema,
  openAskOf,
} from "./inbox-wire.js";
import { type InboxReader, inboxSendingFiles } from "./inbox-writes.js";
import { FAILURE_CONDITION } from "./shown-failure.js";

export const UNHEARD_UNDELIVERED = "";

export const BEHIND_UNDELIVERED = "Not sent, because the reply before it did not go.";

export const UNDELIVERED_FILES_LOST =
  "Its files didn't survive a relaunch. Edit to attach them again, then send it.";

export const UNDELIVERED_WORDS = {
  NOT_DELIVERED: "Not delivered",
  EDIT: "Edit",
  DELETE: "Delete",
  NEW_THREAD: "New thread",
} as const;

const undeliveredFailureSchema = Schema.Struct({
  failure: Schema.String,
  cause: Schema.optionalKey(failureFactsSchema),
});

export type UndeliveredFailure = typeof undeliveredFailureSchema.Type;

export interface UndeliveredReply {
  readonly key: string;
  readonly taskId: string | null;
  readonly itemId: string;
  readonly text: string;
  readonly attachments: readonly AgentAttachment[];
  readonly files: number;
  readonly answers?: InboxAnswers | undefined;
  readonly revision?: number | undefined;
  readonly at: number;
  readonly why: string;
  readonly failed?: UndeliveredFailure | undefined;
  readonly startsThread?: true | undefined;
  readonly clearsDraft?: ComposerDraftClear | undefined;
}

export const keptUndeliveredSchema = Schema.Struct({
  key: Schema.String,
  taskId: Schema.NullOr(Schema.String),
  itemId: Schema.String,
  text: Schema.String,
  files: Schema.optionalKey(Schema.Number),
  answers: Schema.optionalKey(inboxAnswersSchema),
  revision: Schema.optionalKey(Schema.Number),
  at: Schema.Number,
  why: Schema.String,
  failed: Schema.optionalKey(undeliveredFailureSchema),
  startsThread: Schema.optionalKey(Schema.Literal(true)),
  clearsDraft: Schema.optionalKey(composerDraftClearSchema),
});

export type KeptUndelivered = typeof keptUndeliveredSchema.Type;

export function keptUndelivered({
  attachments: _attached,
  files,
  answers,
  revision,
  failed,
  startsThread,
  clearsDraft,
  ...rest
}: UndeliveredReply): KeptUndelivered {
  return {
    ...rest,
    ...(files === 0 ? undefined : { files }),
    ...(answers === undefined ? undefined : { answers }),
    ...(revision === undefined ? undefined : { revision }),
    ...(failed === undefined ? undefined : { failed }),
    ...(startsThread === undefined ? undefined : { startsThread }),
    ...(clearsDraft === undefined ? undefined : { clearsDraft }),
  };
}

export function undeliveredFromKept({ files, ...kept }: KeptUndelivered): UndeliveredReply {
  return { ...kept, files: files ?? 0, attachments: [] };
}

export function withUndeliveredFiles(
  reply: UndeliveredReply,
  files: readonly AgentAttachment[],
): UndeliveredReply {
  if (files.length === 0 || reply.attachments.length > 0) return reply;

  return {
    ...reply,
    attachments: files,
    files: Math.max(reply.files, files.length),
  };
}

export function undeliveredCause(
  reply: Pick<UndeliveredReply, "failed">,
): UndeliveredFailure | typeof FAILURE_CONDITION.NOT_KEPT {
  return reply.failed ?? FAILURE_CONDITION.NOT_KEPT;
}

export function filesLost(reply: Pick<UndeliveredReply, "attachments" | "files">): boolean {
  return reply.attachments.length < reply.files;
}

const NO_UNDELIVERED: readonly UndeliveredReply[] = [];

export function undeliveredOn(
  all: readonly UndeliveredReply[],
  itemId: string,
  sent: (key: string) => boolean,
): readonly UndeliveredReply[] {
  const on = all.filter((reply) => reply.itemId === itemId && !sent(reply.key));

  return on.length === 0 ? NO_UNDELIVERED : on;
}

function threadHoldsKey(thread: readonly InboxMessage[] | undefined, key: string): boolean {
  return (thread ?? []).some((message) => message.clientKey === key);
}

export function undeliveredHoldsWords(
  reply: Pick<UndeliveredReply, "text" | "attachments" | "files">,
): boolean {
  return reply.text.trim() !== "" || reply.files > 0 || reply.attachments.length > 0;
}

function undeliveredAnswerSettled(
  thread: readonly InboxMessage[] | undefined,
  reply: Pick<UndeliveredReply, "key" | "answers" | "text" | "attachments" | "files">,
): boolean {
  const askId = reply.answers?.ask;

  if (askId === undefined || undeliveredHoldsWords(reply)) return false;

  return (thread ?? []).some(
    (message) =>
      (message.id === askId && message.ask?.status === INBOX_ASK_STATUS.ANSWERED) ||
      (message.answers?.ask === askId && message.clientKey !== reply.key),
  );
}

export function undeliveredSettled(
  all: readonly UndeliveredReply[],
  items: readonly Pick<InboxItem, "id" | "thread">[],
): ReadonlySet<string> {
  const byId = new Map(items.map((item) => [item.id, item]));

  const went = (reply: UndeliveredReply) => {
    if (reply.startsThread === true) {
      return items.some((item) => threadHoldsKey(item.thread, reply.key));
    }

    const thread = byId.get(reply.itemId)?.thread;

    return threadHoldsKey(thread, reply.key) || undeliveredAnswerSettled(thread, reply);
  };

  return new Set(all.flatMap((reply) => (went(reply) ? [reply.key] : [])));
}

function askAnswered(thread: readonly InboxMessage[], answers: InboxAnswers) {
  const asking = openAskOf(thread);

  return asking !== undefined && asking.message.id === answers.ask && knownAsk(asking.ask)
    ? asking.ask
    : undefined;
}

export function undeliveredDraft(
  thread: readonly InboxMessage[],
  reply: Pick<UndeliveredReply, "text" | "attachments" | "answers">,
): InboxDraft {
  const { answers } = reply;
  const ask = answers === undefined ? undefined : askAnswered(thread, answers);

  const picks =
    ask === undefined || answers === undefined ? EMPTY_INBOX_DRAFT : answeredDraft(ask, answers);

  const press = ask?.type === INBOX_ASK.DO ? picks.press : undefined;

  return { ...picks, press, note: reply.text, attachments: reply.attachments };
}

export interface UndeliveredAnswers {
  readonly holdsAsk: boolean;
  readonly compact: readonly UndeliveredReply[];
}

export function undeliveredAnswers(
  thread: readonly InboxMessage[] | undefined,
  lines: readonly UndeliveredReply[],
): UndeliveredAnswers {
  const askId = openAskOf(thread ?? [])?.message.id;
  const holding = (line: UndeliveredReply) => askId !== undefined && line.answers?.ask === askId;

  return {
    holdsAsk: lines.some(holding),
    compact: lines.filter((line) => line.answers !== undefined && !holding(line)),
  };
}

export function withoutUndeliveredAnswers<Answered>(
  answered: ReadonlyMap<string, Answered>,
  lines: readonly Pick<UndeliveredReply, "key">[],
): ReadonlyMap<string, Answered> {
  if (lines.length === 0 || !lines.some((line) => answered.has(line.key))) return answered;

  const held = new Set(lines.map((line) => line.key));

  return new Map([...answered].filter(([id]) => !held.has(id)));
}

export function withUndelivered(
  item: InboxItem,
  lines: readonly UndeliveredReply[],
  reader: InboxReader | undefined,
): InboxItem {
  if (lines.length === 0) return item;

  const shown = lines.map(
    (reply): InboxMessage => ({
      id: reply.key,
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      ...(reader === undefined ? undefined : { member: reader }),
      text: reply.text,
      ...(reply.attachments.length === 0
        ? undefined
        : {
            files: inboxSendingFiles(reply.key, reply.attachments).map(
              ({ attachmentId, name, mediaType }) => ({ attachmentId, name, mediaType }),
            ),
          }),
      ...(reply.answers === undefined ? undefined : { answers: reply.answers }),
      clientKey: reply.key,
      createdAt: reply.at,
    }),
  );

  return { ...item, thread: [...(item.thread ?? []), ...shown] };
}

function holdsPicks(draft: InboxDraft): boolean {
  return (
    draft.choices.length > 0 ||
    draft.values.length > 0 ||
    (draft.steps ?? []).length > 0 ||
    draft.press !== undefined
  );
}

export function undeliveredTakenBack(now: InboxDraft, went: InboxDraft): InboxDraft {
  const empty = now.note.trim() === "" && now.attachments.length === 0 && !holdsPicks(now);

  if (empty) return went;

  return {
    ...(holdsPicks(now) ? now : went),
    note: [went.note, now.note].filter((words) => words.trim() !== "").join("\n"),
    attachments: [...went.attachments, ...now.attachments],
  };
}

export function sentReplyWords({
  text,
  attachments,
  answers,
  revision,
}: Pick<UndeliveredReply, "text" | "attachments" | "answers" | "revision">): string {
  return JSON.stringify([
    text,
    attachments.map(({ name, mediaType, data }) => [name, mediaType, data]),
    answers,
    revision,
  ]);
}

export function undeliveredRetryRevision(
  item: InboxItem,
  reply: Pick<UndeliveredReply, "revision">,
): number | undefined {
  return reply.revision ?? (awaitsNod(inboxRowOf(item)) ? item.revision : undefined);
}
