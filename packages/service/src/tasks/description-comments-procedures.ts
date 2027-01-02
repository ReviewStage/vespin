import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type MemberDatabase, memberDb } from "@repo/database/core/scoped-db";
import {
  DESCRIPTION_COMMENT_OUTCOME,
  type DescriptionCommentActionWrite,
  type DescriptionCommentOutcome,
} from "@repo/database/models/comment-thread-writes";
import {
  actOnCommentThread,
  type CommentThreadHome,
  readCommentThread,
  readCommentThreadHolder,
  readCommentThreadHome,
  withdrawCommentThreadAsk,
} from "@repo/database/models/comment-threads";
import {
  type DescriptionCommentSubject,
  descriptionCommentStamps,
  readDescriptionCommentThread,
  readDescriptionCommentThreads,
  readTaskMediaCommentCounts,
  withdrawDescriptionCommentAsk,
} from "@repo/database/models/description-comments";
import { readPictureChatThread } from "@repo/database/models/manager-chat-messages";
import { readCommentPicture } from "@repo/database/models/media-comments";
import { readPageById } from "@repo/database/models/task-pages";
import { readTaskHeader } from "@repo/database/models/task-store";
import { TOPIC } from "@repo/database/sync/notification";
import type { AgentAttachment } from "@repo/features/agent-wire";
import { hostedOperations } from "@repo/features/contract";
import { agentsInThread, agentsTold } from "@repo/features/description-comment-model";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENTS_CURSOR_START,
  type DescriptionCommentActionRequest,
  type DescriptionCommentAsked,
  type DescriptionCommentAskRequest,
  type DescriptionCommentStart,
  type DescriptionCommentsAnswer,
  type DescriptionCommentThread,
  type DescriptionCommentThreadAnswer,
} from "@repo/features/description-comment-wire";
import { askedInWords } from "@repo/features/mention-link";
import { COMMENT_LINE_BOUNDS } from "@repo/wire";
import { Effect, Option } from "effect";
import { CODER } from "../agents/coder-host/bounds.js";
import { reactionNamed } from "../agents/reaction-emoji.js";
import { recordServerEventIn, SERVER_EVENT } from "../events/server-events.js";
import { afterResponse } from "../http/after-response.js";
import { cursorOf, heldUntilMoved } from "../http/held-read.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  pathUuid,
  type UserIdResolver,
} from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import {
  askableAgent,
  type CommentRecipient,
  commentAskMessage,
  handCommentAskOver,
  reviewAskMessage,
} from "./comment-ask.js";
import { heldEntriesOf, memberCommentFiles } from "./comment-files.js";
import {
  actOnDescriptionCommentThread,
  startDescriptionCommentThread,
} from "./description-comment-writes.js";

export interface DescriptionCommentsProcedureSeams {
  resolveUserId: UserIdResolver;
}

function descriptionCommentsPast(
  db: MemberDatabase,
  taskId: string,
  after: string,
  subject: DescriptionCommentSubject | undefined,
): Effect.Effect<Option.Option<DescriptionCommentsAnswer>, StoreFailure, DatabaseServices> {
  return heldUntilMoved(
    descriptionCommentStamps(db, taskId, subject),
    after,
    [
      [TOPIC.TASK, taskId],
      [TOPIC.ACCOUNT, db.userId],
      [TOPIC.ACCOUNT_COMMENT_READ, db.userId],
    ],
    CODER.MESSAGES_POLL,
    CODER.MESSAGES_HOLD,
  ).pipe(
    Effect.andThen(readDescriptionCommentThreads(db, taskId, subject)),
    Effect.map(Option.map((threads) => ({ threads, cursor: cursorOf(threads) }))),
  );
}

const outcomeAnswer = /* @__PURE__ */ Effect.fnUntraced(function* (
  outcome: DescriptionCommentOutcome,
): Effect.fn.Return<DescriptionCommentThreadAnswer, HostedRefusal> {
  if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE)
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return outcome.answer;
});

function withTxid(
  body: DescriptionCommentThreadAnswer,
  outcome: DescriptionCommentOutcome,
): DescriptionCommentThreadAnswer {
  if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE || outcome.txid === undefined)
    return body;

  return "refused" in body ? body : { ...body, txid: outcome.txid };
}

export interface MentioningComment {
  readonly userId: string;
  readonly workspaceId?: string | undefined;
  readonly words: string;
  readonly clientKey: string;
  readonly isReply: boolean;
  readonly to?: string | undefined;
  readonly held?: boolean;
  readonly along?: readonly string[];
}

type DescriptionCommentDone = Extract<
  DescriptionCommentOutcome,
  { readonly status: typeof DESCRIPTION_COMMENT_OUTCOME.DONE }
>;

function threadHomeOf(comment: MentioningComment, thread: DescriptionCommentThread) {
  return Effect.flatMap(memberDb(comment.userId), (db) =>
    readCommentThreadHome(db, thread.id, comment.workspaceId),
  ).pipe(
    Effect.map(Option.getOrUndefined),
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(undefined)),
  );
}

export const memberCommentAnswer = /* @__PURE__ */ Effect.fnUntraced(function* (
  outcome: DescriptionCommentDone,
  comment: MentioningComment,
) {
  const { answer } = outcome;

  if (!("thread" in answer)) return answer;

  const { thread } = answer;
  const home = yield* threadHomeOf(comment, thread);

  if (home !== undefined && outcome.repeated !== true) {
    yield* recordServerEventIn(
      SERVER_EVENT.DESCRIPTION_COMMENT,
      comment.userId,
      Effect.succeed(Option.some(home.workspaceId)),
      { is_reply: comment.isReply },
    );
  }

  const own = thread.entries.some(
    (entry) =>
      entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT &&
      entry.writer.by?.userId === comment.userId &&
      entry.words === comment.words,
  );

  if (!own || comment.held === true) return answer;

  if (home === undefined) {
    const unreached = handedTo(thread, comment.words, comment.to, undefined).map(({ to }) => to);

    return unreached.length === 0 ? answer : { thread, unsent: unreached };
  }

  const { along = [] } = comment;

  const unsent =
    along.length === 0
      ? yield* mentionsHandedOver(thread, comment, home)
      : yield* reviewHandedOver(thread, comment, home, along);

  return unsent.length === 0 ? answer : { thread, unsent };
});

const commentAnswer = /* @__PURE__ */ Effect.fnUntraced(function* (
  outcome: DescriptionCommentOutcome,
  comment: MentioningComment,
) {
  if (outcome.status === DESCRIPTION_COMMENT_OUTCOME.ID_TAKEN) {
    return yield* Effect.fail(HOSTED_REFUSAL.ID_TAKEN);
  }

  if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  return yield* memberCommentAnswer(outcome, comment);
});

const shownByOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  thread: DescriptionCommentThread,
): Effect.fn.Return<string | undefined, HostedRefusal, DatabaseServices> {
  if (thread.page !== undefined) {
    const found = yield* hostedStoreOrUnavailable(readPageById(db, thread.page.id, undefined));

    return Option.getOrUndefined(found)?.page.shownBy?.agentId;
  }

  if (thread.media === undefined) return undefined;
  const picture = yield* hostedStoreOrUnavailable(readCommentPicture(db, thread.media.id));

  return Option.getOrUndefined(picture)?.agentId ?? undefined;
});

const writerOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  thread: DescriptionCommentThread,
): Effect.fn.Return<DescriptionCommentAsked | undefined, HostedRefusal, DatabaseServices> {
  const agentId = yield* shownByOf(db, thread);

  return agentId === undefined ? undefined : { actor: DESCRIPTION_COMMENT_ACTOR.AGENT, agentId };
});

function writerToldOf(
  db: MemberDatabase,
  thread: DescriptionCommentThread,
  to: string | undefined,
) {
  return to === undefined ? writerOf(db, thread) : Effect.succeed(undefined);
}

interface HandOver {
  readonly to: DescriptionCommentAsked;
  readonly owed: boolean;
}

function agentsIn(
  thread: DescriptionCommentThread,
  to: string | undefined,
  writer: DescriptionCommentAsked | undefined,
): readonly DescriptionCommentAsked[] {
  const agentIds = to === undefined ? agentsInThread(thread) : agentsTold(thread, to);
  const told = agentIds.map((agentId) => ({ actor: DESCRIPTION_COMMENT_ACTOR.AGENT, agentId }));

  return writer === undefined ? told : [writer, ...told];
}

function handedTo(
  thread: DescriptionCommentThread,
  words: string,
  to: string | undefined,
  writer: DescriptionCommentAsked | undefined,
): readonly HandOver[] {
  const handOvers = new Map<string | undefined, HandOver>();

  for (const told of agentsIn(thread, to, writer)) {
    if (!handOvers.has(told.agentId)) handOvers.set(told.agentId, { to: told, owed: true });
  }

  for (const agentId of askedInWords(words)) {
    if (!handOvers.has(agentId)) {
      handOvers.set(agentId, {
        to: { actor: DESCRIPTION_COMMENT_ACTOR.AGENT, agentId },
        owed: false,
      });
    }
  }

  return [...handOvers.values()];
}

const mentionsHandedOver = /* @__PURE__ */ Effect.fnUntraced(function* (
  thread: DescriptionCommentThread,
  comment: MentioningComment,
  home: CommentThreadHome,
) {
  const { userId } = comment;
  const db = yield* memberDb(userId);

  const writer = yield* Effect.option(writerToldOf(db, thread, comment.to));
  const handOvers = handedTo(thread, comment.words, comment.to, Option.getOrUndefined(writer));

  if (Option.isNone(writer)) return handOvers.map(({ to }) => to);

  const unsent: DescriptionCommentAsked[] = [];
  const taking: { readonly to: DescriptionCommentAsked; readonly agent: CommentRecipient }[] = [];

  for (const { to, owed } of handOvers) {
    const agent = yield* askableAgent(userId, home, to).pipe(
      Effect.catch(() => Effect.succeed(undefined)),
    );

    if (agent !== undefined) taking.push({ to, agent });
    else if (owed) unsent.push(to);
  }

  yield* afterResponse(
    "a comment's hand-over",
    Effect.flatMap(memberCommentFiles(userId, home, [thread]), (files) =>
      Effect.forEach(
        taking,
        ({ to, agent }) =>
          handedOver(thread, comment, home, to, agent, files).pipe(
            Effect.catch((refusal) =>
              Effect.logWarning(`a comment's hand-over was not taken: ${String(refusal)}`),
            ),
          ),
        { discard: true },
      ),
    ),
  );

  return unsent;
});

const handedOver = /* @__PURE__ */ Effect.fnUntraced(function* (
  thread: DescriptionCommentThread,
  comment: MentioningComment,
  home: CommentThreadHome,
  to: DescriptionCommentAsked,
  agent: CommentRecipient,
  files: readonly AgentAttachment[],
) {
  const { userId } = comment;

  const ask = {
    action: DESCRIPTION_COMMENT_ACTION.ASK,
    clientKey: mentionKey(comment.clientKey, to),
    to,
  };

  const outcome = yield* hostedStoreOrUnavailable(
    actOnCommentThread(
      { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId },
      thread.id,
      ask,
      home.workspaceId,
    ),
  );

  if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE || !("thread" in outcome.answer)) return;
  yield* askHandedOver({
    userId,
    home,
    thread: outcome.answer.thread,
    clientKey: ask.clientKey,
    words: comment.words,
    to: agent,
    files,
  });
});

function mentionKey(clientKey: string, to: DescriptionCommentAsked): string {
  return JSON.stringify({ comment: clientKey, actor: to.actor, agent: to.agentId ?? null });
}

const askedTaskOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  taskId: string | null,
) {
  if (taskId === null) return undefined;
  const header = yield* hostedStoreOrUnavailable(readTaskHeader(yield* memberDb(userId), taskId));

  if (Option.isNone(header)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return { id: taskId, name: header.value.name };
});

const holderAgentIdOf = (
  db: MemberDatabase,
  home: CommentThreadHome,
  threadId: string,
): Effect.Effect<string | undefined, never, DatabaseServices> =>
  home.taskId !== null
    ? Effect.succeed(undefined)
    : readCommentThreadHolder(db, threadId).pipe(
        Effect.map((holder) =>
          Option.isSome(holder) ? (holder.value.agentId ?? undefined) : undefined,
        ),
        Effect.tapError(logStoreFailure),
        Effect.catch(() => Effect.succeed(undefined)),
      );

const chatThreadOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  to: CommentRecipient,
  holderAgentId: string | undefined,
  thread: DescriptionCommentThread,
) {
  if (thread.media === undefined || to.id !== holderAgentId) return undefined;

  return Option.getOrUndefined(
    yield* hostedStoreOrUnavailable(readPictureChatThread(db, to.id, thread.media.id)),
  );
});

const askHandedOver = /* @__PURE__ */ Effect.fnUntraced(function* (input: {
  readonly userId: string;
  readonly home: CommentThreadHome;
  readonly thread: DescriptionCommentThread;
  readonly clientKey: string;
  readonly words: string;
  readonly to: CommentRecipient;
  readonly files: readonly AgentAttachment[];
}) {
  const { userId, home, thread, clientKey, words, to, files } = input;
  const db = yield* memberDb(userId);

  const asked = thread.entries.findLast(
    (entry) => entry.kind === DESCRIPTION_COMMENT_ENTRY.ASKED && entry.writer.by?.userId === userId,
  );

  const task = yield* askedTaskOf(userId, home.taskId);

  const page =
    thread.page === undefined
      ? undefined
      : yield* hostedStoreOrUnavailable(readPageById(db, thread.page.id, undefined));

  const agentId = yield* holderAgentIdOf(db, home, thread.id);

  const text = commentAskMessage({
    task,
    thread,
    chatThread: yield* chatThreadOf(db, to, agentId, thread),
    sender: asked?.writer.by?.name ?? "A member",
    ...(page === undefined || Option.isNone(page)
      ? undefined
      : { page: { title: page.value.page.title, newestVersion: page.value.newestVersion } }),
  });

  const threadId = thread.id;
  const shown = page === undefined ? undefined : Option.getOrUndefined(page)?.page;

  const line = {
    taskId: task?.id,
    agentId,
    quote:
      (thread.page !== undefined && thread.page.element === undefined) ||
      (thread.media !== undefined &&
        (thread.quote === "" || files.some((file) => file.name === thread.quote)))
        ? undefined
        : thread.quote,
    page:
      thread.page === undefined || shown === undefined
        ? undefined
        : { id: thread.page.id, title: shown.title },
    mediaId: thread.media?.id,
  };

  yield* handCommentAskOver({
    userId,
    to,
    clientKey,
    text,
    threadId,
    words,
    line,
    attachments: files,
  }).pipe(Effect.onError(() => withdrawnAsk(threadId, clientKey)));
});

function withdrawnAsk(threadId: string, clientKey: string) {
  return withdrawCommentThreadAsk(threadId, clientKey).pipe(
    Effect.tapError(logStoreFailure),
    Effect.ignore,
  );
}

function reviewOf(comment: {
  readonly held?: true;
  readonly along?: readonly string[];
}): Pick<MentioningComment, "held" | "along"> {
  if (comment.held === true) return { held: true };

  return comment.along === undefined ? {} : { along: comment.along };
}

function heldWordsOf(thread: DescriptionCommentThread, userId: string): string | undefined {
  const words = heldEntriesOf(thread, userId).map((entry) => entry.words ?? "");

  return words.length === 0 ? undefined : words.join("\n\n");
}

function sameSubject(one: DescriptionCommentThread, other: DescriptionCommentThread): boolean {
  if (one.page !== undefined) return one.page.id === other.page?.id;

  return one.media !== undefined && one.media.id === other.media?.id;
}

function reviewable(thread: DescriptionCommentThread): boolean {
  return thread.page !== undefined || thread.media !== undefined;
}

function reviewedThread(
  db: MemberDatabase,
  home: CommentThreadHome,
  thread: DescriptionCommentThread,
  id: string,
) {
  const read =
    home.taskId === null
      ? readCommentThread(db, id, home.workspaceId)
      : readDescriptionCommentThread(db, home.taskId, id);

  return Effect.map(
    read,
    Option.filter((each) => sameSubject(each, thread)),
  );
}

function askedOnThread(
  userId: string,
  home: CommentThreadHome,
  threadId: string,
  ask: DescriptionCommentAskRequest,
) {
  const writer = { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId } as const;

  return home.taskId === null
    ? actOnCommentThread(writer, threadId, ask, home.workspaceId)
    : actOnDescriptionCommentThread(writer, home.taskId, threadId, ask);
}

function askWithdrawn(home: CommentThreadHome, threadId: string, clientKey: string) {
  const withdrawn =
    home.taskId === null
      ? withdrawCommentThreadAsk(threadId, clientKey)
      : withdrawDescriptionCommentAsk(home.taskId, clientKey);

  return withdrawn.pipe(Effect.tapError(logStoreFailure), Effect.ignore);
}

const reviewThreads = /* @__PURE__ */ Effect.fnUntraced(function* (
  thread: DescriptionCommentThread,
  comment: MentioningComment,
  home: CommentThreadHome,
  along: readonly string[],
) {
  const held: DescriptionCommentThread[] = [];
  let allRead = true;
  const named = new Set(along);
  named.delete(thread.id);

  for (const id of named) {
    const read = yield* Effect.option(
      hostedStoreOrUnavailable(reviewedThread(yield* memberDb(comment.userId), home, thread, id)),
    );

    if (Option.isNone(read)) allRead = false;
    else if (Option.isSome(read.value)) held.push(read.value.value);
  }

  return { threads: [...held, thread], allRead };
});

const reviewHandedOver = /* @__PURE__ */ Effect.fnUntraced(function* (
  thread: DescriptionCommentThread,
  comment: MentioningComment,
  home: CommentThreadHome,
  along: readonly string[],
) {
  const { userId } = comment;
  const db = yield* memberDb(userId);
  const { threads, allRead } = yield* reviewThreads(thread, comment, home, along);
  const writer = yield* Effect.option(writerToldOf(db, thread, comment.to));

  const asked = new Map<
    string | undefined,
    {
      readonly to: DescriptionCommentAsked;
      owed: boolean;
      readonly threads: DescriptionCommentThread[];
    }
  >();

  for (const each of threads) {
    const words = each.id === thread.id ? comment.words : (heldWordsOf(each, userId) ?? "");

    for (const { to, owed } of handedTo(each, words, comment.to, Option.getOrUndefined(writer))) {
      const was = asked.get(to.agentId);

      if (was === undefined) asked.set(to.agentId, { to, owed, threads: [each] });
      else {
        was.owed ||= owed;
        was.threads.push(each);
      }
    }
  }

  if (!allRead || Option.isNone(writer)) return [...asked.values()].map(({ to }) => to);

  const unsent: DescriptionCommentAsked[] = [];

  const taking: {
    readonly to: DescriptionCommentAsked;
    readonly agent: CommentRecipient;
    readonly threads: readonly DescriptionCommentThread[];
  }[] = [];

  for (const { to, owed, threads: theirs } of asked.values()) {
    const agent = yield* askableAgent(userId, home, to).pipe(
      Effect.catch(() => Effect.succeed(undefined)),
    );

    if (agent !== undefined) taking.push({ to, agent, threads: theirs });
    else if (owed) unsent.push(to);
  }

  yield* afterResponse(
    "a review's hand-over",
    Effect.forEach(
      taking,
      ({ to, agent, threads: theirs }) =>
        reviewAsked(theirs, comment, home, to, agent).pipe(
          Effect.catch((refusal) =>
            Effect.logWarning(`a review's hand-over was not taken: ${String(refusal)}`),
          ),
        ),
      { discard: true },
    ),
  );

  return unsent;
});

function reviewKey(
  clientKey: string,
  threadId: string | undefined,
  to: DescriptionCommentAsked,
): string {
  return JSON.stringify({
    review: clientKey,
    thread: threadId ?? null,
    actor: to.actor,
    agent: to.agentId ?? null,
  });
}

function reviewLineWords(threads: readonly DescriptionCommentThread[], userId: string): string {
  const words = threads.map((thread) => heldWordsOf(thread, userId) ?? "").join("\n\n");

  return words.length > COMMENT_LINE_BOUNDS.WORDS_CHARS
    ? `${words.slice(0, COMMENT_LINE_BOUNDS.WORDS_CHARS - 1)}…`
    : words;
}

const reviewedOnOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  last: DescriptionCommentThread,
  chatThread: string | undefined,
) {
  if (last.page === undefined) {
    return last.media === undefined ? undefined : { media: { id: last.media.id }, chatThread };
  }

  const page = yield* hostedStoreOrUnavailable(
    readPageById(yield* memberDb(userId), last.page.id, undefined),
  );

  if (Option.isNone(page)) return undefined;

  return {
    page: {
      id: last.page.id,
      title: page.value.page.title,
      newestVersion: page.value.newestVersion,
    },
  };
});

const reviewAsked = /* @__PURE__ */ Effect.fnUntraced(function* (
  threads: readonly DescriptionCommentThread[],
  comment: MentioningComment,
  home: CommentThreadHome,
  to: DescriptionCommentAsked,
  agent: CommentRecipient,
) {
  const { userId } = comment;
  const db = yield* memberDb(userId);
  const keys: { readonly threadId: string; readonly clientKey: string }[] = [];
  const asked: DescriptionCommentThread[] = [];

  for (const thread of threads) {
    const ask = {
      action: DESCRIPTION_COMMENT_ACTION.ASK,
      clientKey: reviewKey(comment.clientKey, thread.id, to),
      to,
    };

    const outcome = yield* hostedStoreOrUnavailable(askedOnThread(userId, home, thread.id, ask));

    if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE || !("thread" in outcome.answer))
      continue;
    keys.push({ threadId: thread.id, clientKey: ask.clientKey });
    asked.push(outcome.answer.thread);
  }

  const last = asked.at(-1);

  if (last === undefined || !reviewable(last)) return;
  const task = yield* askedTaskOf(userId, home.taskId);
  const agentId = yield* holderAgentIdOf(db, home, last.id);
  const on = yield* reviewedOnOf(userId, last, yield* chatThreadOf(db, agent, agentId, last));

  if (on === undefined) return;

  const sender = last.entries.findLast(
    (entry) => entry.kind === DESCRIPTION_COMMENT_ENTRY.ASKED && entry.writer.by?.userId === userId,
  )?.writer.by?.name;

  const sent = threads.filter((thread) => asked.some((each) => each.id === thread.id));
  const files = yield* memberCommentFiles(userId, home, sent);

  yield* handCommentAskOver({
    userId,
    to: agent,
    clientKey: reviewKey(comment.clientKey, undefined, to),
    text: reviewAskMessage({
      task,
      threads: asked,
      sender: sender ?? "A member",
      ...on,
    }),
    threadId: last.id,
    words: reviewLineWords(sent, userId),
    attachments: files,
    line: {
      taskId: task?.id,
      agentId,
      quote: undefined,
      page: on.page === undefined ? undefined : { id: on.page.id, title: on.page.title },
      mediaId: last.media?.id,
    },
  }).pipe(
    Effect.onError(() =>
      Effect.forEach(keys, (key) => askWithdrawn(home, key.threadId, key.clientKey), {
        discard: true,
      }),
    ),
  );
});

export const startedAnswer = /* @__PURE__ */ Effect.fnUntraced(function* (
  outcome: DescriptionCommentOutcome,
  start: DescriptionCommentStart,
  member: { readonly userId: string; readonly workspaceId?: string },
) {
  const body = yield* commentAnswer(outcome, {
    ...member,
    words: start.words,
    clientKey: start.clientKey,
    isReply: false,
    to: start.to,
    ...("page" in start || "media" in start ? reviewOf(start) : undefined),
  });

  return {
    status: "thread" in body ? HOSTED_HTTP_STATUS.CREATED : HOSTED_HTTP_STATUS.OK,
    body: withTxid(body, outcome),
  };
});

export const actionWrite = /* @__PURE__ */ Effect.fnUntraced(function* (
  action: DescriptionCommentActionRequest,
): Effect.fn.Return<DescriptionCommentActionWrite, HostedRefusal> {
  if (action.action !== DESCRIPTION_COMMENT_ACTION.REACT) return action;
  const reaction = reactionNamed(action.kind);

  if (reaction === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  return { ...action, kind: reaction.name, emoji: reaction.emoji };
});

export const actedAnswer = /* @__PURE__ */ Effect.fnUntraced(function* (
  action: DescriptionCommentActionRequest,
  member: { readonly userId: string; readonly workspaceId?: string },
  thread: Effect.Effect<Option.Option<DescriptionCommentThread>, HostedRefusal, DatabaseServices>,
  act: Effect.Effect<DescriptionCommentOutcome, HostedRefusal, DatabaseServices>,
) {
  if (
    action.action === DESCRIPTION_COMMENT_ACTION.REPLY &&
    (action.held === true || action.along !== undefined)
  ) {
    const read = yield* thread;

    if (Option.isNone(read)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    if (!reviewable(read.value)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  const outcome = yield* act;

  if (action.action !== DESCRIPTION_COMMENT_ACTION.REPLY) {
    return withTxid(yield* outcomeAnswer(outcome), outcome);
  }

  const body = yield* commentAnswer(outcome, {
    ...member,
    words: action.words,
    clientKey: action.clientKey,
    isReply: true,
    to: action.to,
    ...reviewOf(action),
  });

  return withTxid(body, outcome);
});

export function descriptionCommentsProcedures(seams: DescriptionCommentsProcedureSeams) {
  const member = hosted.descriptionComments.use(accountMiddleware(seams.resolveUserId));

  return member.router({
    read: handle(hostedOperations["descriptionComments.read"], function* ({ input, db }) {
      const taskId = yield* pathUuid(input.id);

      if (input.page !== undefined && input.media !== undefined) {
        return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      }

      const subject: DescriptionCommentSubject | undefined =
        input.page !== undefined
          ? { pageId: yield* pathUuid(input.page) }
          : input.media !== undefined
            ? { mediaId: input.media }
            : undefined;

      const read = yield* hostedStoreOrUnavailable(
        descriptionCommentsPast(
          db,
          taskId,
          input.after ?? DESCRIPTION_COMMENTS_CURSOR_START,
          subject,
        ),
      );

      if (Option.isNone(read)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

      return read.value;
    }),
    mediaCounts: handle(
      hostedOperations["descriptionComments.mediaCounts"],
      function* ({ input, db }) {
        const taskId = yield* pathUuid(input.id);

        const read = yield* hostedStoreOrUnavailable(readTaskMediaCommentCounts(db, taskId));

        if (Option.isNone(read)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

        return { counts: read.value };
      },
    ),
    start: handle(hostedOperations["descriptionComments.start"], function* ({ input, userId }) {
      const start = input.body;
      const taskId = yield* pathUuid(input.params.id);
      const writer = { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId } as const;

      const outcome = yield* hostedStoreOrUnavailable(
        startDescriptionCommentThread(writer, taskId, start),
      );

      return yield* startedAnswer(outcome, start, { userId });
    }),
    act: handle(hostedOperations["descriptionComments.act"], function* ({ input, db, userId }) {
      const action = input.body;
      const taskId = yield* pathUuid(input.params.id);
      const threadId = yield* pathUuid(input.params.thread);
      const writer = { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId } as const;
      const write = yield* actionWrite(action);

      return yield* actedAnswer(
        action,
        { userId },
        hostedStoreOrUnavailable(readDescriptionCommentThread(db, taskId, threadId)),
        hostedStoreOrUnavailable(actOnDescriptionCommentThread(writer, taskId, threadId, write)),
      );
    }),
  });
}
