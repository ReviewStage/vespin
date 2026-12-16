import { type DeckCard, deckCardAsk } from "@repo/features/inbox-deck-model";
import type { InboxRow } from "@repo/features/inbox-digest";
import type { FeedManagerThread } from "@repo/features/inbox-feed-model";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import type { ManagerThreadMessage } from "@repo/features/manager-threads-live";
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

export function mailListed<Holder, Item extends InboxRow>(
  cards: readonly DeckCard<Holder, Item>[],
  reading: string | undefined,
): readonly DeckCard<Holder, Item>[] {
  return cards.filter(
    (card) =>
      card.key === reading ||
      card.unread ||
      card.need !== undefined ||
      deckCardAsk(card) !== undefined,
  );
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
  pick: MailPick,
): MailHold | undefined {
  if (pick.key === undefined) return undefined;

  if (hold?.key === pick.key) return hold;
  const index = listed.findIndex((each) => each.key === pick.key);
  const item = listed[index];

  if (item === undefined) return undefined;

  const ahead = listed
    .slice(0, index)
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
