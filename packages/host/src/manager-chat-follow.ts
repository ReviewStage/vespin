import {
  AGENT_CALL_FAILURE,
  type AgentChatSendAnswerView,
  type AgentChatSendParams,
  type AgentTranscriptOlderAnswer,
  agentChatSendAnswerViewSchema,
  type ManagerChatEditAnswerView,
  type ManagerChatEditParams,
  type ManagerChatPinAnswerView,
  type ManagerChatPinParams,
  type ManagerChatReactAnswerView,
  type ManagerChatReactParams,
  type ManagerChatRefusal,
  type ManagerChatSending,
  type ManagerChatUnsendParams,
} from "@repo/features/agent-view";
import { composerDraftClearSchema } from "@repo/features/composer-draft-clear";
import type { FailureFacts } from "@repo/features/failure-facts";
import type { InboxItem } from "@repo/features/inbox-wire";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  MANAGER_CHAT_PAGE,
  MANAGER_CHAT_PAGING,
  MANAGER_CHAT_READ,
  MANAGER_CHAT_THREAD_PAGE,
  MANAGER_CHAT_THREAD_READ,
  MANAGER_CHAT_TOP_PAGE,
  type ManagerChatLiveMessage,
  type ManagerChatPageView,
  type ManagerChatThreadView,
  managerChatPageOf,
  managerChatPageViewSchema,
  managerChatThreadPageOf,
  managerChatThreadViewSchema,
  withEditPress,
  withPinPress,
  withReactionPress,
} from "@repo/features/manager-chat-live";
import {
  MANAGER_CHAT_PINS_READ,
  type ManagerThreadMessage,
  managerChatPinsOf,
  managerThreadsPageViewSchema,
  pinnedThreadsOnly,
  threadsWithMessages,
} from "@repo/features/manager-threads-live";
import { agentGoneFacts } from "@repo/features/shown-agent-read";
import {
  changesOn,
  emptyOverlay,
  layOverlay,
  type Overlay,
  type OverlayKind,
  settleOverlay,
  takeOverlay,
} from "@repo/sync/overlay";
import { Clock, Data, Effect, Option, PubSub, Schema, type Scope, Stream } from "effect";
import {
  type AppHeldById,
  type AppManagerChat,
  type AppManagerChatPins,
  type AppManagerChats,
  type AppManagerChatThread,
  type AppManagerChatThreads,
  type ManagerChatGap,
  NO_KEYS_HELD,
} from "./app-state.js";
import {
  type HeldKept,
  type HeldKeptStore,
  keptHeld,
  keptNested,
  NOT_STORED,
} from "./held-kept.js";
import { type HeldAnswers, type HeldRows, type HeldSlice, heldSlice } from "./live-collection.js";
import type { LiveFailure, SealedRead } from "./live-follow.js";
import { pushedFailure, pushLive } from "./live-push.js";

interface ChatUnanswered {
  readonly failure: string;
  readonly cause?: FailureFacts;
}

type ChatPart = "messages";

type ChatSealed = SealedRead<ChatPart>;

type ChatRows = Readonly<Record<ChatPart, readonly unknown[]>>;

interface ManagerChatPageAsked {
  readonly agentId: string;
  readonly userId: string;
  readonly before?: number;
}

export interface ManagerChatFollowDependencies {
  readonly seal: (
    page: ManagerChatPageAsked,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<ChatSealed | ChatUnanswered>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly now: () => number;
  readonly tell: (held: AppManagerChats) => void;
  readonly held?: HeldKeptStore | undefined;
  readonly drawsGaps?: boolean | undefined;
  readonly threadsApart?: boolean | undefined;
  readonly sealThread?: (
    thread: ManagerChatThreadAsked,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<ChatSealed | ChatUnanswered>;
  readonly tellThreads?: (held: AppManagerChatThreads) => void;
  readonly sealPins?: (
    agentId: string,
    userId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<ChatSealed | ChatUnanswered>;
  readonly tellPins?: (held: AppHeldById<AppManagerChatPins>) => void;
}

interface ManagerChatThreadAsked {
  readonly agentId: string;
  readonly root: string;
  readonly userId: string;
  readonly before?: number;
}

export class ManagerChatThreadKey extends Data.Class<{
  readonly agentId: string;
  readonly root: string;
}> {}

type ChatSend = (params: AgentChatSendParams) => Effect.Effect<AgentChatSendAnswerView>;

type ChatReact = (params: ManagerChatReactParams) => Effect.Effect<ManagerChatReactAnswerView>;

type ChatEdit = (params: ManagerChatEditParams) => Effect.Effect<ManagerChatEditAnswerView>;

type ChatPin = (params: ManagerChatPinParams) => Effect.Effect<ManagerChatPinAnswerView>;

export type HeldManagerChats = HeldSlice<string> &
  HeldRows<string, AppManagerChat> & {
    readonly threads: HeldSlice<ManagerChatThreadKey> & {
      readonly older: (
        key: ManagerChatThreadKey,
        before: number,
      ) => Effect.Effect<AgentTranscriptOlderAnswer>;
    };
    readonly pins: HeldSlice<string>;
    readonly older: (agentId: string, before: number) => Effect.Effect<AgentTranscriptOlderAnswer>;
    readonly sending: (send: ChatSend) => ChatSend;
    readonly unsend: (params: ManagerChatUnsendParams) => Effect.Effect<void>;
    readonly reacting: (react: ChatReact) => ChatReact;
    readonly pinning: (pin: ChatPin) => ChatPin;
    readonly editing: (edit: ChatEdit) => ChatEdit;
    readonly keptSends: () => readonly unknown[];
    readonly sendsMoved: Stream.Stream<void>;
    readonly sendsRestored: (account: string, kept: readonly unknown[]) => Effect.Effect<void>;
  };

const decodePage = Schema.decodeUnknownOption(MANAGER_CHAT_READ.rows);

const decodeThreadPage = Schema.decodeUnknownOption(MANAGER_CHAT_THREAD_READ.rows);

const decodePins = Schema.decodeUnknownOption(MANAGER_CHAT_PINS_READ.rows);

const keptSendSchema = Schema.Struct({
  managerChat: Schema.Struct({
    agentId: Schema.String,
    clientKey: Schema.String,
    text: Schema.String,
    sentAt: Schema.Number,
    threadRoot: Schema.optionalKey(Schema.String),
    clearsDraft: Schema.optionalKey(composerDraftClearSchema),
    refused: agentChatSendAnswerViewSchema,
  }),
});

type KeptSend = typeof keptSendSchema.Type;

const decodeKeptSend = Schema.decodeUnknownOption(keptSendSchema);
const encodeKeptSend = Schema.encodeSync(keptSendSchema);

const UNSENT: ManagerChatRefusal = { failure: AGENT_CALL_FAILURE.UNANSWERED };

const NO_PAGE: AppManagerChat = { messages: [] };

const OVERLAY_OWNER = {
  CHAT_SEND: "host.managerChatSend",
} as const;

const NOTHING_GONE: ReadonlySet<string> = new Set();

const SENDING: OverlayKind<AppManagerChat, ManagerChatSending> = {
  key: (message) => message.clientKey,
  settledBy: (chat, message) =>
    chat?.messages.some((each) => each.clientKey === message.clientKey) === true,
  lay: (chat, sending) => (sending.length === 0 ? chat : { ...chat, sending }),
};

function keptSendOf(agentId: string, message: ManagerChatSending): KeptSend | undefined {
  const {
    clientKey,
    text,
    sentAt,
    threadRoot,
    attachments,
    clearsDraft,
    refused = UNSENT,
  } = message;

  if (attachments !== undefined && attachments.length > 0) return undefined;

  return {
    managerChat: {
      agentId,
      clientKey,
      text,
      sentAt,
      ...(threadRoot === undefined ? undefined : { threadRoot }),
      ...(clearsDraft === undefined ? undefined : { clearsDraft }),
      refused,
    },
  };
}

function sendOfKept(kept: KeptSend, sentBy: string): [string, ManagerChatSending] | undefined {
  const { agentId, refused, ...message } = kept.managerChat;

  return "failure" in refused ? [agentId, { ...message, sentBy, refused }] : undefined;
}

function sealedOrGone(
  sealed: ChatSealed | ChatUnanswered,
  stands: boolean,
): ChatSealed | LiveFailure {
  return "failure" in sealed ? pushedFailure(sealed, stands) : sealed;
}

const KEPT_CHATS = 40;

const KEPT_OLDER_CHARACTERS = 128 * 1024;

const KEPT_RUN_CHARACTERS = 512 * 1024;

function keptPage(chat: AppManagerChat, apart: boolean, room: number): ManagerChatPageView {
  return keptOfLength(chat, apart ? MANAGER_CHAT_TOP_PAGE : MANAGER_CHAT_PAGE, apart, room);
}

function keptOfLength(
  chat: AppManagerChat,
  length: number,
  apart: boolean,
  room = 0,
): ManagerChatPageView {
  const { asks, ...kept } = withAsks(keptRun(chat, length, room), undefined, chat.asks, apart);

  return asks === undefined ? kept : { ...kept, asks };
}

function keptRun(
  { messages, before, gaps }: AppManagerChat,
  length: number,
  room: number,
): AppManagerChat {
  const gap = gaps?.[0];
  const run = gap === undefined ? messages : messages.filter((message) => message.seq >= gap.above);
  let count = Math.min(run.length, length);
  let size = 0;

  for (const message of room > 0 ? run.slice(count) : []) {
    size += JSON.stringify(message).length;

    if (size > room) break;
    count += 1;
  }

  const page = run.slice(0, count);
  const oldest = page.at(-1);

  if (page.length < run.length && oldest !== undefined) {
    return { messages: page, before: oldest.seq };
  }

  if (gap !== undefined) return { messages: page, before: gap.above };

  return before === undefined ? { messages } : { messages, before };
}

function keptChats(
  store: HeldKeptStore,
  drawn: (agentId: string, chat: ManagerChatPageView) => AppManagerChat,
  apart: boolean,
): HeldKept<string, AppManagerChat> {
  const run = keptHeld(store, {
    read: "managerChatRun",
    version: apart ? 2 : 1,
    entries: KEPT_CHATS,
    characters: KEPT_RUN_CHARACTERS,
    keyOf: (agentId: string) => agentId,
    schema: managerChatPageViewSchema,
    keptOf: (chat: AppManagerChat) => keptPage(chat, apart, KEPT_OLDER_CHARACTERS),
    rowsOf: (page): ManagerChatPageView => page,
  });

  return {
    ...run,
    loaded: (agentId) =>
      Effect.map(run.loaded(agentId), (page) =>
        page === undefined ? undefined : drawn(agentId, page),
      ),
  };
}

function rowsAnswered(sealed: ChatSealed): ChatRows | undefined {
  const queries: Readonly<Record<string, { readonly rows?: readonly unknown[] }>> = sealed.queries;

  const rows = Object.entries(queries).flatMap(([part, query]) =>
    query.rows === undefined ? [] : [[part, query.rows] as const],
  );

  // SAFETY: the messages' rows are among them, as checked here, and every other part is one the read declares.
  return sealed.queries.messages.rows === undefined
    ? undefined
    : (Object.fromEntries(rows) as ChatRows);
}

function pageOfRows(rows: ChatRows, apart: boolean): Option.Option<ManagerChatPageView> {
  return Option.map(decodePage(rows), (decoded) =>
    managerChatPageOf(decoded, apart ? MANAGER_CHAT_PAGING.TOP : undefined),
  );
}

function newestSeq(chat: AppManagerChat): number | undefined {
  return chat.messages[0]?.seq;
}

function heldPart({ messages, before, gaps, asks }: AppManagerChat): AppManagerChat {
  return {
    messages,
    ...(before === undefined ? undefined : { before }),
    ...(gaps === undefined || gaps.length === 0 ? undefined : { gaps }),
    ...(asks === undefined ? undefined : { asks }),
  };
}

function withAsks(
  chat: AppManagerChat,
  fresh: readonly InboxItem[] | undefined,
  held: readonly InboxItem[] | undefined,
  apart: boolean,
): AppManagerChat {
  const { asks: _asks, ...rest } = chat;

  if (fresh === undefined && held === undefined) return rest;
  const on = new Set(chat.messages.map((message) => message.id));

  for (const message of apart ? chat.messages : []) {
    for (const reply of message.thread?.asked ?? []) on.add(reply);
  }

  const byId = new Map<string, InboxItem>();

  for (const item of [...(fresh ?? []), ...(held ?? [])]) {
    const was = byId.get(item.id);

    if (on.has(item.key) && (was === undefined || item.revision > was.revision)) {
      byId.set(item.id, item);
    }
  }

  return { ...rest, asks: [...byId.values()] };
}

function withNewestPage(
  held: AppManagerChat | undefined,
  page: ManagerChatPageView,
  drawsGaps: boolean,
  apart: boolean,
  cut: boolean,
): AppManagerChat {
  return withAsks(newestOver(held, page, drawsGaps, cut), page.asks, held?.asks, apart);
}

function reachingHeld(held: AppManagerChat, page: ManagerChatPageView): ManagerChatPageView {
  const floor = held.messages.at(-1)?.seq;
  const oldest = page.messages.at(-1)?.seq;

  if (held.before === undefined || floor === undefined || oldest === undefined) return page;

  if (oldest >= floor) return page;
  const messages = page.messages.filter((message) => message.seq >= floor);

  return messages.length === 0 ? page : { ...page, messages, before: held.before };
}

function newestOver(
  held: AppManagerChat | undefined,
  answered: ManagerChatPageView,
  drawsGaps: boolean,
  cut: boolean,
): AppManagerChat {
  const newest = held === undefined ? undefined : newestSeq(held);

  if (held === undefined || newest === undefined) return answered;
  const page = cut ? reachingHeld(held, answered) : answered;
  const oldest = page.messages.at(-1)?.seq;

  if (page.before === undefined || oldest === undefined) return page;
  const kept = heldPart(held);

  if (oldest > newest) {
    if (!drawsGaps) return page;

    return {
      ...kept,
      messages: [...page.messages, ...held.messages],
      gaps: [{ above: oldest, below: newest }, ...(kept.gaps ?? [])],
    };
  }

  const older = held.messages.filter((message) => message.seq < oldest);

  if (older.length === 0) return page;

  const gaps = (kept.gaps ?? []).flatMap((gap): readonly ManagerChatGap[] => {
    if (gap.above < oldest) return [gap];

    return oldest > gap.below ? [{ above: oldest, below: gap.below }] : [];
  });

  return {
    messages: [...page.messages, ...older],
    ...(kept.before === undefined ? undefined : { before: kept.before }),
    ...(gaps.length === 0 ? undefined : { gaps }),
  };
}

function withGapPage(
  held: AppManagerChat,
  gap: ManagerChatGap,
  page: ManagerChatPageView,
  apart: boolean,
): AppManagerChat {
  const kept = heldPart(held);

  const between = page.messages.filter(
    (message) => message.seq < gap.above && message.seq > gap.below,
  );

  const oldest = page.messages.at(-1)?.seq;
  const closes = page.before === undefined || oldest === undefined || oldest <= gap.below;
  const carried = new Set(page.messages.map((message) => message.id));

  const spanFrom =
    page.before === undefined ? Number.NEGATIVE_INFINITY : (oldest ?? Number.POSITIVE_INFINITY);

  const standing = held.messages.filter(
    (message) => message.seq >= gap.above || message.seq < spanFrom || carried.has(message.id),
  );

  const under = standing.findIndex((message) => message.seq <= gap.below);

  const messages =
    under < 0
      ? [...standing, ...between]
      : [...standing.slice(0, under), ...between, ...standing.slice(under)];

  const gaps = (kept.gaps ?? []).flatMap((each): readonly ManagerChatGap[] => {
    if (each !== gap) return [each];

    return closes || oldest === undefined ? [] : [{ above: oldest, below: gap.below }];
  });

  return withAsks(
    {
      messages,
      ...(kept.before === undefined ? undefined : { before: kept.before }),
      ...(gaps.length === 0 ? undefined : { gaps }),
    },
    page.asks,
    held.asks,
    apart,
  );
}

function withOlderPage(
  held: AppManagerChat | undefined,
  before: number,
  page: ManagerChatPageView,
  apart: boolean,
): AppManagerChat | undefined {
  if (held === undefined || held.before !== before) return undefined;
  const kept = heldPart(held);
  const messages = [...held.messages, ...page.messages];

  return withAsks(
    {
      messages,
      ...(page.before === undefined ? undefined : { before: page.before }),
      ...(kept.gaps === undefined ? undefined : { gaps: kept.gaps }),
    },
    page.asks,
    held.asks,
    apart,
  );
}

function followChat(
  dependencies: ManagerChatFollowDependencies,
  agentId: string,
  answers: HeldAnswers<AppManagerChat>,
  drawn: (
    agentId: string,
    chat: ManagerChatPageView & Pick<AppManagerChat, "gaps">,
  ) => AppManagerChat,
): Effect.Effect<void> {
  const userId = dependencies.accountId();
  const stands = () => dependencies.gate() && dependencies.accountId() === userId;

  let refused = false;

  return pushLive({
    seal: (poll, after) =>
      dependencies.gate() && userId !== undefined
        ? Effect.map(dependencies.seal({ agentId, userId }, poll, after), (sealed) => {
            refused = "failure" in sealed && sealed.failure === AGENT_CALL_FAILURE.NOT_FOUND;

            return sealedOrGone(sealed, stands());
          })
        : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true }),
    rows: MANAGER_CHAT_READ.rows,
    decode: (rows) => pageOfRows(rows, dependencies.threadsApart === true),
    publish: (page, cause) =>
      Effect.sync(() => {
        if (page === undefined) {
          return refused ? answers.refused(agentGoneFacts(cause)) : answers.unanswered(cause);
        }

        answers.answered(
          drawn(
            agentId,
            withNewestPage(
              answers.rows(),
              page,
              dependencies.drawsGaps === true,
              dependencies.threadsApart === true,
              dependencies.threadsApart === true,
            ),
          ),
        );
      }),
  });
}

function threadOf(
  joined: AppManagerChat,
  root: ManagerChatLiveMessage | undefined,
  fresh: readonly InboxItem[] | undefined,
  held: readonly InboxItem[] | undefined,
): AppManagerChatThread {
  const messages = root === undefined ? joined.messages : [...joined.messages, root];
  const { asks, ...laid } = withAsks({ ...joined, messages }, fresh, held, false);

  return {
    ...laid,
    messages: joined.messages,
    ...(asks === undefined ? undefined : { asks }),
    ...(root === undefined ? undefined : { root }),
  };
}

function repliesOf(thread: AppManagerChatThread | undefined): AppManagerChat | undefined {
  if (thread === undefined) return undefined;
  const { root: _root, ...replies } = thread;

  return replies;
}

function followThread(
  dependencies: ManagerChatFollowDependencies,
  key: ManagerChatThreadKey,
  answers: HeldAnswers<AppManagerChatThread>,
  landed: (page: ManagerChatThreadView) => void,
): Effect.Effect<void> {
  const userId = dependencies.accountId();
  const stands = () => dependencies.gate() && dependencies.accountId() === userId;
  const seal = dependencies.sealThread;
  let refused = false;

  return pushLive({
    seal: (poll, after) =>
      dependencies.gate() && userId !== undefined && seal !== undefined
        ? Effect.map(
            seal({ agentId: key.agentId, root: key.root, userId }, poll, after),
            (sealed) => {
              refused = "failure" in sealed && sealed.failure === AGENT_CALL_FAILURE.NOT_FOUND;

              return sealedOrGone(sealed, stands());
            },
          )
        : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true }),
    rows: MANAGER_CHAT_THREAD_READ.rows,
    decode: (rows) => Option.map(decodeThreadPage(rows), managerChatThreadPageOf),
    publish: (page, cause) =>
      Effect.sync(() => {
        if (page === undefined) {
          return refused ? answers.refused(agentGoneFacts(cause)) : answers.unanswered(cause);
        }

        landed(page);
        const held = answers.rows();
        const { root, ...replies } = page;
        const joined = withNewestPage(repliesOf(held), replies, true, false, true);

        answers.answered(threadOf(joined, root, page.asks, held?.asks));
      }),
  });
}

function followPins(
  dependencies: ManagerChatFollowDependencies,
  agentId: string,
  answers: HeldAnswers<AppManagerChatPins>,
): Effect.Effect<void> {
  const userId = dependencies.accountId();
  const stands = () => dependencies.gate() && dependencies.accountId() === userId;
  const seal = dependencies.sealPins;
  let refused = false;

  return pushLive({
    seal: (poll, after) =>
      dependencies.gate() && userId !== undefined && seal !== undefined
        ? Effect.map(seal(agentId, userId, poll, after), (sealed) => {
            refused = "failure" in sealed && sealed.failure === AGENT_CALL_FAILURE.NOT_FOUND;

            return sealedOrGone(sealed, stands());
          })
        : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true }),
    rows: MANAGER_CHAT_PINS_READ.rows,
    decode: (rows) =>
      Option.map(decodePins(rows), (pins) => ({ threads: managerChatPinsOf(pins).threads })),
    publish: (pins, cause) =>
      Effect.sync(() => {
        if (pins === undefined) {
          return refused ? answers.refused(agentGoneFacts(cause)) : answers.unanswered(cause);
        }

        answers.answered(pins);
      }),
  });
}

const KEPT_THREAD_RUNS = { MANAGERS: 4, EACH: 10 } as const;

function keptThread(thread: AppManagerChatThread, room: number): ManagerChatThreadView {
  const kept = keptOfLength(repliesOf(thread) ?? thread, MANAGER_CHAT_THREAD_PAGE, false, room);

  return threadOf(kept, thread.root, undefined, thread.asks);
}

function keptThreads(store: HeldKeptStore): HeldKept<ManagerChatThreadKey, AppManagerChatThread> {
  const nested = keptNested(store, {
    read: "managerChatThreadRun",
    version: 2,
    entries: KEPT_THREAD_RUNS.MANAGERS,
    each: KEPT_THREAD_RUNS.EACH,
    characters: KEPT_RUN_CHARACTERS,
    outerOf: ({ agentId }: ManagerChatThreadKey) => agentId,
    innerOf: ({ root }: ManagerChatThreadKey) => root,
    schema: managerChatThreadViewSchema,
  });

  return {
    ...nested,
    keep: (key, thread) =>
      Effect.suspend(() => nested.keep(key, keptThread(thread, KEPT_OLDER_CHARACTERS))),
  };
}

function keptPins(store: HeldKeptStore): HeldKept<string, AppManagerChatPins> {
  return keptHeld(store, {
    read: "managerChatPins",
    version: 1,
    entries: KEPT_CHATS,
    characters: KEPT_RUN_CHARACTERS,
    keyOf: (agentId: string) => agentId,
    schema: managerThreadsPageViewSchema,
    keptOf: (pins: AppManagerChatPins) => pins,
    rowsOf: (kept): AppManagerChatPins => kept,
  });
}

export function heldManagerChats(
  dependencies: ManagerChatFollowDependencies,
): Effect.Effect<HeldManagerChats, never, Scope.Scope> {
  return Effect.gen(function* () {
    const apart = dependencies.threadsApart === true;
    let sendings: Overlay<ManagerChatSending> = emptyOverlay();
    const failedReads = new Map<string, NonNullable<AppManagerChat["failed"]>>();
    const answeredReads = new Set<string>();
    const moves = yield* PubSub.unbounded<void>();

    const sendingsMoved = (
      step: (overlay: Overlay<ManagerChatSending>) => Overlay<ManagerChatSending>,
    ) => {
      const next = step(sendings);

      if (next === sendings) return false;
      sendings = next;
      PubSub.publishUnsafe(moves, undefined);

      return true;
    };

    const sendsLanded = (agentId: string, page: ManagerChatPageView) =>
      sendings.has(agentId) &&
      sendingsMoved(settleOverlay(SENDING, new Map([[agentId, page]]), NOTHING_GONE));

    const drawn = (
      agentId: string,
      chat: ManagerChatPageView & Pick<AppManagerChat, "gaps">,
    ): AppManagerChat => {
      sendsLanded(agentId, chat);
      const { messages, before, gaps, asks } = chat;

      const page = {
        messages,
        ...(before === undefined ? undefined : { before }),
        ...(gaps === undefined || gaps.length === 0 ? undefined : { gaps }),
        ...(asks === undefined ? undefined : { asks }),
      };

      return SENDING.lay(page, changesOn(sendings, agentId));
    };

    const failuresNoted = (
      agentId: string,
      answers: HeldAnswers<AppManagerChat>,
    ): HeldAnswers<AppManagerChat> => {
      const failedWith = (cause: FailureFacts | undefined) => {
        if (answeredReads.has(agentId)) return;
        failedReads.set(agentId, cause === undefined ? {} : { cause });

        if (sendings.has(agentId)) redraw(agentId);
      };

      return {
        ...answers,
        answered: (rows, confirmed) => {
          answeredReads.add(agentId);
          failedReads.delete(agentId);
          answers.answered(rows, confirmed);
        },
        unanswered: (cause) => {
          answers.unanswered(cause);
          failedWith(cause);
        },
        refused: (cause) => {
          answers.refused(cause);
          failedWith(cause);
        },
      };
    };

    const slice = yield* heldSlice<typeof LIVE_READ.MANAGER_CHAT, string>({
      empty: NO_KEYS_HELD,
      path: (agentId) => [agentId],
      gate: dependencies.gate,
      follow: (agentId, answers) =>
        followChat(dependencies, agentId, failuresNoted(agentId, answers), drawn),
      tell: dependencies.tell,
      pause: true,
      kept:
        dependencies.held === undefined ? NOT_STORED : keptChats(dependencies.held, drawn, apart),
    });

    const redraw = (agentId: string) => {
      const chat = slice.rowsOf(agentId);

      if (chat === undefined && !(sendings.has(agentId) && slice.held(agentId))) return;
      const page = drawn(agentId, chat ?? NO_PAGE);
      const failed = page.messages.length === 0 ? failedReads.get(agentId) : undefined;
      slice.lay(agentId, failed === undefined ? page : { ...page, failed });
    };

    const repliesLanded = (agentId: string, page: ManagerChatPageView) => {
      if (sendsLanded(agentId, page)) redraw(agentId);
    };

    const threadRoots = new Map<string, Set<string>>();

    const threads = yield* heldSlice<typeof LIVE_READ.MANAGER_CHAT_THREAD, ManagerChatThreadKey>({
      empty: NO_KEYS_HELD,
      path: ({ agentId, root }) => [agentId, root],
      gate: dependencies.gate,
      follow: (key, answers) => {
        threadRoots.set(key.agentId, (threadRoots.get(key.agentId) ?? new Set()).add(key.root));

        return followThread(dependencies, key, answers, (page) => repliesLanded(key.agentId, page));
      },
      tell: (held) => dependencies.tellThreads?.(held),
      pause: true,
      kept: dependencies.held === undefined ? NOT_STORED : keptThreads(dependencies.held),
    });

    const pins = yield* heldSlice<typeof LIVE_READ.MANAGER_CHAT_PINS, string>({
      empty: NO_KEYS_HELD,
      path: (agentId) => [agentId],
      gate: dependencies.gate,
      follow: (agentId, answers) => followPins(dependencies, agentId, answers),
      tell: (held) => dependencies.tellPins?.(held),
      pause: true,
      kept: dependencies.held === undefined ? NOT_STORED : keptPins(dependencies.held),
    });

    const pinsLaid = (
      agentId: string,
      step: (messages: readonly ManagerThreadMessage[]) => readonly ManagerThreadMessage[],
    ) => {
      pins.paged(agentId, (listed) =>
        listed === undefined
          ? undefined
          : pinnedThreadsOnly(threadsWithMessages(listed, agentId, step)),
      );
    };

    const threadsLaid = (
      agentId: string,
      step: (messages: readonly ManagerChatLiveMessage[]) => readonly ManagerChatLiveMessage[],
    ) => {
      for (const root of threadRoots.get(agentId) ?? []) {
        const key = new ManagerChatThreadKey({ agentId, root });
        const thread = threads.rowsOf(key);

        if (thread === undefined) continue;
        const messages = step(thread.messages);
        const stands = thread.root === undefined ? undefined : step([thread.root])[0];

        if (messages !== thread.messages || stands !== thread.root) {
          threads.lay(key, {
            ...thread,
            messages,
            ...(stands === undefined ? undefined : { root: stands }),
          });
        }
      }
    };

    const threadOlder = (key: ManagerChatThreadKey, before: number) =>
      Effect.gen(function* () {
        const userId = dependencies.accountId();
        const seal = dependencies.sealThread;

        if (!dependencies.gate() || userId === undefined || seal === undefined) {
          return { failure: AGENT_CALL_FAILURE.UNANSWERED };
        }

        const sealed = yield* seal({ agentId: key.agentId, root: key.root, userId, before }, true);

        if (!dependencies.gate() || dependencies.accountId() !== userId) {
          return { failure: AGENT_CALL_FAILURE.UNANSWERED };
        }

        if ("failure" in sealed) {
          return {
            failure:
              sealed.failure === AGENT_CALL_FAILURE.NOT_FOUND
                ? AGENT_CALL_FAILURE.NOT_FOUND
                : AGENT_CALL_FAILURE.UNANSWERED,
          };
        }

        const rows = rowsAnswered(sealed);

        const page =
          rows === undefined
            ? Option.none()
            : Option.map(decodeThreadPage(rows), managerChatThreadPageOf);

        if (Option.isNone(page)) return { failure: AGENT_CALL_FAILURE.UNANSWERED };
        const { root, ...older } = page.value;

        const laidOn = (held: AppManagerChatThread | undefined) => {
          const replies = repliesOf(held);
          const gap = replies?.gaps?.find((each) => each.above === before);

          const laid =
            replies !== undefined && gap !== undefined
              ? withGapPage(replies, gap, older, false)
              : withOlderPage(replies, before, older, false);

          return laid === undefined
            ? undefined
            : threadOf(laid, held?.root ?? root, older.asks, held?.asks);
        };

        const landed = threads.paged(key, laidOn);

        if (landed) repliesLanded(key.agentId, page.value);

        return { landed };
      });

    const draw = (agentId: string, message: ManagerChatSending) => {
      sendingsMoved(layOverlay(OVERLAY_OWNER.CHAT_SEND, SENDING, agentId, message));
      redraw(agentId);
    };

    const older = (agentId: string, before: number) =>
      Effect.gen(function* () {
        const userId = dependencies.accountId();

        if (!dependencies.gate() || userId === undefined) {
          return { failure: AGENT_CALL_FAILURE.UNANSWERED };
        }

        const sealed = yield* dependencies.seal({ agentId, userId, before }, true);

        if ("failure" in sealed) {
          return {
            failure:
              sealed.failure === AGENT_CALL_FAILURE.NOT_FOUND
                ? AGENT_CALL_FAILURE.NOT_FOUND
                : AGENT_CALL_FAILURE.UNANSWERED,
          };
        }

        const rows = rowsAnswered(sealed);
        const page = rows === undefined ? Option.none() : pageOfRows(rows, apart);

        if (Option.isNone(page)) return { failure: AGENT_CALL_FAILURE.UNANSWERED };

        const laidOn = (held: AppManagerChat | undefined) => {
          const gap = held?.gaps?.find((each) => each.above === before);

          return held !== undefined && gap !== undefined
            ? withGapPage(held, gap, page.value, apart)
            : withOlderPage(held, before, page.value, apart);
        };

        const landed = slice.paged(agentId, (held) => {
          const laid = laidOn(held);

          return laid === undefined || held?.sending === undefined
            ? laid
            : { ...laid, sending: held.sending };
        });

        if (landed) redraw(agentId);

        return { landed };
      });

    const sending =
      (send: ChatSend): ChatSend =>
      (params) =>
        Effect.gen(function* () {
          const { agentId, clientKey, text, attachments, threadRoot, clearsDraft } = params;
          const sentBy = dependencies.accountId();

          const message: ManagerChatSending = {
            clientKey,
            text,
            ...(attachments === undefined ? undefined : { attachments }),
            ...(threadRoot === undefined ? undefined : { threadRoot }),
            ...(clearsDraft === undefined ? undefined : { clearsDraft }),
            sentAt: dependencies.now(),
            ...(sentBy === undefined ? undefined : { sentBy }),
          };

          draw(agentId, message);

          const answer = yield* Effect.onInterrupt(send(params), () =>
            Effect.sync(() =>
              draw(agentId, { ...message, refused: { failure: AGENT_CALL_FAILURE.UNANSWERED } }),
            ),
          );

          if ("failure" in answer) draw(agentId, { ...message, refused: answer });

          return answer;
        });

    const unsend = ({ agentId, clientKey }: ManagerChatUnsendParams) =>
      Effect.sync(() => {
        const refused = changesOn(sendings, agentId).some(
          (message) => message.clientKey === clientKey && message.refused !== undefined,
        );

        if (refused) sendingsMoved(takeOverlay(SENDING, agentId, new Set([clientKey])));
        redraw(agentId);
      });

    const reacting =
      (react: ChatReact): ChatReact =>
      (params) =>
        Effect.gen(function* () {
          const answer = yield* react(params);
          const { agentId, ...press } = params;
          const chat = slice.rowsOf(agentId);

          if ("failure" in answer) return answer;

          if (chat !== undefined) {
            slice.lay(agentId, { ...chat, messages: withReactionPress(chat.messages, press) });
          }

          threadsLaid(agentId, (messages) => withReactionPress(messages, press));
          pinsLaid(agentId, (messages) => withReactionPress(messages, press));

          return answer;
        });

    const pinning =
      (pin: ChatPin): ChatPin =>
      (params) =>
        Effect.gen(function* () {
          const answer = yield* pin(params);

          if ("failure" in answer || !answer.changed) return answer;

          const press = {
            messageId: params.messageId,
            pinned: params.pinned,
            pinnedAt: yield* Clock.currentTimeMillis,
            pinnedByName: params.pinnedByName ?? null,
            pinnedById: params.pinnedById ?? null,
          };

          const chat = slice.rowsOf(params.agentId);

          if (chat !== undefined) {
            slice.lay(params.agentId, { ...chat, messages: withPinPress(chat.messages, press) });
          }

          threadsLaid(params.agentId, (messages) => withPinPress(messages, press));
          pinsLaid(params.agentId, (messages) => withPinPress(messages, press));

          return answer;
        });

    const editing =
      (edit: ChatEdit): ChatEdit =>
      (params) =>
        Effect.gen(function* () {
          const answer = yield* edit(params);
          const { agentId, messageId, text, answers } = params;
          const chat = slice.rowsOf(agentId);

          if ("failure" in answer || !answer.changed) return answer;
          const editedAt = yield* Clock.currentTimeMillis;

          const press =
            answers === undefined
              ? { messageId, text, editedAt }
              : { messageId, text, answers, editedAt };

          if (chat !== undefined) {
            slice.lay(agentId, { ...chat, messages: withEditPress(chat.messages, press) });
          }

          threadsLaid(agentId, (messages) => withEditPress(messages, press));
          pinsLaid(agentId, (messages) => withEditPress(messages, press));

          return answer;
        });

    const keptSends = () => {
      const reader = dependencies.accountId();

      return [...sendings.keys()].flatMap((agentId) =>
        changesOn(sendings, agentId).flatMap((message) => {
          const kept = message.sentBy === reader ? keptSendOf(agentId, message) : undefined;

          return kept === undefined ? [] : [encodeKeptSend(kept)];
        }),
      );
    };

    const sendsRestored = (account: string, kept: readonly unknown[]) =>
      Effect.sync(() => {
        for (const entry of kept) {
          const decoded = decodeKeptSend(entry);
          const read = Option.isNone(decoded) ? undefined : sendOfKept(decoded.value, account);

          if (read === undefined) continue;
          const [agentId, message] = read;
          const held = changesOn(sendings, agentId);

          if (held.some((each) => each.clientKey === message.clientKey)) continue;
          draw(agentId, message);
        }
      });

    const end = Effect.andThen(
      Effect.sync(() => {
        sendings = emptyOverlay();
        PubSub.publishUnsafe(moves, undefined);
      }),
      Effect.andThen(
        Effect.andThen(
          Effect.andThen(
            Effect.sync(() => threadRoots.clear()),
            threads.end,
          ),
          pins.end,
        ),
        slice.end,
      ),
    );

    return {
      ...slice,
      open: Effect.andThen(slice.open, Effect.andThen(threads.open, pins.open)),
      forget: (agentId) => Effect.andThen(slice.forget(agentId), pins.forget(agentId)),
      end,
      threads: { ...threads, older: threadOlder },
      pins,
      older,
      sending,
      unsend,
      reacting,
      pinning,
      editing,
      keptSends,
      sendsMoved: Stream.fromPubSub(moves),
      sendsRestored,
    };
  });
}
