import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { TASK_PAGE_READ, type TaskListLiveRows } from "@repo/features/task-list-live";
import { Effect, Schema, Semaphore } from "effect";
import { type HeldKept, type HeldKeptStore, keptAsIs } from "./held-kept.js";
import { type PlacedInboxItem, placedInboxItemSchema } from "./inbox-collections.js";
import type { OlderInboxItems } from "./inbox-older-items.js";
import type { LogPage, LogWindow } from "./kept-log.js";
import {
  keptPages,
  reconciledBelow,
  rowsJoined,
  spanReadAgain,
  withPageRead,
} from "./kept-older-pages.js";

const KEPT_ITEMS_ROOM = 192 * 1024;

const KEPT_CHARACTERS = 512 * 1024;

type Holders = typeof TASK_PAGE_READ.rows.Type;

export interface OlderPageRead {
  readonly items: readonly PlacedInboxItem[];
  readonly holders: Holders;
  readonly next?: string | undefined;
}

const keptInboxOlderSchema = Schema.Struct({
  workspaceId: Schema.optionalKey(Schema.String),
  rows: Schema.Array(placedInboxItemSchema),
  before: Schema.optionalKey(Schema.String),
  starts: Schema.optionalKey(
    Schema.Array(Schema.Struct({ from: Schema.String, before: Schema.optionalKey(Schema.String) })),
  ),
  holders: TASK_PAGE_READ.rows,
});

type KeptInboxOlder = typeof keptInboxOlderSchema.Type;

type OlderWindow = LogWindow<PlacedInboxItem, string>;

type OlderPageAnswer =
  | { readonly next?: string }
  | { readonly failure: typeof AGENT_CALL_FAILURE.UNANSWERED };

export interface InboxOlderKeep {
  readonly page: (
    userId: string,
    workspaceId: string | undefined,
    before: string | undefined,
    read: (before: string | undefined) => Effect.Effect<OlderPageRead | undefined>,
    drawHolders: (rows: TaskListLiveRows) => Effect.Effect<void>,
  ) => Effect.Effect<OlderPageAnswer>;
  readonly again: (userId: string) => Effect.Effect<void>;
  readonly demote: (userId: string, rows: readonly PlacedInboxItem[]) => void;
  readonly unreached: () => void;
  readonly carried: (ids: readonly string[]) => void;
  readonly clear: () => void;
}

interface InboxOlderKeepDependencies {
  readonly older: OlderInboxItems;
  readonly kept: HeldKept<string, KeptInboxOlder> | undefined;
  readonly reachesWorkspace: (workspaceId: string) => boolean;
  readonly homeOf: (row: PlacedInboxItem) => string | undefined;
  readonly reachedUnhomed: (row: PlacedInboxItem) => boolean;
}

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

export function keptInboxOlder(store: HeldKeptStore): HeldKept<string, KeptInboxOlder> {
  return keptAsIs(store, {
    read: "inbox-older",
    version: 1,
    entries: 1,
    characters: KEPT_CHARACTERS,
    keyOf: (userId) => userId,
    schema: keptInboxOlderSchema,
  });
}

function pageOf(read: OlderPageRead): LogPage<PlacedInboxItem, string> {
  const rows = read.items.toReversed();

  return read.next === undefined ? { rows } : { rows, before: read.next };
}

function holdersOf(rows: readonly PlacedInboxItem[], holders: Holders): Holders {
  const taskIds = new Set(rows.flatMap((row) => (row.taskId === null ? [] : [row.taskId])));
  const agentIds = new Set(rows.map((row) => row.agentId));

  return {
    tasks: holders.tasks.filter((task) => taskIds.has(task.id)),
    agents: holders.agents.filter(
      (agent) => agentIds.has(agent.id) || (agent.taskId !== null && taskIds.has(agent.taskId)),
    ),
  };
}

function holdersWith(held: Holders, more: Holders): Holders {
  const tasks = new Map([...held.tasks, ...more.tasks].map((task) => [task.id, task]));
  const answered = new Set(more.tasks.map((task) => task.id));

  const standing = held.agents.filter(
    (agent) => agent.taskId === null || !answered.has(agent.taskId),
  );

  const agents = new Map([...standing, ...more.agents].map((agent) => [agent.id, agent]));

  return { tasks: [...tasks.values()], agents: [...agents.values()] };
}

function homeIn(row: PlacedInboxItem, holders: Holders): string | undefined {
  const task =
    row.taskId === null ? undefined : holders.tasks.find((each) => each.id === row.taskId);

  return task?.workspaceId ?? holders.agents.find((each) => each.id === row.agentId)?.workspaceId;
}

function onceLeftLive(row: PlacedInboxItem): readonly PlacedInboxItem[] {
  if (row.status === INBOX_STATUS.OPEN) return [];
  const { remindAt: _remindAt, remindMessageId: _remindMessageId, ...left } = row;

  return [row.unread === true ? { ...left, unread: false } : left];
}

function movedAt(item: PlacedInboxItem): number {
  return item.updatedAt;
}

function windowOfStanding(
  window: OlderWindow,
  stands: (row: PlacedInboxItem) => PlacedInboxItem | undefined,
): OlderWindow {
  const rows = window.rows.flatMap((row) => {
    const now = stands(row);

    return now === undefined ? [] : [now];
  });

  const ids = new Set(rows.map((row) => row.id));
  const starts = (window.starts ?? []).filter((start) => ids.has(start.from));

  return {
    rows,
    ...(window.before === undefined ? undefined : { before: window.before }),
    ...(starts.length === 0 ? undefined : { starts }),
  };
}

interface Holding {
  readonly userId: string;
  readonly workspaceId: string | undefined;
  window: OlderWindow | undefined;
  holders: Holders;
  unverified: readonly PlacedInboxItem[];
  apart: readonly PlacedInboxItem[];
  read?: (before: string | undefined) => Effect.Effect<OlderPageRead | undefined>;
  drawHolders?: (rows: TaskListLiveRows) => Effect.Effect<void>;
  againWaiting: boolean;
}

export function inboxOlderKeep(dependencies: InboxOlderKeepDependencies): InboxOlderKeep {
  const { older, kept } = dependencies;
  let holdings = new Map<string | undefined, Holding>();
  let homes = new Map<string, string>();

  const current = (held: Holding) => holdings.get(held.workspaceId) === held;

  const reachedRow = (row: PlacedInboxItem, holders: Holders) => {
    const workspaceId = homeIn(row, holders);

    return workspaceId !== undefined && dependencies.reachesWorkspace(workspaceId);
  };

  const placedHomes = (rows: readonly PlacedInboxItem[], holders: Holders) => {
    for (const row of rows) {
      const workspaceId = homeIn(row, holders);

      if (workspaceId !== undefined) homes.set(row.id, workspaceId);
    }
  };

  const homeOf = (row: PlacedInboxItem): string | undefined => {
    const known = homes.get(row.id);

    if (known !== undefined) return known;
    const found = dependencies.homeOf(row);

    if (found !== undefined) homes.set(row.id, found);

    return found;
  };

  const reached = (row: PlacedInboxItem) => {
    const workspaceId = homeOf(row);

    return workspaceId === undefined
      ? dependencies.reachedUnhomed(row)
      : dependencies.reachesWorkspace(workspaceId);
  };

  const unsettled = () => [...holdings.values()].some((each) => each.unverified.length > 0);

  const letGo = (ids: readonly string[]) => {
    for (const id of ids) homes.delete(id);
    older.gone(ids, unsettled());
  };

  const keepNow = (held: Holding): Effect.Effect<void> =>
    Effect.suspend(() => {
      const { window, holders } = held;

      if (kept === undefined || !current(held) || window === undefined) return Effect.void;

      const run = windowOfStanding(keptPages(window, KEPT_ITEMS_ROOM), (row) => {
        const now = older.heldNow(row.id);

        return now !== undefined && reachedRow(now, holders) ? now : undefined;
      });

      return kept.keep(held.userId, {
        ...(held.workspaceId === undefined ? undefined : { workspaceId: held.workspaceId }),
        ...run,
        holders: holdersOf(run.rows, holders),
      });
    });

  const drawKept = (held: Holding, drawHolders: (rows: TaskListLiveRows) => Effect.Effect<void>) =>
    Effect.gen(function* () {
      const stored = kept === undefined ? undefined : yield* kept.loaded(held.userId);

      if (stored === undefined || !current(held) || stored.workspaceId !== held.workspaceId) return;
      const { holders, workspaceId: _workspaceId, ...window } = stored;
      const drawn = windowOfStanding(window, (row) => (reachedRow(row, holders) ? row : undefined));

      if (drawn.rows.length === 0) return;
      yield* drawHolders(holdersOf(drawn.rows, holders));

      if (!current(held)) return;
      placedHomes(drawn.rows, holders);
      older.took(drawn.rows, true);
      held.window = drawn;
      held.holders = holders;
      held.unverified = rowsJoined(held.unverified, drawn.rows);
    });

  const readInto = (
    held: Holding,
    read: (before: string | undefined) => Effect.Effect<OlderPageRead | undefined>,
    before: string | undefined,
  ) =>
    Effect.map(read(before), (landed) => {
      if (landed === undefined || !current(held)) return undefined;
      held.holders = holdersWith(held.holders, landed.holders);
      placedHomes(landed.items, landed.holders);
      const answered = new Set(landed.items.map((item) => item.id));
      held.unverified = held.unverified.filter((item) => !answered.has(item.id));
      older.took(landed.items, unsettled());

      return landed;
    });

  const reading = Semaphore.makeUnsafe(1);

  const holdingIn = (userId: string, workspaceId: string | undefined): Holding => {
    const [first] = holdings.values();

    if (first !== undefined && first.userId !== userId) {
      holdings = new Map();
      homes = new Map();
    }

    const standing = holdings.get(workspaceId);

    if (standing !== undefined) return standing;

    const held: Holding = {
      userId,
      workspaceId,
      window: undefined,
      holders: { tasks: [], agents: [] },
      unverified: [],
      apart: [],
      againWaiting: false,
    };

    holdings.set(workspaceId, held);

    return held;
  };

  const holdingFor = (userId: string, workspaceId: string | undefined): Holding => {
    const held = holdingIn(userId, workspaceId);
    const unplaced = holdings.get(undefined);

    if (workspaceId === undefined || unplaced === undefined) return held;

    const placed = unplaced.unverified.filter((row) => {
      const home = homeOf(row);

      return home === undefined || home === workspaceId;
    });

    if (placed.length === 0) return held;
    const ids = new Set(placed.map((row) => row.id));
    unplaced.unverified = unplaced.unverified.filter((row) => !ids.has(row.id));
    held.unverified = rowsJoined(placed, held.unverified);

    return held;
  };

  const unplacedAgain = (held: Holding) => {
    if (!current(held) || held.workspaceId === undefined || held.window !== undefined) return;
    const unplaced = holdingIn(held.userId, undefined);
    unplaced.unverified = rowsJoined(unplaced.unverified, held.unverified);
    held.unverified = [];
  };

  const unverifiedIds = (held: Holding): ReadonlySet<string> =>
    new Set(held.unverified.map((row) => row.id));

  const askedOf = (held: Holding, stood: ReadonlySet<string>) =>
    held.unverified.filter((row) => stood.has(row.id));

  const unaskedOf = (held: Holding, asked: readonly PlacedInboxItem[]) => {
    const ids = new Set(asked.map((row) => row.id));

    return held.unverified.filter((row) => !ids.has(row.id));
  };

  const pageNow: InboxOlderKeep["page"] = (userId, workspaceId, before, read, drawHolders) =>
    Effect.gen(function* () {
      const held = holdingFor(userId, workspaceId);
      held.read = read;
      held.drawHolders = drawHolders;
      let stoodUnverified = unverifiedIds(held);

      if (before !== undefined) {
        const landed = yield* readInto(held, read, before);

        if (landed === undefined) return UNANSWERED;
        const below = held.window;
        const page = pageOf(landed);
        const laid = withPageRead(below, before, page);

        if (below !== undefined && laid !== undefined) {
          const asked = askedOf(held, stoodUnverified);
          const unverified = reconciledBelow(asked, page, below.rows, movedAt);
          const apart = reconciledBelow(held.apart, page, below.rows, movedAt);
          held.window = laid;
          held.unverified = rowsJoined(unaskedOf(held, asked), unverified.unverified);
          held.apart = apart.unverified;
          letGo([...unverified.gone, ...apart.gone]);
        } else {
          held.apart = rowsJoined(landed.items, held.apart);
        }

        older.took(landed.items, unsettled());

        yield* keepNow(held);

        return landed.next === undefined ? {} : { next: landed.next };
      }

      if (held.window === undefined) {
        yield* drawKept(held, drawHolders);
        stoodUnverified = unverifiedIds(held);
      }

      const stood = held.window;

      if (stood === undefined) {
        const landed = yield* readInto(held, read, undefined);

        if (landed === undefined) {
          unplacedAgain(held);

          return UNANSWERED;
        }

        const page = pageOf(landed);
        const asked = askedOf(held, stoodUnverified);
        const settled = reconciledBelow(asked, page, [], movedAt);
        held.unverified = rowsJoined(unaskedOf(held, asked), settled.unverified);
        letGo(settled.gone);
        older.took(landed.items, unsettled());
        held.window = withPageRead(undefined, undefined, page);
        yield* keepNow(held);

        return landed.next === undefined ? {} : { next: landed.next };
      }

      let landedRows: readonly PlacedInboxItem[] = [];
      const spanAsked = askedOf(held, stoodUnverified);
      const spanAskedIds = new Set(spanAsked.map((row) => row.id));

      const span = yield* spanReadAgain(
        stood,
        rowsJoined(rowsJoined(stood.rows, spanAsked), held.apart),
        (at) =>
          Effect.map(readInto(held, read, at), (landed) => {
            if (landed === undefined) return undefined;
            landedRows = rowsJoined(landed.items, landedRows);

            return pageOf(landed);
          }),
        movedAt,
      );

      if (span === undefined || !current(held)) {
        if (current(held)) held.apart = rowsJoined(landedRows, held.apart);

        return UNANSWERED;
      }

      const unverified = new Set(held.unverified.map((item) => item.id));
      const apart = new Set(held.apart.map((item) => item.id));
      letGo(span.gone);
      held.unverified = rowsJoined(
        unaskedOf(held, spanAsked),
        span.unverified.filter(
          (item) => !apart.has(item.id) && (!spanAskedIds.has(item.id) || unverified.has(item.id)),
        ),
      );
      held.apart = span.unverified.filter((item) => apart.has(item.id));
      older.took(span.window.rows, unsettled());
      held.window = span.window;
      yield* keepNow(held);

      return span.window.before === undefined ? {} : { next: span.window.before };
    });

  const page: InboxOlderKeep["page"] = (userId, workspaceId, before, read, drawHolders) =>
    Semaphore.withPermits(reading, 1)(pageNow(userId, workspaceId, before, read, drawHolders));

  const againIn = (userId: string, held: Holding): Effect.Effect<void> =>
    Effect.suspend(() => {
      const { read, drawHolders } = held;

      if (held.window === undefined || held.againWaiting) return Effect.void;

      if (read === undefined || drawHolders === undefined) return Effect.void;
      held.againWaiting = true;

      const readAgain = Effect.suspend(() => {
        held.againWaiting = false;

        return current(held)
          ? pageNow(userId, held.workspaceId, undefined, read, drawHolders)
          : Effect.void;
      });

      return Effect.ensuring(
        Effect.asVoid(Semaphore.withPermits(reading, 1)(readAgain)),
        Effect.sync(() => {
          held.againWaiting = false;
        }),
      );
    });

  const again: InboxOlderKeep["again"] = (userId) =>
    Effect.suspend(() =>
      Effect.forEach(
        [...holdings.values()].filter((held) => held.userId === userId),
        (held) => againIn(userId, held),
        { discard: true },
      ),
    );

  const settlingHolding = (userId: string, home: string | undefined): Holding => {
    const everyWorkspace = holdingIn(userId, undefined);
    const own = home === undefined ? undefined : holdings.get(home);

    return own?.window === undefined ? everyWorkspace : own;
  };

  const demote: InboxOlderKeep["demote"] = (userId, rows) => {
    const demoted = rows.filter(reached).flatMap(onceLeftLive);

    if (demoted.length === 0) return;

    for (const row of demoted) {
      const held = settlingHolding(userId, homeOf(row));
      held.unverified = rowsJoined([row], held.unverified);
    }

    older.took(demoted, true);
  };

  const unreached: InboxOlderKeep["unreached"] = () => {
    const lost = new Set<string>();

    for (const held of holdings.values()) {
      const drawn = [...(held.window?.rows ?? []), ...held.unverified, ...held.apart];

      for (const row of drawn) if (!reached(row)) lost.add(row.id);
    }

    if (lost.size === 0) return;

    for (const held of holdings.values()) {
      held.unverified = held.unverified.filter((row) => !lost.has(row.id));
      held.apart = held.apart.filter((row) => !lost.has(row.id));
    }

    letGo([...lost]);
  };

  const carried: InboxOlderKeep["carried"] = (ids) => {
    if (ids.length > 0) {
      const live = new Set(ids);

      for (const id of ids) homes.delete(id);

      for (const held of holdings.values()) {
        held.unverified = held.unverified.filter((row) => !live.has(row.id));
        held.apart = held.apart.filter((row) => !live.has(row.id));
      }
    }

    older.carried(ids, unsettled());
  };

  return {
    page,
    again,
    demote,
    unreached,
    carried,
    clear: () => {
      holdings = new Map();
      homes = new Map();
    },
  };
}
