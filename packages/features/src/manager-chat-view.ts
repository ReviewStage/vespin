import { waitingOnYouWords } from "./agent-approval-model.js";
import { AGENT_PART, type AgentPart, agentParts, isShownSet, isUsageHold } from "./agent-parts.js";
import { isChatSendTool } from "./agent-tools.js";
import type { AgentTranscriptMessage } from "./agent-wire.js";
import { type WordChange, wordChanges } from "./description-diff.js";
import {
  EMOJI_SKIN_TONE,
  type EmojiGroup,
  type EmojiToneOf,
  type EmojiTones,
  emojiInKeptTone,
} from "./emoji-model.js";
import { INBOX_MESSAGE_AUTHOR, type InboxMessage } from "./inbox-wire.js";
import type { ChatLineAnswer } from "./manager-chat-ask.js";
import {
  isOfferedReaction,
  MANAGER_CHAT_AUTHOR,
  MANAGER_CHAT_REACTION,
  type ManagerChatLiveMessage,
  type ManagerChatReaction,
  type ManagerChatReactionCount,
} from "./manager-chat-live.js";
import { slackNameParts, slackTonedName } from "./slack-emoji.js";
import { WORKING_LINE } from "./time-format.js";
import { isAgentTurn } from "./voice-call-lines.js";
import { andList, countWords, IRREVERSIBLE_WORDS, TERM } from "./words.js";

const CHAT_RUN_GAP_MS = 10 * 60 * 1000;

const CHAT_WORK_WORDS = {
  SHOW: "Show work",
  HIDE: "Hide work",
} as const;

export const CHAT_THREAD_WORDS = {
  REPLY: "Reply in thread",
  BOX: "Reply",
  TITLE: "Thread",
  GONE: "This thread is no longer in the chat.",
  READING: "Loading the thread",
  FAILED: "Couldn't load the thread.",
  SLACK: "Slack",
  SLACK_TITLE: "Slack thread",
  DRAFT: "1 draft",
  UNREAD: "Unread",
} as const;

export const CHAT_NEW_WORDS = "New";

const REPLY_NOUN = { one: "reply", many: "replies" } as const;

export interface ChatRunPlace {
  readonly opens: boolean;
  readonly closes: boolean;
}

export interface ManagerChatLine extends ChatLineAnswer {
  readonly message: ManagerChatLiveMessage;
  readonly place: ChatRunPlace;
  readonly work?: string;
}

export interface ChatSendingMark {
  readonly clientKey: string;
  readonly sentAt: number;
  readonly sentBy?: string;
  readonly threadRoot?: string;
  readonly refused?: unknown;
}

interface ChatSendingPlaces {
  readonly messages: ReadonlyMap<string, ChatRunPlace>;
  readonly channel: ReadonlyMap<string, ChatRunPlace>;
}

export interface ManagerChatView {
  readonly messages: readonly ManagerChatLine[];
  readonly top: readonly ManagerChatLine[];
  readonly threads: ReadonlyMap<string, readonly ManagerChatLine[]>;
  readonly sending: ChatSendingPlaces;
  readonly work: ReadonlyMap<string, readonly AgentPart[]>;
  readonly live: readonly AgentPart[];
}

function isWork(part: AgentPart): boolean {
  if (part.kind === AGENT_PART.STEP_START || part.kind === AGENT_PART.ARRIVED) return false;

  return !(part.kind === AGENT_PART.TOOL && (isChatSendTool(part.tool) || isShownSet(part)));
}

export const CHAT_RUN_ALONE: ChatRunPlace = { opens: true, closes: true };

export const CHAT_LANDING = {
  CHAT: "chat",
  THREAD: "thread",
  UNREAD: "unread",
} as const;

export type ChatLanding =
  | { readonly kind: typeof CHAT_LANDING.CHAT }
  | { readonly kind: typeof CHAT_LANDING.THREAD; readonly root: string }
  | { readonly kind: typeof CHAT_LANDING.UNREAD };

export function chatMessageLanding(
  view: ManagerChatView,
  messageId: string,
  rootOf?: (messageId: string) => string | undefined,
): ChatLanding {
  if (view.top.some((line) => line.message.id === messageId)) return { kind: CHAT_LANDING.CHAT };

  const root =
    view.messages.find((line) => line.message.id === messageId)?.message.threadRoot ??
    view.top.find((line) => line.message.thread?.asked.includes(messageId) === true)?.message.id ??
    rootOf?.(messageId);

  return root === undefined || root === null
    ? { kind: CHAT_LANDING.UNREAD }
    : { kind: CHAT_LANDING.THREAD, root };
}

export type ChatRunMark = Pick<
  ManagerChatLiveMessage,
  | "authorKind"
  | "authorUserId"
  | "createdAt"
  | "slackMirrored"
  | "slackWritten"
  | "slackMessageUrl"
  | "viaClientId"
> & {
  readonly authorHandle?: string | undefined;
};

function sameSender(a: ChatRunMark, b: ChatRunMark): boolean {
  if (a.authorKind !== b.authorKind) return false;

  if (a.authorUserId !== null && b.authorUserId !== null) return a.authorUserId === b.authorUserId;

  if (a.authorHandle !== undefined && b.authorHandle !== undefined) {
    return a.authorHandle === b.authorHandle;
  }

  return a.authorKind === MANAGER_CHAT_AUTHOR.AGENT;
}

function slackMarked(mark: ChatRunMark): boolean {
  return mark.slackWritten === true || mark.slackMessageUrl !== undefined;
}

function continuesRun(before: ChatRunMark, next: ChatRunMark): boolean {
  if (next.slackMirrored === true) return false;

  if (slackMarked(before) || slackMarked(next)) return false;

  if ((before.viaClientId ?? null) !== (next.viaClientId ?? null)) return false;

  return sameSender(before, next) && next.createdAt - before.createdAt <= CHAT_RUN_GAP_MS;
}

function sendingMark(message: ChatSendingMark): ChatRunMark | undefined {
  if (message.refused !== undefined) return undefined;

  return {
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: message.sentBy ?? null,
    createdAt: message.sentAt,
  };
}

export function inboxRunMark(message: InboxMessage): ChatRunMark {
  return message.author === INBOX_MESSAGE_AUTHOR.MEMBER
    ? {
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: message.slackAuthor === undefined ? (message.member?.userId ?? null) : null,
        createdAt: message.createdAt,
        viaClientId: message.via?.clientId ?? null,
      }
    : { authorKind: MANAGER_CHAT_AUTHOR.AGENT, authorUserId: null, createdAt: message.createdAt };
}

export function chatRunOpens(drawn: readonly (ChatRunMark | undefined)[]): readonly boolean[] {
  return drawn.map((mark, index) => {
    const before = drawn[index - 1];

    return mark === undefined || before === undefined || !continuesRun(before, mark);
  });
}

function placesOf(run: readonly (ChatRunMark | undefined)[]): readonly ChatRunPlace[] {
  return run.map((mark, index) => {
    const before = run[index - 1];
    const after = run[index + 1];

    if (mark === undefined) return CHAT_RUN_ALONE;

    return {
      opens: before === undefined || !continuesRun(before, mark),
      closes: after === undefined || !continuesRun(mark, after),
    };
  });
}

export function chatSendingPlaces(
  before: ChatRunMark | undefined,
  sending: readonly ChatSendingMark[],
): ReadonlyMap<string, ChatRunPlace> {
  const held = before === undefined ? [] : [before];
  const places = placesOf([...held, ...sending.map(sendingMark)]);

  return new Map(
    sending.map((message, index) => [
      message.clientKey,
      places[held.length + index] ?? CHAT_RUN_ALONE,
    ]),
  );
}

function turnWork(
  transcript: readonly AgentTranscriptMessage[],
  running: string | undefined,
  holdDocked: boolean,
): Pick<ManagerChatView, "work" | "live"> {
  const work = new Map<string, readonly AgentPart[]>();
  let live: readonly AgentPart[] = [];

  for (const message of transcript) {
    if (!isAgentTurn(message)) continue;

    const parts = agentParts(message).filter(
      (part) => isWork(part) && !(holdDocked && isUsageHold(part)),
    );

    if (message.id === running) live = parts;
    else if (parts.length > 0) work.set(message.id, parts);
  }

  return { work, live };
}

export function repliesWords(count: number): string {
  return countWords(count, REPLY_NOUN);
}

export function threadButtonWords(count: number, drafted: boolean, open = false): string {
  const showDraft = drafted && !open;

  if (!showDraft) return count === 0 ? CHAT_THREAD_WORDS.REPLY : repliesWords(count);

  return count === 0
    ? CHAT_THREAD_WORDS.DRAFT
    : `${repliesWords(count)} & ${CHAT_THREAD_WORDS.DRAFT}`;
}

export const MANAGER_CHAT_REACTION_FACES = {
  [MANAGER_CHAT_REACTION.THUMBS_UP]: {
    emoji: "👍",
    name: "thumbs up",
    press: "Thumbs up",
    tones: {
      [EMOJI_SKIN_TONE.LIGHT]: "👍🏻",
      [EMOJI_SKIN_TONE.MEDIUM_LIGHT]: "👍🏼",
      [EMOJI_SKIN_TONE.MEDIUM]: "👍🏽",
      [EMOJI_SKIN_TONE.MEDIUM_DARK]: "👍🏾",
      [EMOJI_SKIN_TONE.DARK]: "👍🏿",
    },
  },
  [MANAGER_CHAT_REACTION.THUMBS_DOWN]: {
    emoji: "👎",
    name: "thumbs down",
    press: "Thumbs down",
    tones: {
      [EMOJI_SKIN_TONE.LIGHT]: "👎🏻",
      [EMOJI_SKIN_TONE.MEDIUM_LIGHT]: "👎🏼",
      [EMOJI_SKIN_TONE.MEDIUM]: "👎🏽",
      [EMOJI_SKIN_TONE.MEDIUM_DARK]: "👎🏾",
      [EMOJI_SKIN_TONE.DARK]: "👎🏿",
    },
  },
} as const satisfies Record<
  ManagerChatReaction,
  {
    readonly emoji: string;
    readonly name: string;
    readonly press: string;
    readonly tones: EmojiTones;
  }
>;

export const CHAT_REACTION_REFUSED_WORDS = "Couldn't react to the message.";

export const CHAT_PIN_WORDS = {
  PIN: "Pin message",
  UNPIN: "Unpin message",
  PINNED: "Pinned",
  PINNED_BY: "Pinned by",
  PIN_REFUSED: "Couldn't pin the message.",
  UNPIN_REFUSED: "Couldn't unpin the message.",
} as const;

export const CHAT_THREAD_RESOLVE_WORDS = {
  RESOLVE: "Resolve thread",
  REOPEN: "Reopen thread",
  REOPEN_SHORT: "Reopen",
  RESOLVED: "Resolved",
} as const;

export function resolvedThreadsWords(count: number): string {
  return countWords(count, { one: "resolved thread", many: "resolved threads" });
}

export const CHAT_THREAD_DELETE_WORDS = {
  THREAD: "Delete thread",
  MESSAGE: "Delete message",
  THREAD_TITLE: "Delete this thread?",
  MESSAGE_TITLE: "Delete this message?",
  RUNNING: "Deleting",
  REFUSED: "Couldn't delete the thread.",
  AGENT_KEEPS: "The agent keeps what it already read, and is told it was deleted.",
} as const;

export function chatThreadDeleteBody(replies: number): string {
  const gone =
    replies === 0
      ? "The message is deleted for everyone."
      : `The opening message and its ${countWords(replies, TERM.REPLY)} are deleted for everyone.`;

  return `${gone} ${CHAT_THREAD_DELETE_WORDS.AGENT_KEEPS} ${IRREVERSIBLE_WORDS}`;
}

export const CHAT_PINS_TAB_WORDS = {
  TAB: "Pinned",
  EMPTY_TITLE: "No pinned messages",
  EMPTY: "Pin a message to keep it here.",
  UNPIN: "Unpin thread",
} as const;

export function chatPinnedWords(message: {
  readonly pinnedAt?: number | null | undefined;
  readonly pinnedByName?: string | null | undefined;
}): string | undefined {
  if (message.pinnedAt === undefined || message.pinnedAt === null) return undefined;
  const name = message.pinnedByName;

  return name === null || name === undefined || name === ""
    ? CHAT_PIN_WORDS.PINNED
    : CHAT_PIN_WORDS.PINNED_BY;
}

export const EDIT_HISTORY_READ = {
  READING: "reading",
  FAILED: "failed",
  READ: "read",
} as const;

export interface EditVersion {
  readonly text: string;
  readonly writtenAt: number;
  readonly by?: string | undefined;
  readonly deleted?: { readonly by: string | undefined } | undefined;
}

export type EditHistoryRead =
  | { readonly state: typeof EDIT_HISTORY_READ.READING }
  | { readonly state: typeof EDIT_HISTORY_READ.FAILED }
  | { readonly state: typeof EDIT_HISTORY_READ.READ; readonly versions: readonly EditVersion[] };

export interface EditHistoryQuery {
  readonly isFetching: boolean;
  readonly isError: boolean;
  readonly versions: readonly EditVersion[] | undefined;
  readonly refused?: boolean | undefined;
}

export function editHistoryRead(query: EditHistoryQuery): EditHistoryRead {
  const failed = query.isError || query.refused === true;

  if (query.isFetching || (!failed && query.versions === undefined)) {
    return { state: EDIT_HISTORY_READ.READING };
  }

  return query.versions === undefined
    ? { state: EDIT_HISTORY_READ.FAILED }
    : { state: EDIT_HISTORY_READ.READ, versions: query.versions };
}

export function editHistoryVersions(
  current: EditVersion,
  earlier: readonly EditVersion[],
): readonly EditVersion[] {
  return earlier.length === 0 ? [] : [current, ...earlier];
}

export function editVersionChanges(
  versions: readonly EditVersion[],
  at: number,
): readonly WordChange[] | undefined {
  const version = versions[at];
  const before = versions[at + 1];

  if (version === undefined || before === undefined) return undefined;

  if (version.deleted !== undefined || before.deleted !== undefined) return undefined;

  return wordChanges(before.text, version.text);
}

export const CHAT_EDIT_WORDS = {
  EDITED: "(edited)",
  SAVE: "Save",
  CANCEL: "Cancel",
  REFUSED: "Couldn't edit the message.",
  HISTORY: "Edit history",
  HISTORY_SHOW: "Edited. Show earlier versions",
  HISTORY_FAILED: "Couldn't load the earlier versions.",
  HISTORY_NONE: "No earlier versions were kept for this message.",
  HISTORY_CURRENT: "Current",
  HISTORY_ORIGINAL: "Original",
  HISTORY_DELETED: "This version was deleted.",
  HISTORY_DIFF: "Diff",
  HISTORY_FULL: "Full",
  HISTORY_VIEW: "Version view",
  HISTORY_CLOSE: "Close",
  HISTORY_OLDER: "Older version",
  HISTORY_NEWER: "Newer version",
} as const;

export function editVersionDeletedWords(by: string | undefined): string {
  return by === undefined ? CHAT_EDIT_WORDS.HISTORY_DELETED : `${by} deleted this version.`;
}

export const CHAT_ADD_REACTION_WORDS = "Add reaction";

export const CHAT_REACTION_PICKER_WORDS = {
  SEARCH: "Search emoji",
  LEGEND: "Emoji",
  QUICK: "Quick reactions",
} as const;

export const CHAT_QUICK_REACTIONS: EmojiGroup = {
  name: CHAT_REACTION_PICKER_WORDS.QUICK,
  emojis: Object.values(MANAGER_CHAT_REACTION_FACES).map(({ emoji, name, tones }) => ({
    emoji,
    name,
    tones,
    terms: [],
    words: [],
  })),
};

export interface ChatQuickReaction {
  readonly kind: string;
  readonly emoji: string;
  readonly press: string;
}

export function chatQuickReaction(
  offered: ManagerChatReaction,
  tones: EmojiToneOf,
): ChatQuickReaction {
  const face = MANAGER_CHAT_REACTION_FACES[offered];

  return {
    kind: slackTonedName(offered, tones.get(face.emoji) ?? EMOJI_SKIN_TONE.DEFAULT),
    emoji: emojiInKeptTone(face, tones),
    press: face.press,
  };
}

export const CHAT_REACTION_UNNAMED_WORDS = "That emoji can't be a reaction.";

const OTHER_NOUN = { one: "other", many: "others" } as const;

function slackName(kind: string): string {
  return `:${kind}:`;
}

export function chatReactionEmoji({
  kind,
  emoji,
}: Pick<ManagerChatReactionCount, "kind" | "emoji">): string {
  if (isOfferedReaction(kind)) return MANAGER_CHAT_REACTION_FACES[kind].emoji;

  return emoji ?? slackName(kind);
}

const YOU = "You";

export function chatReactionOthers({
  count,
  reacted,
  by,
}: ManagerChatReactionCount): string | undefined {
  const rest = count - (reacted ? 1 : 0) - (by?.length ?? 0);

  return rest > 0 ? countWords(rest, OTHER_NOUN) : undefined;
}

function chatReactionGivers({ count, reacted, by }: ManagerChatReactionCount): string {
  const named = [...(reacted ? [YOU] : []), ...(by ?? [])];

  const rest = count - named.length;

  if (named.length === 0) return String(count);

  if (rest <= 0) return andList(named);

  return andList([...named, countWords(rest, OTHER_NOUN)]);
}

function chatReactionName(kind: string): string {
  const { base } = slackNameParts(kind);

  return isOfferedReaction(base) ? MANAGER_CHAT_REACTION_FACES[base].name : slackName(base);
}

export function chatReactionWords(reaction: ManagerChatReactionCount): string {
  return `${chatReactionGivers(reaction)} reacted with ${chatReactionName(reaction.kind)}`;
}

export interface ChatReactionCard {
  readonly who: string;
  readonly what: string;
}

export function chatReactionCard(reaction: ManagerChatReactionCount): ChatReactionCard {
  const { base } = slackNameParts(reaction.kind);

  return { who: chatReactionGivers(reaction), what: `reacted with ${slackName(base)}` };
}

export function chatWorkWords(shown: boolean): string {
  return shown ? CHAT_WORK_WORDS.HIDE : CHAT_WORK_WORDS.SHOW;
}

export interface ManagerWorkingLine {
  readonly words: string;
  readonly waiting: boolean;
  readonly work: boolean;
}

function managerWorkingWords(name: string): string {
  return name === "" ? WORKING_LINE : `${name} is working…`;
}

export function managerWorkingLine(
  view: Pick<ManagerChatView, "live">,
  standing: {
    readonly working: boolean;
    readonly name: string;
    readonly waiting: number;
    readonly phase?: string | undefined;
  },
): ManagerWorkingLine | undefined {
  if (!standing.working) return undefined;
  const work = view.live.length > 0;

  if (standing.waiting > 0)
    return { words: waitingOnYouWords(standing.waiting), waiting: true, work };

  return { words: standing.phase ?? managerWorkingWords(standing.name), waiting: false, work };
}

export function managerChatView(
  rows: readonly ManagerChatLiveMessage[],
  transcript: readonly AgentTranscriptMessage[],
  options: {
    readonly running: string | undefined;
    readonly sending?: readonly ChatSendingMark[];
    readonly workAt?: Map<string, string> | undefined;
    readonly holdDocked?: boolean;
  },
): ManagerChatView {
  const { work, live } = turnWork(transcript, options.running, options.holdDocked === true);
  const ordered = rows.toReversed();
  const firstOfTurn = new Map<string, ManagerChatLiveMessage>();
  const held = options.workAt;
  const byId = held === undefined ? undefined : new Map(rows.map((row) => [row.id, row] as const));

  for (const message of ordered) {
    if (message.authorKind !== MANAGER_CHAT_AUTHOR.AGENT || message.turnId === null) continue;

    if (!firstOfTurn.has(message.turnId)) {
      const drawn = byId?.get(held?.get(message.turnId) ?? "");
      firstOfTurn.set(message.turnId, drawn ?? message);
    }
  }

  for (const [turn, message] of work.size === 0 ? [] : firstOfTurn) {
    if (work.has(turn) && held?.has(turn) === false) held.set(turn, message.id);
  }

  const going = options.sending ?? [];

  const sending = {
    messages: new Map<string, ChatRunPlace>(),
    channel: new Map<string, ChatRunPlace>(),
  };

  const linesOf = (
    run: readonly ManagerChatLiveMessage[],
    placed: Map<string, ChatRunPlace>,
    after: readonly ChatSendingMark[] = [],
  ): readonly ManagerChatLine[] => {
    const places = placesOf([...run, ...after.map(sendingMark)]);

    for (const [key, place] of chatSendingPlaces(run.at(-1), after)) placed.set(key, place);

    return run.map((message, index): ManagerChatLine => {
      const place = places[index] ?? CHAT_RUN_ALONE;
      const turn = message.turnId;
      const opener = turn !== null && firstOfTurn.get(turn) === message && work.has(turn);

      return opener ? { message, place, work: turn } : { message, place };
    });
  };

  const top = ordered.filter((message) => message.threadRoot === null);
  const replies = new Map<string, ManagerChatLiveMessage[]>();
  const repliesGoing = new Map<string, ChatSendingMark[]>();

  for (const message of ordered) {
    if (message.threadRoot === null) continue;
    replies.set(message.threadRoot, [...(replies.get(message.threadRoot) ?? []), message]);
  }

  for (const message of going) {
    if (message.threadRoot === undefined) continue;
    repliesGoing.set(message.threadRoot, [
      ...(repliesGoing.get(message.threadRoot) ?? []),
      message,
    ]);
  }

  const threads = new Map(
    [...replies].map(([root, thread]) => [
      root,
      linesOf(thread, sending.channel, repliesGoing.get(root)),
    ]),
  );

  for (const [root, replying] of repliesGoing) {
    if (!replies.has(root)) linesOf([], sending.channel, replying);
  }

  const topGoing = going.filter((message) => message.threadRoot === undefined);
  const topLines = linesOf(top, sending.channel, topGoing);

  return {
    messages: linesOf(ordered, sending.messages, going),
    top: topLines,
    threads,
    sending,
    work,
    live,
  };
}
