import { type DeckCard, deckCardAsk } from "@repo/features/inbox-deck-model";
import type { InboxRow } from "@repo/features/inbox-digest";

export interface MailPick {
  readonly key: string | undefined;
  readonly index: number;
  readonly below: readonly string[];
}

export const MAIL_START: MailPick = { key: undefined, index: 0, below: [] };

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

function keysBelow(items: readonly Keyed[], at: number): readonly string[] {
  return items.slice(at + 1).map((item) => item.key);
}

function sameKeys(one: readonly string[], other: readonly string[]): boolean {
  return one.length === other.length && one.every((key, at) => other[at] === key);
}

function pickAt(items: readonly Keyed[], at: number): MailPick | undefined {
  const item = items[at];

  return item === undefined ? undefined : { key: item.key, index: at, below: keysBelow(items, at) };
}

function survivorAt(items: readonly Keyed[], pick: MailPick): number {
  for (const key of pick.below) {
    const at = items.findIndex((item) => item.key === key);

    if (at !== -1) return at;
  }

  return Math.min(Math.max(0, pick.index), items.length - 1);
}

export function mailPicked<Item extends Keyed>(
  items: readonly Item[],
  pick: MailPick,
): MailPicked<Item> {
  if (items.length === 0 || pick.key === undefined) return { at: -1, current: undefined, pick };
  const kept = pick.key === undefined ? -1 : items.findIndex((item) => item.key === pick.key);
  const at = kept === -1 ? survivorAt(items, pick) : kept;
  const current = items[at];

  if (current === undefined) return { at: -1, current: undefined, pick };
  const below = keysBelow(items, at);
  const same = pick.key === current.key && pick.index === at && sameKeys(pick.below, below);

  return { at, current, pick: same ? pick : { key: current.key, index: at, below } };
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

export function mailPickAfter<Item extends Keyed>(items: readonly Item[], key: string): MailPick {
  const at = items.findIndex((item) => item.key === key);

  if (at === -1) return MAIL_START;

  return pickAt(items, at + 1) ?? pickAt(items, at - 1) ?? MAIL_START;
}

export function mailListed<Holder, Item extends InboxRow>(
  cards: readonly DeckCard<Holder, Item>[],
  reading: string | undefined,
): readonly DeckCard<Holder, Item>[] {
  return cards.filter(
    (card) => card.key === reading || card.unread || deckCardAsk(card) !== undefined,
  );
}
