import {
  cardPutOff,
  type DeckCard,
  type DeckView,
  deckFinished,
} from "@repo/features/inbox-deck-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import { FEED_ENTRY, type FeedManagerThread } from "@repo/features/inbox-feed-model";
import {
  holderTask,
  INBOX_RUN,
  INBOX_RUNS,
  type InboxAnyHolder,
  type InboxRun,
} from "@repo/features/inbox-list-model";
import { isChatPinned, MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import type { ManagerThreadMessage, ManagerThreadView } from "@repo/features/manager-threads-live";
import { writeViaOf, writeViaWords } from "@repo/features/write-via";

export interface MailPick {
  readonly key: string | undefined;
}

export const MAIL_START: MailPick = { key: undefined };

export const MAIL_STEP = {
  NEXT: 1,
  PREVIOUS: -1,
} as const;

export type MailStep = (typeof MAIL_STEP)[keyof typeof MAIL_STEP];

interface Keyed {
  readonly key: string;
}

export interface MailPicked<Item extends Keyed> {
  readonly at: number;
  readonly current: Item | undefined;
  readonly pick: MailPick;
}

function pickAt(items: readonly Keyed[], at: number): MailPick | undefined {
  const item = items[at];

  return item === undefined ? undefined : { key: item.key };
}

export function mailPicked<Item extends Keyed>(
  items: readonly Item[],
  pick: MailPick,
): MailPicked<Item> {
  const at = pick.key === undefined ? -1 : items.findIndex((item) => item.key === pick.key);
  const current = items[at];

  if (current === undefined) {
    return { at: -1, current: undefined, pick: pick.key === undefined ? pick : MAIL_START };
  }

  return { at, current, pick };
}

export function mailPickOf<Item extends Keyed>(
  items: readonly Item[],
  key: string,
): MailPick | undefined {
  return pickAt(
    items,
    items.findIndex((item) => item.key === key),
  );
}

export function mailStep<Item extends Keyed>(
  items: readonly Item[],
  pick: MailPick,
  by: MailStep,
): MailPick | undefined {
  const { at } = mailPicked(items, pick);

  return pickAt(items, at + by);
}

interface Dated extends Keyed {
  readonly activityAt: number;
}

export interface MailHold {
  readonly key: string;
  readonly at: number;
  readonly ahead: ReadonlySet<string>;
}

export function mailHoldOf<Item extends Dated>(
  hold: MailHold | undefined,
  listed: readonly Item[],
  all: readonly Item[],
  pick: MailPick,
): MailHold | undefined {
  if (pick.key === undefined) return undefined;

  if (hold?.key === pick.key) return hold;
  const index = listed.findIndex((each) => each.key === pick.key);
  const item = listed[index] ?? all.find((each) => each.key === pick.key);

  if (item === undefined) return undefined;

  const ahead = listed
    .slice(0, Math.max(index, 0))
    .flatMap((each) => (each.activityAt === item.activityAt ? [each.key] : []));

  return { key: item.key, at: item.activityAt, ahead: new Set(ahead) };
}

export function mailHeld<Item extends Dated>(
  listed: readonly Item[],
  all: readonly Item[],
  hold: MailHold | undefined,
  away: (item: Item) => boolean,
): readonly Item[] {
  if (hold === undefined) return listed;
  const item = all.find((each) => each.key === hold.key);

  if (item === undefined || away(item)) return listed;
  const rest = listed.filter((each) => each.key !== hold.key);

  const below = rest.findIndex(
    (each) =>
      each.activityAt < hold.at || (each.activityAt === hold.at && !hold.ahead.has(each.key)),
  );

  const at = below === -1 ? rest.length : below;

  return [...rest.slice(0, at), item, ...rest.slice(at)];
}

export const MAIL_LATEST = {
  CHAT: "chat",
  ASK: "ask",
} as const;

export type MailLatest<Holder, Item extends InboxRow> =
  | { readonly kind: typeof MAIL_LATEST.CHAT; readonly message: ManagerThreadMessage }
  | { readonly kind: typeof MAIL_LATEST.ASK; readonly holder: Holder; readonly item: Item };

function askSaidAt(item: InboxRow): number {
  return Math.max(-Infinity, ...item.digest.tail.map((message) => message.createdAt));
}

export function mailLatest<Holder, Item extends InboxRow>(
  card: Pick<FeedManagerThread<Holder, Item>, "thread" | "asks">,
): MailLatest<Holder, Item> {
  const { root, askedEarlier, replies } = card.thread;

  const message = [...askedEarlier, ...replies].reduce(
    (newest, each) => (each.createdAt >= newest.createdAt ? each : newest),
    root,
  );

  const [ask] = card.asks.toSorted((one, other) => askSaidAt(other.item) - askSaidAt(one.item));

  return ask === undefined || askSaidAt(ask.item) <= message.createdAt
    ? { kind: MAIL_LATEST.CHAT, message }
    : { kind: MAIL_LATEST.ASK, holder: ask.holder, item: ask.item };
}

const MAIL_WRITER = { YOU: "You" } as const;

export function mailChatWriter(
  message: Pick<
    ManagerThreadMessage,
    "authorKind" | "authorUserId" | "authorName" | "viaClientId" | "viaName"
  >,
  readerId: string | undefined,
): string | undefined {
  if (message.authorKind === MANAGER_CHAT_AUTHOR.AGENT) return undefined;

  const name =
    readerId !== undefined && message.authorUserId === readerId
      ? MAIL_WRITER.YOU
      : message.authorName;

  return `${name}${writeViaWords(writeViaOf(message))}`;
}

type MailRunCard = Keyed &
  (
    | { readonly kind: typeof FEED_ENTRY.TASK_THREAD; readonly holder: InboxAnyHolder }
    | {
        readonly kind: typeof FEED_ENTRY.MANAGER_THREAD;
        readonly thread: Pick<ManagerThreadView, "pinned" | "root" | "askedEarlier" | "replies">;
        readonly asks: readonly { readonly holder: InboxAnyHolder }[];
      }
  );

function taskPinned(holder: InboxAnyHolder): boolean {
  return holderTask(holder)?.pinnedAt !== undefined;
}

function cardPinned(card: MailRunCard): boolean {
  if (card.kind === FEED_ENTRY.TASK_THREAD) return taskPinned(card.holder);
  const { pinned, root, askedEarlier, replies } = card.thread;

  return (
    (pinned ?? [root, ...askedEarlier, ...replies].some(isChatPinned)) ||
    card.asks.some((ask) => taskPinned(ask.holder))
  );
}

export function mailListed<Item extends InboxRow>(
  cards: readonly DeckCard<InboxAnyHolder, Item>[],
  { deck, remaining }: Pick<DeckView<InboxAnyHolder, Item>, "deck" | "remaining">,
  now: number,
): readonly DeckCard<InboxAnyHolder, Item>[] {
  const left = new Set(remaining.map((card) => card.key));

  return cards.filter(
    (card) =>
      left.has(card.key) ||
      (cardPinned(card) && !deckFinished(deck, card.key) && !cardPutOff(card, now)),
  );
}

interface MailRun<Card> {
  readonly run: InboxRun;
  readonly cards: readonly Card[];
  readonly count: number;
  readonly folded: boolean;
}

export interface MailRuns<Card> {
  readonly runs: readonly MailRun<Card>[] | undefined;
  readonly shown: readonly Card[];
}

export function mailRuns<Card extends MailRunCard>(
  cards: readonly Card[],
  folded: readonly InboxRun[],
  kept: string | undefined,
): MailRuns<Card> {
  const pinned = cards.filter((card) => cardPinned(card));

  if (pinned.length === 0) return { runs: undefined, shown: cards };

  const of = {
    [INBOX_RUN.PINNED]: pinned,
    [INBOX_RUN.REST]: cards.filter((card) => !cardPinned(card)),
  };

  const runs = INBOX_RUNS.flatMap((run) => {
    const each = of[run];

    if (each.length === 0) return [];
    const shut = folded.includes(run);

    return [
      {
        run,
        cards: shut ? each.filter((card) => card.key === kept) : each,
        count: each.length,
        folded: shut,
      },
    ];
  });

  return { runs, shown: runs.flatMap((run) => run.cards) };
}
