/**
 * inbox-older-kept.ts -- the pages of the account's older Inbox items All read, kept behind Instant surfaces so the next launch draws them at once and pages on past them, with the tasks and agents that hold them.
 *
 * All reads the account's settled items older than its feed holds a page at
 * a time (`compose-agents.ts`'s `olderPage`), and the session holds them in
 * memory (`inbox-older-items.ts`). Behind Instant surfaces the pages read
 * are held as well as a log of their own (`kept-older-pages.ts`), and the
 * newest of them a bound allows are kept on the account's disk
 * (`keptInboxOlder`), each item as the session holds it, each write the
 * service answered taken into it, beside the rows of the tasks and agents
 * it stands on, which its group is drawn under. Only the items of a
 * workspace Instant surfaces is on in are kept or drawn back, so one the
 * account no longer reads, or one with it off, is neither.
 *
 * All asking for its newest page draws what was kept at once, marked kept,
 * its holders drawn into the task list as cold ones, and reads the kept
 * span again fresh before it answers: an item it no longer holds is let go,
 * and the next page is read below where the fresh span ends, so the reader
 * pages on past what was drawn, never through it again. An older page is
 * laid below the pages held, as the session laid it before anything was
 * kept.
 */

import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { TASK_PAGE_READ, type TaskListLiveRows } from "@repo/features/task-list-live";
import { Effect, Schema } from "effect";
import { type HeldKept, type HeldKeptStore, keptHeld } from "./held-kept.js";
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

/** The most characters of item JSON the older pages keep beyond their newest page, which stands whole. */
const KEPT_ITEMS_ROOM = 192 * 1024;

/** The most characters one account's kept older pages come to, holders with them; one past it is not kept. */
const KEPT_CHARACTERS = 512 * 1024;

/** The tasks and agents a page's items stand on, as the page answered them. */
type Holders = typeof TASK_PAGE_READ.rows.Type;

/** A page of older items as All read it: its items, each on its plan, newest first as the service answered them, what holds them, and the cursor the page after it is read below, none after the last. */
export interface OlderPageRead {
  readonly items: readonly PlacedInboxItem[];
  readonly holders: Holders;
  readonly next?: string | undefined;
}

/** What one account's older pages keep across a launch: the items, oldest first, where older than them is read, where each page began, and what holds them. */
const keptInboxOlderSchema = Schema.Struct({
  rows: Schema.Array(placedInboxItemSchema),
  before: Schema.optionalKey(Schema.String),
  starts: Schema.optionalKey(
    Schema.Array(Schema.Struct({ from: Schema.String, before: Schema.optionalKey(Schema.String) })),
  ),
  holders: TASK_PAGE_READ.rows,
});

type KeptInboxOlder = typeof keptInboxOlderSchema.Type;

/** The older pages a page's items laid, oldest first. */
type OlderWindow = LogWindow<PlacedInboxItem, string>;

/** Where All's older pages stand as a page is answered: the cursor the next is read below, none after the last, or that the service did not answer. */
type OlderPageAnswer =
  | { readonly next?: string }
  | { readonly failure: typeof AGENT_CALL_FAILURE.UNANSWERED };

export interface InboxOlderKeep {
  /** Answers All's page below `before` for `userId`, read through `read`, which draws each page's holders; the newest drawing what was kept first, its holders through `drawHolders`, then reading the span held again. */
  readonly page: (
    userId: string,
    before: string | undefined,
    read: (before: string | undefined) => Effect.Effect<OlderPageRead | undefined>,
    drawHolders: (rows: TaskListLiveRows) => Effect.Effect<void>,
  ) => Effect.Effect<OlderPageAnswer>;
  /** Lets go of the items a launch before kept that drew and no page has said of since, in each workspace Instant surfaces is no longer on in or the account no longer reads, and keeps what is left. */
  readonly instantMoved: Effect.Effect<void>;
  /** Lets go of the pages held, as a sign-out does. */
  readonly clear: () => void;
}

interface InboxOlderKeepDependencies {
  /** The session's older items, which every page's items are drawn on. */
  readonly older: OlderInboxItems;
  /** Where the pages are kept across a launch; none keeps nothing. */
  readonly kept: HeldKept<string, KeptInboxOlder> | undefined;
  /** Whether Instant surfaces is on in the workspace named, which an item of it is kept and drawn back behind. */
  readonly instantIn: (workspaceId: string) => boolean;
}

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

/** An account's older pages kept in `store`, one account's at a time, at a version a change to what is kept bumps. */
export function keptInboxOlder(store: HeldKeptStore): HeldKept<string, KeptInboxOlder> {
  return keptHeld(store, {
    read: "inbox-older",
    version: 1,
    entries: 1,
    characters: KEPT_CHARACTERS,
    keyOf: (userId) => userId,
    schema: keptInboxOlderSchema,
    keptOf: (kept) => kept,
    rowsOf: (kept) => kept,
  });
}

/** `read`'s items as a log's page, oldest first, read below where it says. */
function pageOf(read: OlderPageRead): LogPage<PlacedInboxItem, string> {
  const rows = read.items.toReversed();

  return read.next === undefined ? { rows } : { rows, before: read.next };
}

/** The holders `rows` stand on among `holders`: each item's task, and each agent on one of them or holding an item itself. */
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

/** Each holder of `more` laid over `held`'s by its id, each task's agents those `more` answered in place of those held, since a page answers every agent of each task it holds. */
function holdersWith(held: Holders, more: Holders): Holders {
  const tasks = new Map([...held.tasks, ...more.tasks].map((task) => [task.id, task]));
  const answered = new Set(more.tasks.map((task) => task.id));

  const standing = held.agents.filter(
    (agent) => agent.taskId === null || !answered.has(agent.taskId),
  );

  const agents = new Map([...standing, ...more.agents].map((agent) => [agent.id, agent]));

  return { tasks: [...tasks.values()], agents: [...agents.values()] };
}

/** When `item` last moved, as the older pages order it. */
function movedAt(item: PlacedInboxItem): number {
  return item.updatedAt;
}

/** `window` with only the rows `stands` keeps, each as it gives it, and the starts whose row still stands. */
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

/** One account's older pages as the session holds them: the log they laid, none before one is read, the holders read beside them, and the items a launch before kept that drew and no page read since has said of (`reconciled`). */
interface Holding {
  readonly userId: string;
  window: OlderWindow | undefined;
  holders: Holders;
  unverified: readonly PlacedInboxItem[];
  /** The items a read again that did not finish drew, which no window holds, said of as a later page reaches past them. */
  apart: readonly PlacedInboxItem[];
}

/** An account's older pages held and kept, none held until All reads one. */
export function inboxOlderKeep(dependencies: InboxOlderKeepDependencies): InboxOlderKeep {
  const { older, kept } = dependencies;
  let holding: Holding | undefined;

  /** Whether `row` stands in a workspace Instant surfaces is on in, as `holders` place it. */
  const instantRow = (row: PlacedInboxItem, holders: Holders) => {
    const task =
      row.taskId === null ? undefined : holders.tasks.find((each) => each.id === row.taskId);

    const agent = holders.agents.find((each) => each.id === row.agentId);
    const workspaceId = task?.workspaceId ?? agent?.workspaceId;

    return workspaceId !== undefined && dependencies.instantIn(workspaceId);
  };

  // Note that only a holding still the session's is kept, so a page answering after a sign-out keeps nothing.
  const keepNow = (held: Holding): Effect.Effect<void> =>
    Effect.suspend(() => {
      const { window, holders } = held;

      if (kept === undefined || holding !== held || window === undefined) return Effect.void;

      const run = windowOfStanding(keptPages(window, KEPT_ITEMS_ROOM), (row) => {
        const now = older.heldNow(row.id);

        return now !== undefined && instantRow(now, holders) ? now : undefined;
      });

      return kept.keep(held.userId, { ...run, holders: holdersOf(run.rows, holders) });
    });

  /** Draws what was kept for `held`'s account, where anything of a workspace Instant surfaces is on in was, and holds it as its window. */
  const drawKept = (held: Holding, drawHolders: (rows: TaskListLiveRows) => Effect.Effect<void>) =>
    Effect.gen(function* () {
      const stored = kept === undefined ? undefined : yield* kept.loaded(held.userId);

      if (stored === undefined || holding !== held) return;
      const { holders, ...window } = stored;
      const drawn = windowOfStanding(window, (row) => (instantRow(row, holders) ? row : undefined));

      if (drawn.rows.length === 0) return;
      yield* drawHolders(holdersOf(drawn.rows, holders));

      if (holding !== held) return;
      older.took(drawn.rows, true);
      held.window = drawn;
      held.holders = holders;
      held.unverified = drawn.rows;
    });

  /** Reads the page below `before` through `read`, its holders taken beside those `held` holds. */
  const readInto = (
    held: Holding,
    read: (before: string | undefined) => Effect.Effect<OlderPageRead | undefined>,
    before: string | undefined,
  ) =>
    Effect.map(read(before), (landed) => {
      if (landed === undefined) return landed;
      held.holders = holdersWith(held.holders, landed.holders);
      // Note that an item a page answered is the service's again as it lands, so a workspace turned off lets go of none of them.
      const answered = new Set(landed.items.map((item) => item.id));
      held.unverified = held.unverified.filter((item) => !answered.has(item.id));
      // Note that the fresh copies are drawn as they land too, so no item no longer unverified is drawn as a launch before kept it.
      older.took(landed.items, held.unverified.length > 0);

      return landed;
    });

  const page: InboxOlderKeep["page"] = (userId, before, read, drawHolders) =>
    Effect.gen(function* () {
      if (holding?.userId !== userId) {
        holding = {
          userId,
          window: undefined,
          holders: { tasks: [], agents: [] },
          unverified: [],
          apart: [],
        };
      }

      const held = holding;

      if (before !== undefined) {
        const landed = yield* readInto(held, read, before);

        if (landed === undefined) return UNANSWERED;
        const below = held.window;
        const page = pageOf(landed);
        const laid = withPageRead(below, before, page);

        // Note that a page laid below the window says only of the items older than those it held, since it answers none above its cursor.
        if (below !== undefined && laid !== undefined) {
          const ceiling = Math.min(...below.rows.map(movedAt));
          const unverified = reconciledBelow(held.unverified, page, ceiling, movedAt);
          const apart = reconciledBelow(held.apart, page, ceiling, movedAt);
          held.window = laid;
          held.unverified = unverified.unverified;
          held.apart = apart.unverified;
          older.gone([...unverified.gone, ...apart.gone]);
        }

        older.took(landed.items, held.unverified.length > 0);

        yield* keepNow(held);

        return landed.next === undefined ? {} : { next: landed.next };
      }

      // Note that a window never read this session draws what a launch before kept, before the service answers.
      if (held.window === undefined) yield* drawKept(held, drawHolders);
      const stood = held.window;

      if (stood === undefined) {
        const landed = yield* readInto(held, read, undefined);

        if (landed === undefined) return UNANSWERED;
        older.took(landed.items);
        held.window = withPageRead(undefined, undefined, pageOf(landed));
        yield* keepNow(held);

        return landed.next === undefined ? {} : { next: landed.next };
      }

      let landedRows: readonly PlacedInboxItem[] = [];

      const span = yield* spanReadAgain(
        stood,
        rowsJoined(rowsJoined(stood.rows, held.unverified), held.apart),
        (at) =>
          Effect.map(readInto(held, read, at), (landed) => {
            if (landed === undefined) return undefined;
            landedRows = rowsJoined(landed.items, landedRows);

            return pageOf(landed);
          }),
        movedAt,
      );

      // Note that what a read again that did not finish drew stands apart from the window, said of by the next.
      if (span === undefined || holding !== held) {
        if (holding === held) held.apart = rowsJoined(landedRows, held.apart);

        return UNANSWERED;
      }

      // Note that an item the span did not reach stays drawn but unverified, said of as All pages down to it.
      const unverified = new Set(held.unverified.map((item) => item.id));
      const apart = new Set(held.apart.map((item) => item.id));
      older.gone(span.gone);
      held.unverified = span.unverified.filter((item) => unverified.has(item.id));
      held.apart = span.unverified.filter((item) => apart.has(item.id));
      older.took(span.window.rows, held.unverified.length > 0);
      held.window = span.window;
      yield* keepNow(held);

      return span.window.before === undefined ? {} : { next: span.window.before };
    });

  const instantMoved = Effect.suspend(() => {
    const held = holding;

    if (held === undefined || held.unverified.length === 0) return Effect.void;
    const off = held.unverified.filter((item) => !instantRow(item, held.holders));

    if (off.length === 0) return Effect.void;
    const ids = new Set(off.map((item) => item.id));
    held.unverified = held.unverified.filter((item) => !ids.has(item.id));
    older.gone([...ids]);

    return keepNow(held);
  });

  return {
    page,
    instantMoved,
    clear: () => {
      holding = undefined;
    },
  };
}
