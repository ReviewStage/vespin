import type { InboxRow } from "./inbox-digest.js";
import { inboxItemPutOff } from "./inbox-list-model.js";
import {
  INBOX_PRIORITY_TIER,
  INBOX_STATUS,
  type InboxMessage,
  type InboxPriority,
} from "./inbox-wire.js";
import { countWords } from "./words.js";

export type PriorityRow = Pick<
  InboxRow,
  | "id"
  | "status"
  | "postedAt"
  | "settledAt"
  | "updatedAt"
  | "remindAt"
  | "setAside"
  | "priority"
  | "digest"
>;

export const PRIORITY_GROUP = {
  NOW: INBOX_PRIORITY_TIER.NOW,
  UNRANKED: "unranked",
  NEXT: INBOX_PRIORITY_TIER.NEXT,
  LATER: INBOX_PRIORITY_TIER.LATER,
} as const;

type PriorityGroup = (typeof PRIORITY_GROUP)[keyof typeof PRIORITY_GROUP];

export const PRIORITY_GROUP_WORDS = {
  [PRIORITY_GROUP.NOW]: "Now",
  [PRIORITY_GROUP.UNRANKED]: "Not ranked yet",
  [PRIORITY_GROUP.NEXT]: "Next",
  [PRIORITY_GROUP.LATER]: "Later · Batched",
} as const satisfies Record<PriorityGroup, string>;

export const PRIORITY_ORDER = {
  PRIORITY: "priority",
  RECENT: "recent",
} as const;

export type PriorityOrder = (typeof PRIORITY_ORDER)[keyof typeof PRIORITY_ORDER];

export const PRIORITY_ORDER_WORDS = {
  [PRIORITY_ORDER.PRIORITY]: "Priority",
  [PRIORITY_ORDER.RECENT]: "Recent",
} as const satisfies Record<PriorityOrder, string>;

export const PRIORITY_LIST = {
  ...PRIORITY_ORDER,
  HANDLED: "handled",
} as const;

export type PriorityList = (typeof PRIORITY_LIST)[keyof typeof PRIORITY_LIST];

export const PRIORITY_LIST_WORDS = {
  ...PRIORITY_ORDER_WORDS,
  [PRIORITY_LIST.HANDLED]: "Handled",
} as const satisfies Record<PriorityList, string>;

export const PRIORITY_WORDS = {
  ORDER: "Order",
  RANKED_BY: "Ranked by",
  CHIEF_OF_STAFF: "Chief of Staff",
  NOT_RANKED: "Chief of Staff hasn't ranked these yet",
  RERANKED: "re-ranked",
  REPRIORITIZE: "Re-prioritize",
  RANKING: "Ranking…",
  NOT_QUEUED: "Chief of Staff has nothing new to rank here",
  NEEDS_YOU: "Needs you",
  NONE_HANDLED: "Nothing handled yet",
  DO_ALL: "Do all",
} as const;

const GROUP_ORDER = [
  PRIORITY_GROUP.NOW,
  PRIORITY_GROUP.UNRANKED,
  PRIORITY_GROUP.NEXT,
  PRIORITY_GROUP.LATER,
] as const satisfies readonly PriorityGroup[];

const RERANKED = `${PRIORITY_WORDS.CHIEF_OF_STAFF} ${PRIORITY_WORDS.RERANKED}`;

export const PRIORITY_RANK_WAIT_MS = 3 * 60 * 1000;

const NEW_ASK = { one: "new ask", many: "new asks" } as const;

const SINCE_RANKED = "since Chief of Staff ranked this";

interface PriorityPlaced {
  readonly itemId: string;
  readonly askId: string | undefined;
  readonly group: PriorityGroup;
  readonly priority: InboxPriority | undefined;
  readonly at: number;
}

interface PrioritySnapshot {
  readonly rankingId: string | undefined;
  readonly rankedAt: number | undefined;
  readonly placed: readonly PriorityPlaced[];
}

interface PriorityAsking {
  readonly after: string | undefined;
  readonly until: number;
}

export interface PriorityState {
  readonly snapshot: PrioritySnapshot;
  readonly asking: PriorityAsking | undefined;
  readonly askedAt: ReadonlyMap<string, number>;
}

interface PriorityCard<Row extends PriorityRow> {
  readonly key: string;
  readonly handled: boolean;
  readonly rows: readonly Row[];
  readonly priority: InboxPriority | undefined;
  readonly rank: number | undefined;
  readonly doAll: readonly string[] | undefined;
}

interface PrioritySection<Row extends PriorityRow> {
  readonly group: PriorityGroup;
  readonly cards: readonly PriorityCard<Row>[];
}

export interface PriorityBanner {
  readonly newAsks: number;
  readonly reranked: boolean;
  readonly ranked: boolean;
}

export interface PriorityLaid<Row extends PriorityRow> {
  readonly sections: readonly PrioritySection<Row>[];
  readonly banner: PriorityBanner | undefined;
  readonly ranking: boolean;
}

export interface PriorityRecentRow<Row extends PriorityRow> {
  readonly row: Row;
  readonly handled: boolean;
}

interface Ranking {
  readonly rankingId: string;
  readonly rankedAt: number;
}

function openAskOf(row: PriorityRow): InboxMessage | undefined {
  return row.digest.openAsks.at(-1);
}

function askedAt(row: PriorityRow): number {
  return openAskOf(row)?.createdAt ?? row.postedAt;
}

function asking(row: PriorityRow, now: number): boolean {
  return row.status === INBOX_STATUS.OPEN && !inboxItemPutOff(row, now);
}

function shownNow(row: PriorityRow, now: number): boolean {
  return row.status !== INBOX_STATUS.OPEN || !inboxItemPutOff(row, now);
}

function newestRanking(rows: readonly PriorityRow[], now: number): Ranking | undefined {
  let newest: Ranking | undefined;

  for (const row of rows) {
    const { priority } = row;

    if (priority === undefined || !asking(row, now)) continue;

    if (newest === undefined || priority.rankedAt > newest.rankedAt) {
      newest = { rankingId: priority.rankingId, rankedAt: priority.rankedAt };
    }
  }

  return newest;
}

function placedOrder(a: PriorityPlaced, b: PriorityPlaced) {
  const byGroup = GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group);

  if (byGroup !== 0) return byGroup;

  if (a.priority !== undefined && b.priority !== undefined) {
    return a.priority.position - b.priority.position;
  }

  return b.at - a.at;
}

function prioritySnapshot(rows: readonly PriorityRow[], now: number): PrioritySnapshot {
  const newest = newestRanking(rows, now);

  const placed = rows
    .flatMap((row) => {
      if (!asking(row, now)) return [];
      const ranked = row.priority?.rankingId === newest?.rankingId ? row.priority : undefined;

      return [
        {
          itemId: row.id,
          askId: openAskOf(row)?.id,
          group: ranked?.tier ?? PRIORITY_GROUP.UNRANKED,
          priority: ranked,
          at: askedAt(row),
        },
      ];
    })
    .toSorted(placedOrder);

  return { rankingId: newest?.rankingId, rankedAt: newest?.rankedAt, placed };
}

function placedAskedAt(snapshot: PrioritySnapshot): ReadonlyMap<string, number> {
  return new Map(snapshot.placed.map((each) => [each.itemId, each.at]));
}

export function priorityOpened(rows: readonly PriorityRow[], now: number): PriorityState {
  const snapshot = prioritySnapshot(rows, now);

  return { snapshot, asking: undefined, askedAt: placedAskedAt(snapshot) };
}

export function priorityNoted(
  state: PriorityState,
  rows: readonly PriorityRow[],
  now: number,
): PriorityState {
  let noted: Map<string, number> | undefined;

  for (const row of rows) {
    if (!asking(row, now)) continue;
    const at = askedAt(row);

    if (state.askedAt.get(row.id) === at) continue;
    noted ??= new Map(state.askedAt);
    noted.set(row.id, at);
  }

  return noted === undefined ? state : { ...state, askedAt: noted };
}

export function priorityReprioritized(rows: readonly PriorityRow[], now: number): PriorityState {
  const snapshot = prioritySnapshot(rows, now);
  const unranked = snapshot.placed.some((each) => each.group === PRIORITY_GROUP.UNRANKED);

  return {
    snapshot,
    askedAt: placedAskedAt(snapshot),
    asking: unranked
      ? { after: snapshot.rankingId, until: now + PRIORITY_RANK_WAIT_MS }
      : undefined,
  };
}

export function priorityAwaited(
  state: PriorityState,
  rows: readonly PriorityRow[],
  now: number,
): PriorityState {
  const { asking: waiting } = state;

  if (waiting === undefined) return state;
  const newest = newestRanking(rows, now);

  if (newest !== undefined && newest.rankingId !== waiting.after) {
    return priorityOpened(rows, now);
  }

  return now >= waiting.until ? { ...state, asking: undefined } : state;
}

function sharedOptions(rows: readonly PriorityRow[]): readonly string[] | undefined {
  let shared: readonly string[] | undefined;

  for (const row of rows) {
    const ask = openAskOf(row)?.ask;

    if (ask === undefined || !("options" in ask) || ask.multiple === true) return undefined;
    const labels = ask.options.map((option) => option.label);

    if (shared === undefined) {
      shared = labels;
      continue;
    }

    if (labels.length !== shared.length || labels.some((label, at) => label !== shared?.[at])) {
      return undefined;
    }
  }

  return shared;
}

interface CardBuilding<Row extends PriorityRow> {
  readonly key: string;
  readonly handled: boolean;
  readonly group: PriorityGroup;
  readonly priority: InboxPriority | undefined;
  readonly rows: Row[];
}

interface CardSlot<Row extends PriorityRow> {
  readonly group: PriorityGroup;
  open: CardBuilding<Row> | undefined;
  readonly stubs: CardBuilding<Row>[];
}

function newAsksSince<Row extends PriorityRow>(
  snapshot: PrioritySnapshot,
  rows: readonly Row[],
  now: number,
): number {
  const placed = new Map(snapshot.placed.map((each) => [each.itemId, each]));

  return rows.filter((row) => {
    if (!asking(row, now)) return false;
    const held = placed.get(row.id);

    if (held === undefined) return true;
    const askId = openAskOf(row)?.id;

    return askId !== undefined && askId !== held.askId;
  }).length;
}

function bannerOf<Row extends PriorityRow>(
  snapshot: PrioritySnapshot,
  rows: readonly Row[],
  now: number,
): PriorityBanner | undefined {
  const newAsks = newAsksSince(snapshot, rows, now);
  const newest = newestRanking(rows, now);
  const reranked = newest !== undefined && newest.rankingId !== snapshot.rankingId;

  if (newAsks === 0 && !reranked) return undefined;

  return { newAsks, reranked, ranked: snapshot.rankingId !== undefined };
}

export function priorityBannerWords(banner: PriorityBanner): string {
  if (banner.newAsks === 0) return RERANKED;
  const count = countWords(banner.newAsks, NEW_ASK);

  return banner.ranked ? `${count} ${SINCE_RANKED}` : count;
}

export function priorityLaid<Row extends PriorityRow>(
  state: PriorityState,
  rows: readonly Row[],
  now: number,
): PriorityLaid<Row> {
  const { snapshot } = state;
  const byId = new Map(rows.map((row) => [row.id, row]));
  const slots: CardSlot<Row>[] = [];
  const bundles = new Map<string, CardSlot<Row>>();

  for (const placed of snapshot.placed) {
    const row = byId.get(placed.itemId);

    if (row === undefined || !shownNow(row, now)) continue;

    const bundle = placed.priority?.bundle;
    const held = bundle === undefined ? undefined : bundles.get(bundle);
    const slot: CardSlot<Row> = held ?? { group: placed.group, open: undefined, stubs: [] };

    if (held === undefined) {
      slots.push(slot);

      if (bundle !== undefined) bundles.set(bundle, slot);
    }

    if (row.status !== INBOX_STATUS.OPEN) {
      slot.stubs.push({
        key: row.id,
        handled: true,
        group: slot.group,
        priority: undefined,
        rows: [row],
      });
      continue;
    }

    if (slot.open === undefined) {
      slot.open = {
        key: bundle ?? row.id,
        handled: false,
        group: slot.group,
        priority: placed.priority,
        rows: [row],
      };
      continue;
    }

    slot.open.rows.push(row);
  }

  const cards = slots.flatMap((slot) => [
    ...(slot.open === undefined ? [] : [slot.open]),
    ...slot.stubs,
  ]);

  let rank = 0;

  const sections = GROUP_ORDER.flatMap((group): PrioritySection<Row>[] => {
    const inGroup = cards.flatMap((card): PriorityCard<Row>[] => {
      if (card.group !== group) return [];

      const ranked = group !== PRIORITY_GROUP.UNRANKED && !card.handled;

      if (ranked) rank += 1;

      return [
        {
          key: card.key,
          handled: card.handled,
          rows: card.rows,
          priority: card.priority,
          rank: ranked ? rank : undefined,
          doAll: card.rows.length > 1 ? sharedOptions(card.rows) : undefined,
        },
      ];
    });

    return inGroup.length === 0 ? [] : [{ group, cards: inGroup }];
  });

  return {
    sections,
    banner: bannerOf(snapshot, rows, now),
    ranking: state.asking !== undefined,
  };
}

export function priorityRecent<Row extends PriorityRow>(
  state: PriorityState,
  rows: readonly Row[],
  now: number,
): readonly PriorityRecentRow<Row>[] {
  return rows
    .flatMap((row) => {
      if (asking(row, now)) return [{ row, handled: false, at: askedAt(row) }];
      const at = state.askedAt.get(row.id);

      if (at === undefined || row.status === INBOX_STATUS.OPEN) return [];

      return [{ row, handled: true, at }];
    })
    .toSorted((a, b) => b.at - a.at)
    .map(({ row, handled }) => ({ row, handled }));
}

function handledAt(row: PriorityRow): number {
  return row.settledAt ?? row.updatedAt;
}

export function priorityHandled<Row extends PriorityRow>(rows: readonly Row[]): readonly Row[] {
  return rows
    .filter((row) => row.status !== INBOX_STATUS.OPEN)
    .toSorted((a, b) => handledAt(b) - handledAt(a));
}
