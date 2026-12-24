import type { InboxRow } from "./inbox-digest.js";
import {
  FEED_ENTRY,
  FEED_NEED,
  type FeedAgent,
  type FeedEntry,
  type FeedManagerThread,
  type FeedTaskThread,
} from "./inbox-feed-model.js";
import { inboxItemPutOff, isUnread } from "./inbox-list-model.js";
import { INBOX_STATUS } from "./inbox-wire.js";
import type { ManagerThreadView } from "./manager-threads-live.js";

export type DeckCard<Holder, Item extends InboxRow> =
  | FeedTaskThread<Holder, Item>
  | FeedManagerThread<Holder, Item>;

interface DeckStanding {
  readonly ask: string | undefined;
  readonly open: boolean;
}

interface DeckHandled {
  readonly ask: string | undefined;
  readonly closed: boolean;
  readonly through: number;
}

export interface InboxDeck {
  readonly order: readonly string[];
  readonly admitted: ReadonlyMap<string, DeckStanding>;
  readonly handled: ReadonlyMap<string, DeckHandled>;
  readonly shown: ReadonlySet<string>;
  readonly skipped: ReadonlyMap<string, string | undefined>;
  readonly passSettled: ReadonlySet<string>;
}

export const EMPTY_INBOX_DECK: InboxDeck = {
  order: [],
  admitted: new Map(),
  handled: new Map(),
  shown: new Set(),
  skipped: new Map(),
  passSettled: new Set(),
};

export interface DeckPass {
  readonly done: number;
  readonly skipped: number;
  readonly ended: boolean;
}

export interface DeckPlace {
  readonly key: string | undefined;
  readonly index: number;
}

export const DECK_START: DeckPlace = { key: undefined, index: 0 };

export const DECK_DONE = {
  RESOLVE: "resolve",
  READ: "read",
} as const;

export type DeckDone<Item extends InboxRow> =
  | { readonly kind: typeof DECK_DONE.RESOLVE; readonly items: readonly Item[] }
  | {
      readonly kind: typeof DECK_DONE.READ;
      readonly items: readonly Item[];
      readonly thread: ManagerThreadView | undefined;
    };

export interface DeckView<Holder, Item extends InboxRow> {
  readonly deck: InboxDeck;
  readonly remaining: readonly DeckCard<Holder, Item>[];
  readonly at: number;
  readonly current: DeckCard<Holder, Item> | undefined;
  readonly place: DeckPlace;
  readonly settled: number;
  readonly settledKeys: ReadonlySet<string>;
  readonly whole: number;
  readonly pass: DeckPass;
}

export function deckCards<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entries: readonly FeedEntry<Holder, Item, Agent>[],
): readonly DeckCard<Holder, Item>[] {
  return entries.flatMap((entry) => {
    const card = deckCardOf(entry);

    return card === undefined ? [] : [card];
  });
}

function deckCardOf<Holder, Item extends InboxRow, Agent extends FeedAgent>(
  entry: FeedEntry<Holder, Item, Agent>,
): DeckCard<Holder, Item> | undefined {
  return entry.kind === FEED_ENTRY.AGENT_FAILED ? undefined : entry;
}

function deckCardItems<Holder, Item extends InboxRow>(
  card: DeckCard<Holder, Item>,
): readonly Item[] {
  return card.kind === FEED_ENTRY.TASK_THREAD ? [card.item] : card.asks.map(({ item }) => item);
}

function openItems<Item extends InboxRow>(items: readonly Item[]): readonly Item[] {
  return items.filter((item) => item.status === INBOX_STATUS.OPEN);
}

function deckCardAsk<Holder, Item extends InboxRow>(
  card: DeckCard<Holder, Item>,
): string | undefined {
  const asks = openItems(deckCardItems(card)).flatMap((item) => item.digest.openAsks);

  return asks.toSorted((a, b) => b.createdAt - a.createdAt)[0]?.id;
}

function cardOpen<Holder, Item extends InboxRow>(card: DeckCard<Holder, Item>): boolean {
  return openItems(deckCardItems(card)).length > 0;
}

function threadReminderAhead(thread: ManagerThreadView, now: number): boolean {
  const { remindAt, remindThrough, lastActivityAt } = thread;

  return (
    remindAt !== null &&
    remindAt > now &&
    (remindThrough === null || lastActivityAt <= remindThrough)
  );
}

export function cardPutOff<Holder, Item extends InboxRow>(
  card: DeckCard<Holder, Item>,
  now: number,
): boolean {
  if (card.kind === FEED_ENTRY.TASK_THREAD) return inboxItemPutOff(card.item, now);

  if (threadReminderAhead(card.thread, now)) return true;

  return card.thread.setAside === true && card.need !== FEED_NEED.ASK;
}

function standingOf<Holder, Item extends InboxRow>(card: DeckCard<Holder, Item>): DeckStanding {
  return { ask: deckCardAsk(card), open: cardOpen(card) };
}

function handledNow<Holder, Item extends InboxRow>(
  deck: InboxDeck,
  card: DeckCard<Holder, Item>,
): boolean {
  const handled = deck.handled.get(card.key);

  return (
    handled !== undefined && handled.ask === deckCardAsk(card) && card.activityAt <= handled.through
  );
}

export function deckFinished<Holder, Item extends InboxRow>(
  deck: InboxDeck,
  card: DeckCard<Holder, Item>,
): boolean {
  const handled = deck.handled.get(card.key);

  return handled !== undefined && (handled.closed || card.activityAt <= handled.through);
}

function skippedNow<Holder, Item extends InboxRow>(
  deck: InboxDeck,
  card: DeckCard<Holder, Item>,
): boolean {
  return deck.skipped.has(card.key) && deck.skipped.get(card.key) === deckCardAsk(card);
}

function unskippedFrom<Holder, Item extends InboxRow>(
  deck: InboxDeck,
  remaining: readonly DeckCard<Holder, Item>[],
  at: number,
): number | undefined {
  const turns = remaining.map((_, step) => (at + step) % remaining.length);

  return turns.find((index) => {
    const card = remaining[index];

    return card !== undefined && !skippedNow(deck, card);
  });
}

function wanted<Holder, Item extends InboxRow>(card: DeckCard<Holder, Item>): boolean {
  return card.unread || card.need !== undefined || deckCardAsk(card) !== undefined;
}

function actionable<Holder, Item extends InboxRow>(
  card: DeckCard<Holder, Item>,
  now: number,
): boolean {
  return !cardPutOff(card, now) && wanted(card);
}

function settledSinceAdmitted<Holder, Item extends InboxRow>(
  deck: InboxDeck,
  card: DeckCard<Holder, Item>,
): boolean {
  const standing = deck.admitted.get(card.key);

  if (standing === undefined) return false;

  if (standing.open && !cardOpen(card)) return true;

  return standing.ask !== undefined && deckCardAsk(card) === undefined;
}

function deckLets<Holder, Item extends InboxRow>(
  deck: InboxDeck,
  card: DeckCard<Holder, Item>,
  now: number,
  holding: string | undefined,
): boolean {
  if (handledNow(deck, card)) return true;

  if (card.key === holding) return false;

  if (settledSinceAdmitted(deck, card) && !card.unread) return true;

  return !wanted(card) && !cardPutOff(card, now);
}

function deckGrown<Holder, Item extends InboxRow>(
  deck: InboxDeck,
  ordered: readonly DeckCard<Holder, Item>[],
  now: number,
): InboxDeck {
  const fresh = ordered.filter(
    (card) => !deck.admitted.has(card.key) && !handledNow(deck, card) && actionable(card, now),
  );

  const asking = ordered.filter((card) => {
    const standing = deck.admitted.get(card.key);
    const ask = deckCardAsk(card);

    return standing !== undefined && ask !== undefined && ask !== standing.ask;
  });

  if (fresh.length === 0 && asking.length === 0) return deck;
  const admitted = new Map(deck.admitted);

  for (const card of [...fresh, ...asking]) admitted.set(card.key, standingOf(card));

  return { ...deck, order: [...deck.order, ...fresh.map((card) => card.key)], admitted };
}

function deckRemaining<Holder, Item extends InboxRow>(
  deck: InboxDeck,
  cards: readonly DeckCard<Holder, Item>[],
  now: number,
  holding: string | undefined,
): readonly DeckCard<Holder, Item>[] {
  const byKey = new Map(cards.map((card) => [card.key, card] as const));

  return deck.order.flatMap((key) => {
    const card = byKey.get(key);

    if (card === undefined || deckLets(deck, card, now, holding)) return [];

    return cardPutOff(card, now) ? [] : [card];
  });
}

function deckPlaceAt<Holder, Item extends InboxRow>(
  remaining: readonly DeckCard<Holder, Item>[],
  place: DeckPlace,
): number {
  const pinned = remaining.findIndex((card) => card.key === place.key);

  return pinned === -1 ? Math.min(place.index, Math.max(0, remaining.length - 1)) : pinned;
}

interface DeckRequeued<Holder, Item extends InboxRow> {
  readonly deck: InboxDeck;
  readonly remaining: readonly DeckCard<Holder, Item>[];
}

function deckRequeued<Holder, Item extends InboxRow>(
  deck: InboxDeck,
  grown: InboxDeck,
  remaining: readonly DeckCard<Holder, Item>[],
): DeckRequeued<Holder, Item> {
  const known = new Set(deck.order);

  const back = new Set(
    remaining.flatMap(({ key }) => (known.has(key) && !deck.shown.has(key) ? [key] : [])),
  );

  if (back.size === 0) return { deck: grown, remaining };

  return {
    deck: { ...grown, order: [...grown.order.filter((key) => !back.has(key)), ...back] },
    remaining: [
      ...remaining.filter((card) => !back.has(card.key)),
      ...remaining.filter((card) => back.has(card.key)),
    ],
  };
}

function deckShown<Holder, Item extends InboxRow>(
  deck: InboxDeck,
  remaining: readonly DeckCard<Holder, Item>[],
): InboxDeck {
  const same =
    remaining.length === deck.shown.size && remaining.every((card) => deck.shown.has(card.key));

  return same ? deck : { ...deck, shown: new Set(remaining.map((card) => card.key)) };
}

export function deckView<Holder, Item extends InboxRow>(
  deck: InboxDeck,
  ordered: readonly DeckCard<Holder, Item>[],
  place: DeckPlace,
  now: number,
  holding?: string,
): DeckView<Holder, Item> {
  const grown = deckGrown(deck, ordered, now);
  const requeued = deckRequeued(deck, grown, deckRemaining(grown, ordered, now, holding));
  const { remaining } = requeued;
  const settledKeys = deckSettledKeys(grown, ordered, now, holding);
  const next = deckPassTidied(deckShown(requeued.deck, remaining), settledKeys);
  const placed = deckPlaceAt(remaining, place);
  const unskipped = unskippedFrom(next, remaining, placed);
  const at = unskipped ?? placed;
  const current = unskipped === undefined ? undefined : remaining[unskipped];
  const settled = next.order.length - remaining.length;
  const skipped = remaining.filter((card) => skippedNow(next, card)).length;

  return {
    deck: next,
    remaining,
    at,
    current,
    place: current === undefined ? place : pinnedPlace(place, current.key, at),
    settled,
    settledKeys,
    whole: next.order.length,
    pass: {
      done: [...settledKeys].filter((key) => !next.passSettled.has(key)).length,
      skipped,
      ended: current === undefined && remaining.length > 0,
    },
  };
}

export function deckSkipped<Holder, Item extends InboxRow>(
  deck: InboxDeck,
  card: DeckCard<Holder, Item>,
): InboxDeck {
  return { ...deck, skipped: new Map(deck.skipped).set(card.key, deckCardAsk(card)) };
}

export function deckPassAgain<Holder, Item extends InboxRow>(
  view: DeckView<Holder, Item>,
): InboxDeck {
  return { ...view.deck, skipped: new Map(), passSettled: view.settledKeys };
}

function deckSettledKeys<Holder, Item extends InboxRow>(
  deck: InboxDeck,
  cards: readonly DeckCard<Holder, Item>[],
  now: number,
  holding: string | undefined,
): ReadonlySet<string> {
  const byKey = new Map(cards.map((card) => [card.key, card] as const));

  return new Set(
    deck.order.filter((key) => {
      const card = byKey.get(key);

      return card !== undefined && deckLets(deck, card, now, holding);
    }),
  );
}

function deckPassTidied(deck: InboxDeck, settledKeys: ReadonlySet<string>): InboxDeck {
  const staleSkip = [...deck.skipped.keys()].some((key) => settledKeys.has(key));
  const reopened = [...deck.passSettled].some((key) => !settledKeys.has(key));

  if (!staleSkip && !reopened) return deck;

  return {
    ...deck,
    skipped: new Map([...deck.skipped].filter(([key]) => !settledKeys.has(key))),
    passSettled: new Set([...deck.passSettled].filter((key) => settledKeys.has(key))),
  };
}

function pinnedPlace(place: DeckPlace, key: string, index: number): DeckPlace {
  return place.key === key && place.index === index ? place : { key, index };
}

export function deckStep<Holder, Item extends InboxRow>(
  remaining: readonly DeckCard<Holder, Item>[],
  at: number,
  by: 1 | -1,
): DeckPlace | undefined {
  if (remaining.length === 0) return undefined;

  return deckPlaceOf(remaining, (at + by + remaining.length) % remaining.length);
}

export function deckPlaceOf<Holder, Item extends InboxRow>(
  remaining: readonly DeckCard<Holder, Item>[],
  index: number,
): DeckPlace | undefined {
  const card = remaining[index];

  return card === undefined ? undefined : { key: card.key, index };
}

export function deckDone<Holder, Item extends InboxRow>(
  card: DeckCard<Holder, Item>,
): DeckDone<Item> {
  const open = openItems(deckCardItems(card));

  if (open.length > 0) return { kind: DECK_DONE.RESOLVE, items: open };

  return {
    kind: DECK_DONE.READ,
    items: deckCardItems(card).filter(isUnread),
    thread: card.kind === FEED_ENTRY.MANAGER_THREAD && card.thread.unread ? card.thread : undefined,
  };
}

export function deckSendFinishes<Holder, Item extends InboxRow>(
  card: DeckCard<Holder, Item>,
  answered: string | undefined,
): boolean {
  return openItems(deckCardItems(card)).every((item) => item.id === answered);
}

export function deckCardSent<Holder, Item extends InboxRow>(
  card: DeckCard<Holder, Item>,
  sent: Item,
): DeckCard<Holder, Item> {
  if (card.kind === FEED_ENTRY.TASK_THREAD) {
    return card.item.id === sent.id ? { ...card, item: sent } : card;
  }

  return {
    ...card,
    asks: card.asks.map((ask) => (ask.item.id === sent.id ? { ...ask, item: sent } : ask)),
  };
}

export function deckHandled<Holder, Item extends InboxRow>(
  deck: InboxDeck,
  card: DeckCard<Holder, Item>,
  through: number = card.activityAt,
): InboxDeck {
  const handled = {
    ask: deckCardAsk(card),
    closed: cardOpen(card),
    through: Math.max(card.activityAt, through),
  };

  return { ...deck, handled: new Map(deck.handled).set(card.key, handled) };
}

export function deckUnhandled<Holder, Item extends InboxRow>(
  deck: InboxDeck,
  card: DeckCard<Holder, Item>,
): InboxDeck {
  if (!deck.handled.has(card.key)) return deck;
  const handled = new Map(deck.handled);
  handled.delete(card.key);

  return { ...deck, handled };
}

export interface DeckTrail<Holder, Item extends InboxRow> {
  readonly cards: readonly DeckCard<Holder, Item>[];
  readonly viewing: string | undefined;
}

export function deckTrailStart<Holder, Item extends InboxRow>(): DeckTrail<Holder, Item> {
  return { cards: [], viewing: undefined };
}

export function deckTrailed<Holder, Item extends InboxRow>(
  trail: DeckTrail<Holder, Item>,
  live: DeckCard<Holder, Item> | undefined,
): DeckTrail<Holder, Item> {
  if (live === undefined || trail.cards.at(-1)?.key === live.key) return trail;

  return {
    cards: [...trail.cards.filter((card) => card.key !== live.key), live],
    viewing: trail.viewing === live.key ? undefined : trail.viewing,
  };
}

function trailViewingAt<Holder, Item extends InboxRow>(
  trail: DeckTrail<Holder, Item>,
  liveKey: string | undefined,
): number | undefined {
  if (trail.viewing === undefined || trail.viewing === liveKey) return undefined;
  const at = trail.cards.findIndex((card) => card.key === trail.viewing);

  return at === -1 ? undefined : at;
}

export function deckTrailCard<Holder, Item extends InboxRow>(
  trail: DeckTrail<Holder, Item>,
  ordered: readonly DeckCard<Holder, Item>[],
  liveKey: string | undefined,
): DeckCard<Holder, Item> | undefined {
  const at = trailViewingAt(trail, liveKey);
  const kept = at === undefined ? undefined : trail.cards[at];

  if (kept === undefined) return undefined;

  return ordered.find((card) => card.key === kept.key) ?? kept;
}

export function deckTrailBack<Holder, Item extends InboxRow>(
  trail: DeckTrail<Holder, Item>,
  liveKey: string | undefined,
): DeckTrail<Holder, Item> | undefined {
  const viewing = trailViewingAt(trail, liveKey);
  const onLive = trail.cards.at(-1)?.key === liveKey;
  const from = viewing ?? (onLive ? trail.cards.length - 1 : trail.cards.length);
  const earlier = trail.cards[from - 1];

  return earlier === undefined ? undefined : { ...trail, viewing: earlier.key };
}

export function deckTrailForward<Holder, Item extends InboxRow>(
  trail: DeckTrail<Holder, Item>,
  liveKey: string | undefined,
): DeckTrail<Holder, Item> | undefined {
  const viewing = trailViewingAt(trail, liveKey);

  if (viewing === undefined) return undefined;
  const later = trail.cards[viewing + 1];

  return {
    ...trail,
    viewing: later === undefined || later.key === liveKey ? undefined : later.key,
  };
}
