import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { inboxInOrder } from "@repo/features/inbox-live";
import type { InboxSearchPlace } from "@repo/features/inbox-service-search";
import type { InboxItem } from "@repo/features/inbox-wire";
import { type EntityPool, ephemeral, NOT_KEPT, ROW_GONE, type RowKind } from "@repo/sync";
import { Effect, type Scope } from "effect";
import {
  type AppHostRead,
  type AppInboxFoundPlaces,
  type AppInboxItems,
  NO_INBOX_FOUND,
} from "./app-state.js";
import {
  changedIds,
  INBOX_ITEM,
  INBOX_KEEPING,
  INBOX_THREAD,
  type InboxChange,
  type InboxKeeping,
  itemOf,
  type PlacedInboxItem,
} from "./inbox-collections.js";

export interface OlderInboxItems {
  readonly stand: Effect.Effect<void, never, Scope.Scope>;
  readonly took: (items: readonly PlacedInboxItem[], kept?: boolean) => void;
  readonly carried: (ids: readonly string[], kept?: boolean) => void;
  readonly gone: (ids: readonly string[], kept?: boolean) => void;
  readonly heldNow: (id: string) => PlacedInboxItem | undefined;
  readonly found: (
    place: InboxSearchPlace,
    query: string,
    items: readonly PlacedInboxItem[],
  ) => void;
  readonly letGo: (place: InboxSearchPlace) => void;
  readonly clear: () => void;
}

export interface OlderInboxItemsDependencies {
  readonly pool: EntityPool;
  readonly tell: (read: AppHostRead<AppInboxItems>) => void;
  readonly tellFound: (found: AppInboxFoundPlaces) => void;
  readonly inboxKeeping?: () => InboxKeeping;
}

interface PlaceFound {
  readonly query: string;
  readonly rows: Map<string, PlacedInboxItem>;
}

const NONE_READ: AppHostRead<AppInboxItems> = {};

function drawnRows(
  rows: Iterable<PlacedInboxItem>,
  standing: readonly InboxChange[],
): PlacedInboxItem[] {
  return [...rows].flatMap((row) => {
    const drawn = drawnOver(row, standing);

    return drawn === undefined ? [] : [drawn];
  });
}

function takeInto(rows: Map<string, PlacedInboxItem>, change: InboxChange): void {
  for (const id of changedIds(change)) {
    const row = rows.get(id);

    if (row === undefined) continue;
    const drawn = drawnOver(row, [change]);

    if (drawn === undefined) rows.delete(id);
    else rows.set(id, drawn);
  }
}

function drawnOver(
  row: PlacedInboxItem,
  standing: readonly InboxChange[],
): PlacedInboxItem | undefined {
  let drawn: PlacedInboxItem | undefined = row;

  for (const change of standing) {
    if (drawn === undefined || !changedIds(change).includes(row.id)) continue;
    const next = INBOX_ITEM.drawn(change, drawn);

    if (next === ROW_GONE) drawn = undefined;
    else if (next !== undefined) drawn = next;
  }

  return drawn;
}

function itemsByHolder(rows: Iterable<PlacedInboxItem>): AppInboxItems {
  const plans = new Map<string, InboxItem[]>();
  const agents = new Map<string, InboxItem[]>();

  for (const row of rows) {
    const [lists, holder] = row.taskId === null ? [agents, row.agentId] : [plans, row.taskId];
    const list = lists.get(holder);

    if (list === undefined) lists.set(holder, [itemOf(row)]);
    else list.push(itemOf(row));
  }

  const ordered = (lists: Map<string, InboxItem[]>) =>
    Object.fromEntries([...lists].map(([holder, items]) => [holder, inboxInOrder(items)]));

  return agents.size === 0
    ? { [INBOX_SCOPE_KIND.TASK]: ordered(plans) }
    : { [INBOX_SCOPE_KIND.TASK]: ordered(plans), agents: ordered(agents) };
}

export function olderInboxItems(dependencies: OlderInboxItemsDependencies): OlderInboxItems {
  let held = new Map<string, PlacedInboxItem>();
  let places = new Map<InboxSearchPlace, PlaceFound>();
  let writes: { readonly standing: () => readonly InboxChange[] } | undefined;

  let keptTold = false;

  const olderToldNow = (standing: readonly InboxChange[]) => {
    const rows = itemsByHolder(drawnRows(held.values(), standing));

    dependencies.tell(keptTold ? { rows, kept: true } : { rows });
  };

  const foundToldNow = (standing: readonly InboxChange[]) => {
    const told: { [Place in InboxSearchPlace]?: AppInboxFoundPlaces[Place] } = {};

    for (const [place, { query, rows }] of places) {
      told[place] = { rows: { query, items: itemsByHolder(drawnRows(rows.values(), standing)) } };
    }

    dependencies.tellFound(told);
  };

  const toldNow = () => {
    const standing = writes?.standing() ?? [];
    olderToldNow(standing);
    foundToldNow(standing);
  };

  const foundHolds = (id: string) => [...places.values()].some(({ rows }) => rows.has(id));

  const standBeside = <Row extends object>(kind: RowKind<Row, InboxChange>) =>
    dependencies.pool.stand(kind, {
      kept: ephemeral(NOT_KEPT.HOLDER),
      redraw: () => Effect.sync(toldNow),
      confirmation: () => undefined,
      beside: {
        shows: (key) => held.has(key) || foundHolds(key),
        take: (change) => {
          takeInto(held, change);

          for (const { rows } of places.values()) takeInto(rows, change);
        },
      },
    });

  const stand = Effect.gen(function* () {
    const stood =
      dependencies.inboxKeeping?.() === INBOX_KEEPING.LEAN
        ? yield* standBeside(INBOX_THREAD)
        : yield* standBeside(INBOX_ITEM);

    writes = stood;
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        if (writes === stood) writes = undefined;
      }),
    );
  });

  return {
    stand,
    took: (items, kept = false) => {
      for (const item of items) held.set(item.id, item);
      keptTold = kept;
      toldNow();
    },
    carried: (ids, kept = keptTold) => {
      const before = held.size;
      const keptMoved = kept !== keptTold;
      keptTold = kept;
      let foundMoved = false;

      for (const id of ids) {
        held.delete(id);

        for (const { rows } of places.values()) {
          if (rows.delete(id)) foundMoved = true;
        }
      }

      const standing = writes?.standing() ?? [];

      if (held.size !== before || keptMoved) olderToldNow(standing);

      if (foundMoved) foundToldNow(standing);
    },
    gone: (ids, kept = keptTold) => {
      const before = held.size;
      const keptMoved = kept !== keptTold;
      keptTold = kept;

      for (const id of ids) held.delete(id);

      if (held.size !== before || keptMoved) olderToldNow(writes?.standing() ?? []);
    },
    heldNow: (id) => held.get(id),
    found: (place, query, items) => {
      places.set(place, { query, rows: new Map(items.map((item) => [item.id, item])) });
      foundToldNow(writes?.standing() ?? []);
    },
    letGo: (place) => {
      if (places.delete(place)) foundToldNow(writes?.standing() ?? []);
    },
    clear: () => {
      held = new Map();
      keptTold = false;
      places = new Map();
      dependencies.tell(NONE_READ);
      dependencies.tellFound(NO_INBOX_FOUND);
    },
  };
}
