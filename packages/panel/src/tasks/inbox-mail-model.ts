export interface MailPick {
  readonly key: string | undefined;
  readonly index: number;
}

export const MAIL_START: MailPick = { key: undefined, index: 0 };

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

export function mailPicked<Item extends Keyed>(
  items: readonly Item[],
  pick: MailPick,
): MailPicked<Item> {
  if (items.length === 0) return { at: -1, current: undefined, pick };
  const kept = pick.key === undefined ? -1 : items.findIndex((item) => item.key === pick.key);
  const at = kept === -1 ? Math.min(Math.max(0, pick.index), items.length - 1) : kept;
  const current = items[at];

  if (current === undefined) return { at: -1, current: undefined, pick };
  const same = pick.key === current.key && pick.index === at;

  return { at, current, pick: same ? pick : { key: current.key, index: at } };
}

export function mailPickOf<Item extends Keyed>(
  items: readonly Item[],
  key: string,
): MailPick | undefined {
  const at = items.findIndex((item) => item.key === key);

  return at === -1 ? undefined : { key, index: at };
}

export function mailStep<Item extends Keyed>(
  items: readonly Item[],
  pick: MailPick,
  by: MailStep,
): MailPick | undefined {
  const { at } = mailPicked(items, pick);

  if (at === -1) return undefined;
  const next = items[at + by];

  return next === undefined ? undefined : { key: next.key, index: at + by };
}

export function mailPickAfter<Item extends Keyed>(items: readonly Item[], key: string): MailPick {
  const at = items.findIndex((item) => item.key === key);

  if (at === -1) return MAIL_START;
  const next = items[at + 1] ?? items[at - 1];

  return next === undefined ? MAIL_START : { key: next.key, index: at };
}
