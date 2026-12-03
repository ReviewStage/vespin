import {
  AGENT_CALL_FAILURE,
  type AgentChatSendAnswerView,
  type AgentChatSendParams,
  type AgentTranscriptOlderAnswer,
  agentChatSendAnswerViewSchema,
  type ManagerChatEditAnswerView,
  type ManagerChatEditParams,
  type ManagerChatReactAnswerView,
  type ManagerChatReactParams,
  type ManagerChatRefusal,
  type ManagerChatSending,
  type ManagerChatUnsendParams,
} from "@repo/features/agent-view";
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
  withReactionPress,
} from "@repo/features/manager-chat-live";
import { Clock, Data, Effect, Option, PubSub, Schema, type Scope, Stream } from "effect";
import {
  type AppManagerChat,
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
  turningOf,
} from "./held-kept.js";
import { type HeldAnswers, type HeldRows, type HeldSlice, heldSlice } from "./live-collection.js";
import type { LiveFailure, SealedRead } from "./live-follow.js";
import { pushedFailure, pushLive } from "./live-push.js";

/**
 * manager-chat-follow.ts -- each Manager's chat the windows show, its newest page followed over the service's held poll and the older pages read past it laid after it, told whole on its app-state slice.
 *
 * A Manager's chat is its own rows (`manager_chat_message`), read a page at
 * a time, newest first (`@repo/features/manager-chat-live`). A window holds
 * a chat by its agent's id while it shows it, and the host follows the
 * chat's newest page while any window holds it, the few let go lately
 * standing paused, so a chat shown again draws its messages in its first
 * frame (`heldSlice`). Each newest page is laid over the older pages held
 * (`withNewestPage`), so a chat read back keeps what it read as messages
 * land. An older page is read once, its rows inline, and laid past the
 * messages held only while they still end where it was asked
 * (`withOlderPage`), so one that answers after the held chat moved leaves
 * no gap. Where Instant surfaces is on in the Manager's workspace, the older
 * pages a reader scrolled to are laid as the service's own answer
 * (`paged`), and kept across a launch with the newest (`keptChats`).
 *
 * A message the reader sends stands drawn on the chat from the moment it is
 * sent (`sending`), whether or not the chat is held, until a row written
 * under the key it went under stands in the chat's messages, which lets it go
 * in the draw the row lands in, whether the read brings the row before the
 * send answers or after. A send the service leaves unanswered is sent again
 * before it answers (`unanswered-resend.ts`), so it stands on its way
 * meanwhile. One the service
 * refused stands marked with why until it is sent again under its key,
 * which draws it on its way again, or let go (`unsend`). Note that the
 * messages on their way are kept for the account that sent them, and a
 * sign-out lets them all go, since the next account signed in may reach the
 * same chat but never another's words that did not go. The signed-in
 * account's are also kept on disk, in its local database beside its refused
 * agent messages (`local-queues.ts`), each as refused (`keptSends`), so a
 * relaunch draws one the host quit on while it went as Not sent where it
 * went, rather than losing it: all of each but the facts of its failure,
 * which no window draws. One carrying files is kept in memory alone, since
 * its files' bytes stay out of the database and it would go again without
 * them.
 *
 * Each chat a window opened keeps its newest page on disk too, the 40
 * opened last (`held-kept.ts`), so a launch draws a chat at once from what
 * the phone or the Mac last read of it, as Slack opens a channel from its
 * local store, and the chat's first read replaces it in place.
 *
 * A reaction the reader gives a message, or takes off it, is written into
 * the chat held as the service takes it (`reacting`), as a read would
 * carry it, so it stands from the answer rather than from the next read;
 * the window draws it before that, while it is asked. One refused writes
 * nothing. An edit of the reader's own message is written into the chat
 * held the same way (`editing`), its words those given and marked edited.
 */

/** A read the service did not answer, as the client and the gate tell it, with what failed beneath it where the client said. */
interface ChatUnanswered {
  readonly failure: string;
  readonly cause?: FailureFacts;
}

/** The part every chat's read answers: its messages. Note that the asks standing on them ride on parts of their own (`askItems`, `askMessages`, `askFiles`), which a service before them leaves out, so each delivery's rows carry whichever parts its answer named. */
type ChatPart = "messages";

/** A chat's read sealed, its rows inline where it was polled. */
type ChatSealed = SealedRead<ChatPart>;

/** A delivery's rows, by part, as they arrive, before they are decoded. */
type ChatRows = Readonly<Record<ChatPart, readonly unknown[]>>;

/** One page of a Manager's chat as it is sealed: the agent's, for the account, before the `seq` it names, the newest where it names none. */
export interface ManagerChatPageAsked {
  readonly agentId: string;
  readonly userId: string;
  readonly before?: number;
}

export interface ManagerChatFollowDependencies {
  /** The read of the page asked sealed, its rows inline at the poll address where it polls, held past `after` where it names one. */
  readonly seal: (
    page: ManagerChatPageAsked,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<ChatSealed | ChatUnanswered>;
  /** The account signed in, which every seal names; none while nobody is. */
  readonly accountId: () => string | undefined;
  /** Whether the account gate stands open, so a follow may read. */
  readonly gate: () => boolean;
  /** Epoch milliseconds now, which a message sent is stamped with. */
  readonly now: () => number;
  readonly tell: (held: AppManagerChats) => void;
  /** Where the account keeps each chat's newest page across a launch; none keeps nothing past the session. */
  readonly held?: HeldKeptStore | undefined;
  /** Whether the windows draw a chat's gaps (`DrawsGaps`), so a newest page past the messages held is laid after them; none replaces them with it. */
  readonly drawsGaps?: boolean | undefined;
  /** Whether the windows read a chat's threads on their own (`ReadsThreadsApart`), so the chat is sealed paged by its own messages and each thread a window opens is followed apart; none reads the chat with its replies among its messages. */
  readonly threadsApart?: boolean | undefined;
  /** The read of a thread's page sealed, its rows inline at the poll address where it polls, held past `after` where it names one. */
  readonly sealThread?: (
    thread: ManagerChatThreadAsked,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<ChatSealed | ChatUnanswered>;
  /** Tells the threads the windows hold, whole, on their slice. */
  readonly tellThreads?: (held: AppManagerChatThreads) => void;
  /** Whether Instant surfaces is on in the workspace of the Manager `agentId` names, so the older pages a reader scrolled to in its chat and its threads are kept across a launch; none reads it as off. */
  readonly instant?: ((agentId: string) => boolean) | undefined;
}

/** One thread of a Manager's chat as it is sealed: the agent's, standing on the message `root`, for the account. */
interface ManagerChatThreadAsked {
  readonly agentId: string;
  readonly root: string;
  readonly userId: string;
  readonly before?: number;
}

/** A thread of a Manager's chat a window holds, by the agent and the message it stands on. */
export class ManagerChatThreadKey extends Data.Class<{
  readonly agentId: string;
  readonly root: string;
}> {}

/** A person's message sent to a Manager's chat, as the service is asked it. */
type ChatSend = (params: AgentChatSendParams) => Effect.Effect<AgentChatSendAnswerView>;

/** A member's reaction to a message of a Manager's chat, as the service is asked it. */
type ChatReact = (params: ManagerChatReactParams) => Effect.Effect<ManagerChatReactAnswerView>;

/** A member's edit of their own message of a Manager's chat, as the service is asked it. */
type ChatEdit = (params: ManagerChatEditParams) => Effect.Effect<ManagerChatEditAnswerView>;

/** The held chats, the read of an older page of one laid on them, and the reader's messages on their way to one drawn over it, kept on disk as they move. */
export type HeldManagerChats = HeldSlice<string> &
  HeldRows<string, AppManagerChat> & {
    /** The threads the windows hold apart (`ReadsThreadsApart`), each followed live while held, and the read of a thread's page before `before` laid past the replies held where they still end there. */
    readonly threads: HeldSlice<ManagerChatThreadKey> & {
      readonly older: (
        key: ManagerChatThreadKey,
        before: number,
      ) => Effect.Effect<AgentTranscriptOlderAnswer>;
    };
    /** Reads the page of `agentId`'s chat before `before` and lays it past the messages held where they still end there: whether it landed, or why it was not read. */
    readonly older: (agentId: string, before: number) => Effect.Effect<AgentTranscriptOlderAnswer>;
    /** `send` drawn on the chat as the message it sends: on its way from the moment it is asked until its row lands, or refused, marked with why. */
    readonly sending: (send: ChatSend) => ChatSend;
    /** A refused message let go, by the key it went under. */
    readonly unsend: (params: ManagerChatUnsendParams) => Effect.Effect<void>;
    /** `react` written into the chat held as the reaction it gives or takes off, once the service takes it. */
    readonly reacting: (react: ChatReact) => ChatReact;
    /** `edit` written into the chat held as the words it gives the message, marked edited, once the service takes it. */
    readonly editing: (edit: ChatEdit) => ChatEdit;
    /** The signed-in account's messages on their way, each as the local database keeps it, refused. */
    readonly keptSends: () => readonly unknown[];
    /** Each moving of the messages on their way, which has the database keep them again. */
    readonly sendsMoved: Stream.Stream<void>;
    /** `account`'s messages as the database kept them laid back, refused, where none under their key stands; an entry that is no chat message's left alone. */
    readonly sendsRestored: (account: string, kept: readonly unknown[]) => Effect.Effect<void>;
  };

const decodePage = Schema.decodeUnknownOption(MANAGER_CHAT_READ.rows);

const decodeThreadPage = Schema.decodeUnknownOption(MANAGER_CHAT_THREAD_READ.rows);

/**
 * A message on its way to a Manager's chat as the local database keeps it,
 * beside the refused agent messages (`agent-queue-writes.ts`), under a key of
 * its own, so neither reads the other's: its chat, its words, and why it did
 * not go, but its sender, who is the store's account, and the facts of its
 * failure.
 */
const keptSendSchema = Schema.Struct({
  managerChat: Schema.Struct({
    agentId: Schema.String,
    clientKey: Schema.String,
    text: Schema.String,
    sentAt: Schema.Number,
    threadRoot: Schema.optionalKey(Schema.String),
    refused: agentChatSendAnswerViewSchema,
  }),
});

type KeptSend = typeof keptSendSchema.Type;

const decodeKeptSend = Schema.decodeUnknownOption(keptSendSchema);
const encodeKeptSend = Schema.encodeSync(keptSendSchema);

/** What a message on its way is kept refused as: why the service refused it, or unanswered, since one still going as the host quits never went for all it knows. */
const UNSENT: ManagerChatRefusal = { failure: AGENT_CALL_FAILURE.UNANSWERED };

/** `message` to `agentId`'s chat as the database keeps it; none for one carrying files. */
function keptSendOf(agentId: string, message: ManagerChatSending): KeptSend | undefined {
  const { clientKey, text, sentAt, threadRoot, attachments, refused = UNSENT } = message;

  if (attachments !== undefined && attachments.length > 0) return undefined;
  const { cause: _cause, ...why } = refused;

  return {
    managerChat: {
      agentId,
      clientKey,
      text,
      sentAt,
      ...(threadRoot === undefined ? undefined : { threadRoot }),
      refused: why,
    },
  };
}

/** The message the database kept, sent by `sentBy`, by its chat's agent; none where it keeps no refusal. */
function sendOfKept(kept: KeptSend, sentBy: string): [string, ManagerChatSending] | undefined {
  const { agentId, refused, ...message } = kept.managerChat;

  return "failure" in refused ? [agentId, { ...message, sentBy, refused }] : undefined;
}

/** A sealed answer as a follow reads it, a failure as `pushedFailure` reads it while the account still `stands` or not. */
function sealedOrGone(
  sealed: ChatSealed | ChatUnanswered,
  stands: boolean,
): ChatSealed | LiveFailure {
  return "failure" in sealed ? pushedFailure(sealed, stands) : sealed;
}

/** How many chats keep their newest page across a launch, the oldest opened let go first. */
const KEPT_CHATS = 40;

/** How far the older pages a reader scrolled to in a chat or a thread are kept behind Instant surfaces, in characters of JSON of the messages kept past its newest page. */
const KEPT_OLDER_CHARACTERS = 128 * 1024;

/** The most a chat or a thread kept behind Instant surfaces may come to, in characters of JSON, one past it kept not at all: its newest page whole and the older messages `KEPT_OLDER_CHARACTERS` allows. */
const KEPT_RUN_CHARACTERS = 512 * 1024;

/** What a chat keeps across a launch: its newest page alone, of the messages newer than its newest gap, and where the next older page stands before it, never its messages on their way, which the local database keeps apart. */
function keptPage(chat: AppManagerChat, apart: boolean, room = 0): ManagerChatPageView {
  return keptOfLength(chat, apart ? MANAGER_CHAT_TOP_PAGE : MANAGER_CHAT_PAGE, apart, room);
}

/** The newest `length` messages of a chat or a thread a launch keeps, and the older ones `room` allows, of those newer than its newest gap, with the asks on them (`keptPage`). */
function keptOfLength(
  chat: AppManagerChat,
  length: number,
  apart: boolean,
  room = 0,
): ManagerChatPageView {
  const { asks, ...kept } = withAsks(keptRun(chat, length, room), undefined, chat.asks, apart);

  return asks === undefined ? kept : { ...kept, asks };
}

/**
 * The newest `length` messages a chat or a thread keeps across a launch, of
 * those newer than its newest gap, and the older ones under them while
 * they come to no more than `room` characters of JSON, and where the next
 * older page stands before them (`keptPage`). Note that a message's `seq`
 * is where older than it is read, so the run may be cut at any message.
 */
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

/**
 * Each chat's newest page kept in `store` across a launch, its messages on
 * their way drawn on it as it is laid back (`drawn`). Note that a chat read
 * by its own messages, its threads apart (`apart`), keeps them under
 * version 3, so a page an earlier build kept of 50 messages, mostly thread
 * replies, which would open the log a row or two tall and then grow each
 * row's summary as the service answers, is let go rather than drawn. And
 * that while Instant surfaces is on in the Manager's workspace (`instant`)
 * the older pages a reader scrolled to are kept under it too, as far as
 * `KEPT_OLDER_CHARACTERS` allows, under a read of their own, so turning it
 * either way never draws what the other kept; a copy let go goes from both.
 */
function keptChats(
  store: HeldKeptStore,
  drawn: (agentId: string, chat: ManagerChatPageView) => AppManagerChat,
  apart: boolean,
  instant: (agentId: string) => boolean,
): HeldKept<string, AppManagerChat> {
  const kept = keptHeld(store, {
    read: "managerChat",
    version: apart ? 3 : 1,
    entries: KEPT_CHATS,
    keyOf: (agentId: string) => agentId,
    schema: managerChatPageViewSchema,
    keptOf: (chat: AppManagerChat) => keptPage(chat, apart),
    rowsOf: (page): ManagerChatPageView => page,
  });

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

  const keptOf = (agentId: string) => (instant(agentId) ? run : kept);

  return {
    loaded: (agentId) =>
      Effect.map(
        Effect.suspend(() => keptOf(agentId).loaded(agentId)),
        (page) => (page === undefined ? undefined : drawn(agentId, page)),
      ),
    keep: (agentId, chat) => Effect.suspend(() => keptOf(agentId).keep(agentId, chat)),
    forget: (agentId) => Effect.andThen(run.forget(agentId), kept.forget(agentId)),
    // Note that the run kept behind Instant surfaces is drawn only while it is on, so a hold taken while it read as off lays it as it turns on.
    ...turningOf(kept),
    behindExperiment: true,
  };
}

/** Every part's rows an older page's answer carries inline, its asks' among them where the service answers them; none where its messages carry none. */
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

/** The page a delivery's rows stand for, as the chat was asked paged, by its own messages where its threads are read apart (`apart`); none where a row does not decode. */
function pageOfRows(rows: ChatRows, apart: boolean): Option.Option<ManagerChatPageView> {
  return Option.map(decodePage(rows), (decoded) =>
    managerChatPageOf(decoded, apart ? MANAGER_CHAT_PAGING.TOP : undefined),
  );
}

/** The newest `seq` of the messages held, newest first; none where none are held. */
function newestSeq(chat: AppManagerChat): number | undefined {
  return chat.messages[0]?.seq;
}

/** The chat held without its messages on their way, as a page laid over it is answered. */
function heldPart({ messages, before, gaps, asks }: AppManagerChat): AppManagerChat {
  return {
    messages,
    ...(before === undefined ? undefined : { before }),
    ...(gaps === undefined || gaps.length === 0 ? undefined : { gaps }),
    ...(asks === undefined ? undefined : { asks }),
  };
}

/**
 * `chat` with the asks standing on its messages, each read with the
 * message it stands on: from `fresh` first, the page just read, then from
 * `held`, each item once, and none standing on a message the chat no longer
 * holds; none where neither says any, as a service before them answers.
 */
function withAsks(
  chat: AppManagerChat,
  fresh: readonly InboxItem[] | undefined,
  held: readonly InboxItem[] | undefined,
  apart: boolean,
): AppManagerChat {
  const { asks: _asks, ...rest } = chat;

  if (fresh === undefined && held === undefined) return rest;
  const on = new Set(chat.messages.map((message) => message.id));

  // Note that where the threads are read apart an ask may stand on a reply the chat does not hold, which its root's summary names (`thread.asked`).
  for (const message of apart ? chat.messages : []) {
    for (const reply of message.thread?.asked ?? []) on.add(reply);
  }

  // Note that an item both carry stands at its newer revision, whichever read brought it, so an older page read late never stands an answered ask open again.
  const byId = new Map<string, InboxItem>();

  for (const item of [...(fresh ?? []), ...(held ?? [])]) {
    const was = byId.get(item.id);

    if (on.has(item.key) && (was === undefined || item.revision > was.revision)) {
      byId.set(item.id, item);
    }
  }

  return { ...rest, asks: [...byId.values()] };
}

/**
 * A chat's newest page laid over the chat held, whether this session read it
 * or a launch before kept it: the page whole, its messages taking the place
 * of the copies held, then every older message held past it, and where the
 * next older page is read before, as the held chat says. Note that no
 * message held is let go and none is laid before one held, so a page landing
 * never moves a row a window drew: where the page does not reach back to the
 * messages held, they stay under it, and the messages between are a gap
 * (`gaps`), read as a reader reaches it (`withGapPage`). A page that reaches
 * the chat's start holds every message, so it alone is drawn.
 */
function withNewestPage(
  held: AppManagerChat | undefined,
  page: ManagerChatPageView,
  drawsGaps: boolean,
  apart: boolean,
  cut: boolean,
): AppManagerChat {
  return withAsks(newestOver(held, page, drawsGaps, cut), page.asks, held?.asks, apart);
}

/**
 * `page` cut at the oldest message held where the chat held stops short of
 * its start, the held chat's own older cursor standing under it, so a newest
 * page reaching further back than what a window drew, as one of the chat's
 * own messages does where one over the held ones was deleted, lays nothing
 * above it: what lies under the messages held is the older page's, read as
 * the reader scrolls to it.
 */
function reachingHeld(held: AppManagerChat, page: ManagerChatPageView): ManagerChatPageView {
  const floor = held.messages.at(-1)?.seq;
  const oldest = page.messages.at(-1)?.seq;

  if (held.before === undefined || floor === undefined || oldest === undefined) return page;

  if (oldest >= floor) return page;
  const messages = page.messages.filter((message) => message.seq >= floor);

  return messages.length === 0 ? page : { ...page, messages, before: held.before };
}

/** The messages, gaps, and older cursor of a newest page laid over the chat held (`withNewestPage`). */
function newestOver(
  held: AppManagerChat | undefined,
  answered: ManagerChatPageView,
  drawsGaps: boolean,
  cut: boolean,
): AppManagerChat {
  const newest = held === undefined ? undefined : newestSeq(held);

  if (held === undefined || newest === undefined) return answered;
  // Note that a page is cut at the oldest held (`reachingHeld`) only where the chat is read by its own messages, or a thread by its replies; a chat read with its replies among its messages, as a client before them reads it, is laid as it was.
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

  // Note that a gap the page now reads into is narrowed to what lies under it, and one it reads through is closed.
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

/**
 * A page read into one of the chat's gaps, before its `above`, laid inside
 * it: the messages held over the gap, the page's messages newer than those
 * held under it, then those under it; the gap closed where the page reached
 * them or the chat's start, else narrowed to below the page's oldest.
 */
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
  // Note that the page runs unbroken up to the gap, so a message held under it, from the page's oldest or the chat's start, that the page no longer carries is one a rewind elsewhere let go.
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

/**
 * An older page of a chat, read before the `seq` `before` names, laid past
 * the chat held: the messages held, then the page, and where the next older
 * page is read before as the page says. None where the chat held no longer
 * ends at `before`, as after a newer page took its place, or is not held.
 */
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

/** Follows `agentId`'s newest page live until let go, each page laid over the older ones held, drawn with the messages on their way (`drawn`), and told through `answers`, and unanswered where a page could not be read. */
function followChat(
  dependencies: ManagerChatFollowDependencies,
  agentId: string,
  answers: HeldAnswers<AppManagerChat>,
  drawn: (
    agentId: string,
    chat: ManagerChatPageView & Pick<AppManagerChat, "gaps">,
  ) => AppManagerChat,
): Effect.Effect<void> {
  // The account the follow starts for, which every seal names, so one under another's session is refused as signed out.
  const userId = dependencies.accountId();
  /** Whether that account still stands signed in behind an open gate. */
  const stands = () => dependencies.gate() && dependencies.accountId() === userId;

  /** Whether the service last refused the chat for good: an agent the account no longer reaches, or one that is no Manager. */
  let refused = false;

  return pushLive({
    seal: (poll, after) =>
      dependencies.gate() && userId !== undefined
        ? Effect.map(dependencies.seal({ agentId, userId }, poll, after), (sealed) => {
            refused = "failure" in sealed && sealed.failure === AGENT_CALL_FAILURE.NOT_FOUND;

            return sealedOrGone(sealed, stands());
          })
        : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true }),
    decode: (rows) => pageOfRows(rows, dependencies.threadsApart === true),
    // Note that a chat refused for good lets go of what the device kept of it, so a Manager deleted, or one the account no longer reaches, is never drawn again; and that a page over a chat kept from an earlier launch is laid over it as over one read this session, so no row the kept chat drew moves (`withNewestPage`).
    publish: (page, cause) =>
      Effect.sync(() => {
        if (page === undefined) {
          return refused ? answers.refused(cause) : answers.unanswered(cause);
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

/** A thread's replies as laid (`joined`) with the message it stands on beside them, and the asks standing on either, from the page just read first, then those held. */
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

/** A thread held without the message it stands on, as its replies' pages are laid over it. */
function repliesOf(thread: AppManagerChatThread | undefined): AppManagerChat | undefined {
  if (thread === undefined) return undefined;
  const { root: _root, ...replies } = thread;

  return replies;
}

/** Follows the thread `key` names live until let go, each newest page laid over the replies held as a chat's is (`withNewestPage`), a page not reaching them leaving the replies between as a gap, and told through `answers`, after `landed` hears which messages it holds. */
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
    decode: (rows) => Option.map(decodeThreadPage(rows), managerChatThreadPageOf),
    publish: (page, cause) =>
      Effect.sync(() => {
        if (page === undefined) {
          return refused ? answers.refused(cause) : answers.unanswered(cause);
        }

        landed(page);
        const held = answers.rows();
        const { root, ...replies } = page;
        const joined = withNewestPage(repliesOf(held), replies, true, false, true);

        // Note that the newest page is the service's word on the root too, so one a rewind took back is let go with it.
        answers.answered(threadOf(joined, root, page.asks, held?.asks));
      }),
  });
}

/** How many threads keep their newest page across a launch, the oldest opened let go first. */
const KEPT_THREADS = 40;

/** How many Managers keep their threads' runs behind Instant surfaces, and how many threads each keeps, the oldest opened let go first: 40 in all, as kept with it off, ten of them in a Manager a reader works in alone. */
const KEPT_THREAD_RUNS = { MANAGERS: 4, EACH: 10 } as const;

/** A thread's newest page as a launch keeps it, and the older replies under it `room` allows, with the message it stands on and the asks on them. */
function keptThread(thread: AppManagerChatThread, room: number): ManagerChatThreadView {
  const kept = keptOfLength(repliesOf(thread) ?? thread, MANAGER_CHAT_THREAD_PAGE, false, room);

  return threadOf(kept, thread.root, undefined, thread.asks);
}

/**
 * Each thread's newest page kept in `store` across a launch. Note that while
 * Instant surfaces is on in the Manager's workspace (`instant`) the older
 * replies a reader scrolled to are kept too, under a read of their own, as a
 * chat's are (`keptChats`), by the Manager and within it by the thread's
 * root (`keptNested`); version 2 of it lets go of the runs version 1 kept
 * under both ids joined as one key. With it off, a thread is kept as before
 * it, by its agent and root as one string.
 */
function keptThreads(
  store: HeldKeptStore,
  instant: (agentId: string) => boolean,
): HeldKept<ManagerChatThreadKey, AppManagerChatThread> {
  const kept = keptHeld(store, {
    read: "managerChatThread",
    version: 1,
    entries: KEPT_THREADS,
    keyOf: ({ agentId, root }: ManagerChatThreadKey) => JSON.stringify([agentId, root]),
    schema: managerChatThreadViewSchema,
    keptOf: (thread: AppManagerChatThread) => keptThread(thread, 0),
    rowsOf: (page): AppManagerChatThread => page,
  });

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

  const run: HeldKept<ManagerChatThreadKey, AppManagerChatThread> = {
    ...nested,
    keep: (key, thread) =>
      Effect.suspend(() => nested.keep(key, keptThread(thread, KEPT_OLDER_CHARACTERS))),
  };

  const keptOf = (key: ManagerChatThreadKey) => (instant(key.agentId) ? run : kept);

  return {
    loaded: (key) => Effect.suspend(() => keptOf(key).loaded(key)),
    keep: (key, thread) => Effect.suspend(() => keptOf(key).keep(key, thread)),
    forget: (key) => Effect.andThen(run.forget(key), kept.forget(key)),
    // Note that the run kept behind Instant surfaces is drawn only while it is on, so a hold taken while it read as off lays it as it turns on.
    ...turningOf(kept),
    behindExperiment: true,
  };
}

/** `sending` with `message` in its key's place, or after the rest where none stands under its key. */
function withSending(
  sending: readonly ManagerChatSending[],
  message: ManagerChatSending,
): readonly ManagerChatSending[] {
  const at = sending.findIndex((each) => each.clientKey === message.clientKey);

  return at === -1 ? [...sending, message] : sending.with(at, message);
}

/**
 * The held lifetime over every Manager's chat the windows show
 * (`heldSlice`), told whole on its slice: each chat's newest page as its
 * follow last told it with the older pages read past it and the messages on
 * their way, kept where a later read does not answer, and failed where it
 * never answered. A chat let go stops following, its messages standing for
 * a window that steps back to it. One the service refused for good, an
 * agent the account does not reach or one that is no Manager, is told failed
 * and followed no longer until every window lets it go and one holds it anew.
 */
export function heldManagerChats(
  dependencies: ManagerChatFollowDependencies,
): Effect.Effect<HeldManagerChats, never, Scope.Scope> {
  return Effect.gen(function* () {
    const apart = dependencies.threadsApart === true;
    const instant = (agentId: string) => dependencies.instant?.(agentId) === true;
    /** The reader's messages on their way to each chat, by the agent's id, oldest sent first. */
    const sendings = new Map<string, readonly ManagerChatSending[]>();
    const moves = yield* PubSub.unbounded<void>();

    /** `agentId`'s messages on their way as `sending`, told as a move where they moved. */
    const sendingsAre = (agentId: string, sending: readonly ManagerChatSending[]) => {
      if (sending === sendings.get(agentId) || (sending.length === 0 && !sendings.has(agentId))) {
        return;
      }

      if (sending.length === 0) sendings.delete(agentId);
      else sendings.set(agentId, sending);
      PubSub.publishUnsafe(moves, undefined);
    };

    /** `chat` with the messages on their way to it, each whose row it holds, by the key it went under, let go. */
    const drawn = (
      agentId: string,
      chat: ManagerChatPageView & Pick<AppManagerChat, "gaps">,
    ): AppManagerChat => {
      const landed = new Set(chat.messages.map((message) => message.clientKey));

      const was = sendings.get(agentId) ?? [];
      const sending = was.filter((message) => !landed.has(message.clientKey));

      sendingsAre(agentId, sending.length === was.length ? was : sending);
      const { messages, before, gaps, asks } = chat;

      const page = {
        messages,
        ...(before === undefined ? undefined : { before }),
        ...(gaps === undefined || gaps.length === 0 ? undefined : { gaps }),
        ...(asks === undefined ? undefined : { asks }),
      };

      return sending.length === 0 ? page : { ...page, sending };
    };

    const slice = yield* heldSlice<typeof LIVE_READ.MANAGER_CHAT, string>({
      empty: NO_KEYS_HELD,
      path: (agentId) => [agentId],
      gate: dependencies.gate,
      follow: (agentId, answers) => followChat(dependencies, agentId, answers, drawn),
      tell: dependencies.tell,
      pause: true,
      kept:
        dependencies.held === undefined
          ? NOT_STORED
          : keptChats(dependencies.held, drawn, apart, instant),
    });

    // Note that a chat not read yet draws its messages on their way with its first page, so nothing is laid over a chat that holds none.
    const redraw = (agentId: string) => {
      const chat = slice.rowsOf(agentId);

      if (chat !== undefined) slice.lay(agentId, drawn(agentId, chat));
    };

    /** Lets go of `agentId`'s replies on their way whose rows a thread's page holds, as the chat's own page lets go of its messages. */
    const repliesLanded = (agentId: string, page: ManagerChatPageView) => {
      const landed = new Set(page.messages.map((message) => message.clientKey));
      const was = sendings.get(agentId) ?? [];
      const sending = was.filter((message) => !landed.has(message.clientKey));

      if (sending.length === was.length) return;
      sendingsAre(agentId, sending);
      redraw(agentId);
    };

    /** The messages each Manager's threads were held under, by the agent's id, which a write to one of their messages is laid into. */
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
      kept: dependencies.held === undefined ? NOT_STORED : keptThreads(dependencies.held, instant),
    });

    /** Each of `agentId`'s threads held laid anew through `step`, where it moves them, as a write the service took moves the message they hold. */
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

    // Note that the page is polled with no `after`, so its rows come inline at once, and laid only while the thread held still ends where it was asked, as the chat's older page is.
    const threadOlder = (key: ManagerChatThreadKey, before: number) =>
      Effect.gen(function* () {
        const userId = dependencies.accountId();
        const seal = dependencies.sealThread;

        if (!dependencies.gate() || userId === undefined || seal === undefined) {
          return { failure: AGENT_CALL_FAILURE.UNANSWERED };
        }

        const sealed = yield* seal({ agentId: key.agentId, root: key.root, userId, before }, true);

        // Note that an account signed out or switched while the page was read lays nothing of it on the threads the next one holds.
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

        // Note that behind Instant surfaces the page is laid as the service's own answer too (`paged`), so the thread keeps it across a launch.
        const landed = instant(key.agentId)
          ? threads.paged(key, laidOn)
          : layOlder(key, laidOn(threads.rowsOf(key)));

        if (landed) repliesLanded(key.agentId, page.value);

        return { landed };
      });

    /** Lays `thread`, an older page laid on a thread held, as it is drawn: whether one was. */
    const layOlder = (key: ManagerChatThreadKey, thread: AppManagerChatThread | undefined) => {
      if (thread !== undefined) threads.lay(key, thread);

      return thread !== undefined;
    };

    const draw = (agentId: string, message: ManagerChatSending) => {
      sendingsAre(agentId, withSending(sendings.get(agentId) ?? [], message));
      redraw(agentId);
    };

    // Note that the page is polled with no `after`, so its rows come inline at once rather than held for a move.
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

        // Note that behind Instant surfaces the page is laid as the service's own answer too (`paged`), so the chat keeps it across a launch, the messages on their way standing on what is drawn alone, each whose row the page holds let go (`redraw`), as a send that landed while the chat was not read may stand in a gap.
        if (instant(agentId)) {
          const landed = slice.paged(agentId, (held) => {
            const laid = laidOn(held);

            return laid === undefined || held?.sending === undefined
              ? laid
              : { ...laid, sending: held.sending };
          });

          if (landed) redraw(agentId);

          return { landed };
        }

        const laid = laidOn(slice.rowsOf(agentId));

        if (laid !== undefined) slice.lay(agentId, drawn(agentId, laid));

        return { landed: laid !== undefined };
      });

    // Note that a message sent again under its key takes its refused one's place, drawn on its way again in the same draw.
    const sending =
      (send: ChatSend): ChatSend =>
      (params) =>
        Effect.gen(function* () {
          const { agentId, clientKey, text, attachments, threadRoot } = params;
          const sentBy = dependencies.accountId();

          const message: ManagerChatSending = {
            clientKey,
            text,
            ...(attachments === undefined ? undefined : { attachments }),
            ...(threadRoot === undefined ? undefined : { threadRoot }),
            sentAt: dependencies.now(),
            ...(sentBy === undefined ? undefined : { sentBy }),
          };

          draw(agentId, message);

          // Note that a send cut off while it waited to go again stands Not sent, so its line never stands on its way for good.
          const answer = yield* Effect.onInterrupt(send(params), () =>
            Effect.sync(() =>
              draw(agentId, { ...message, refused: { failure: AGENT_CALL_FAILURE.UNANSWERED } }),
            ),
          );

          // Note that a message the service took stands on its way until its row lands, which may be before this answer or after.
          if ("failure" in answer) draw(agentId, { ...message, refused: answer });

          return answer;
        });

    const unsend = ({ agentId, clientKey }: ManagerChatUnsendParams) =>
      Effect.sync(() => {
        const kept = (sendings.get(agentId) ?? []).filter(
          (message) => message.clientKey !== clientKey || message.refused === undefined,
        );

        sendingsAre(agentId, kept);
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

          // Note that a reply's reaction stands in the thread holding it, as the chat's own message's stands in the chat.
          threadsLaid(agentId, (messages) => withReactionPress(messages, press));

          return answer;
        });

    const editing =
      (edit: ChatEdit): ChatEdit =>
      (params) =>
        Effect.gen(function* () {
          const answer = yield* edit(params);
          const { agentId, messageId, text } = params;
          const chat = slice.rowsOf(agentId);

          if ("failure" in answer || !answer.changed) return answer;
          const editedAt = yield* Clock.currentTimeMillis;
          const press = { messageId, text, editedAt };

          if (chat !== undefined) {
            slice.lay(agentId, { ...chat, messages: withEditPress(chat.messages, press) });
          }

          threadsLaid(agentId, (messages) => withEditPress(messages, press));

          return answer;
        });

    const keptSends = () => {
      const reader = dependencies.accountId();

      return [...sendings].flatMap(([agentId, messages]) =>
        messages.flatMap((message) => {
          const kept = message.sentBy === reader ? keptSendOf(agentId, message) : undefined;

          return kept === undefined ? [] : [encodeKeptSend(kept)];
        }),
      );
    };

    // Note that one sent since the host started stands as it is, since it is the newer word.
    const sendsRestored = (account: string, kept: readonly unknown[]) =>
      Effect.sync(() => {
        for (const entry of kept) {
          // Note that an entry of the refused agent messages', or one a build of another shape kept, reads as none and is left alone.
          const decoded = decodeKeptSend(entry);
          const read = Option.isNone(decoded) ? undefined : sendOfKept(decoded.value, account);

          if (read === undefined) continue;
          const [agentId, message] = read;
          const was = sendings.get(agentId) ?? [];

          if (was.some((each) => each.clientKey === message.clientKey)) continue;
          draw(agentId, message);
        }
      });

    // Note that a sign-out lets every message on its way go with the chats, since they are the signed-out account's words, and its database with them.
    const end = Effect.andThen(
      Effect.sync(() => {
        sendings.clear();
        PubSub.publishUnsafe(moves, undefined);
      }),
      Effect.andThen(
        Effect.andThen(
          Effect.sync(() => threadRoots.clear()),
          threads.end,
        ),
        slice.end,
      ),
    );

    return {
      ...slice,
      end,
      threads: { ...threads, older: threadOlder },
      older,
      sending,
      unsend,
      reacting,
      editing,
      keptSends,
      sendsMoved: Stream.fromPubSub(moves),
      sendsRestored,
    };
  });
}
