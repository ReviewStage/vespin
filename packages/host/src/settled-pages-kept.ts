/**
 * settled-pages-kept.ts -- the pages of a workspace's settled tasks its Tasks list read, kept behind Instant surfaces so the next launch draws them at once and pages on past them.
 *
 * A list showing finished work in full reads a workspace's Done and
 * Canceled tasks past what the task list holds a page at a time
 * (`TASKS_SETTLED_PAGE`, `compose-tasks.ts`), each drawn into the list as a
 * cold task for the session. Behind Instant surfaces in that workspace the
 * pages read are held as well as a log of their own
 * (`kept-older-pages.ts`), and the newest of them a bound allows are kept on
 * the account's disk (`keptSettledPages`), each task with its agents as the
 * page answered them.
 *
 * The list asking for a workspace's newest page draws what was kept at
 * once, as cold tasks, and reads the kept span again fresh before it
 * answers: a task it no longer holds, as one deleted or refused, is let go
 * of the list, and the next page is read below where the fresh span ends,
 * so the list pages on past what was drawn, never through it again. An
 * older page is laid below the pages held, as the session laid it before
 * anything was kept.
 */

import {
  type SettledPageCursor,
  TASK_PAGE_READ,
  type TaskListLiveRows,
} from "@repo/features/task-list-live";
import { Effect, Schema } from "effect";
import { type HeldKept, type HeldKeptStore, keptHeld } from "./held-kept.js";
import type { LogPage, LogWindow } from "./kept-log.js";
import {
  keptPages,
  reconciledBelow,
  rowsJoined,
  spanReadAgain,
  withPageRead,
} from "./kept-older-pages.js";

/** How many workspaces' settled pages are kept, the most recently kept first. */
const KEPT_WORKSPACES = 8;

/** The most characters of task JSON a workspace's pages keep beyond their newest page, which stands whole. */
const KEPT_TASKS_ROOM = 192 * 1024;

/** The most characters one workspace's kept pages come to, agents with them; one past it is not kept. */
const KEPT_CHARACTERS = 512 * 1024;

/** A page of settled tasks as the service answered it, with their agents. */
type SettledPageRows = typeof TASK_PAGE_READ.rows.Type;

/** A task of a page, as the service answered it. */
type SettledTask = SettledPageRows["tasks"][number];

/** An agent of a page, as the service answered it. */
type SettledAgent = SettledPageRows["agents"][number];

/** A page of settled tasks as the list read it: its rows, and the cursor the page after it is read below, none after the last. */
export interface SettledPageRead {
  readonly rows: SettledPageRows;
  readonly next?: SettledPageCursor | undefined;
}

const cursorSchema = Schema.Struct({ finishedAt: Schema.Number, taskId: Schema.String });

/** What one workspace's settled pages keep across a launch: the tasks, oldest first, their agents, where older than them is read, and where each page began. */
const keptSettledSchema = Schema.Struct({
  ...TASK_PAGE_READ.rows.fields,
  before: Schema.optionalKey(cursorSchema),
  starts: Schema.optionalKey(
    Schema.Array(Schema.Struct({ from: Schema.String, before: Schema.optionalKey(cursorSchema) })),
  ),
});

type KeptSettledPages = typeof keptSettledSchema.Type;

/** The settled pages a workspace's list laid, oldest first. */
type SettledWindow = LogWindow<SettledTask, SettledPageCursor>;

/** Where a list's settled pages stand as a page is answered: the cursor the next is read below, none after the last, or that the service did not answer. */
type SettledPageAnswer = { readonly next?: SettledPageCursor } | { readonly failed: true };

/** One workspace's settled pages as the session holds them: the log they laid, none before one is read, the agents of their tasks by id, and the tasks a launch before kept that drew and no page read since has said of (`reconciled`). */
interface Holding {
  window: SettledWindow | undefined;
  readonly agents: Map<string, SettledAgent>;
  unverified: readonly SettledTask[];
  /** The tasks a read again that did not finish drew, which no window holds, said of as a later page reaches past them. */
  apart: readonly SettledTask[];
}

interface SettledPagesKeep {
  /** Answers the list's page of `workspaceId` below `before`, read through `read`, which draws each page; the newest drawing what was kept first through `drawKept`, then reading the span held again and letting go through `gone` of each task it no longer holds. */
  readonly page: (
    workspaceId: string,
    before: SettledPageCursor | undefined,
    io: {
      readonly read: (
        before: SettledPageCursor | undefined,
      ) => Effect.Effect<SettledPageRead | undefined>;
      readonly drawKept: (rows: TaskListLiveRows) => Effect.Effect<void>;
      readonly gone: (taskIds: readonly string[]) => Effect.Effect<void>;
    },
  ) => Effect.Effect<SettledPageAnswer>;
  /** Lets go through `gone` of the tasks a launch before kept that drew and no page has said of since, in each workspace Instant surfaces is no longer on in, as `instantIn` now says, or the account no longer reads, and of what its pages held. */
  readonly instantMoved: (
    instantIn: (workspaceId: string) => boolean,
    gone: (taskIds: readonly string[]) => Effect.Effect<void>,
  ) => Effect.Effect<void>;
  /** Lets go of every workspace's pages held, as a list drawn anew, or a sign-out, does. */
  readonly clear: () => void;
}

/** A workspace's settled pages kept in `store`, the newest few workspaces', at a version a change to what is kept bumps. */
export function keptSettledPages(store: HeldKeptStore): HeldKept<string, KeptSettledPages> {
  return keptHeld(store, {
    read: "settled-tasks",
    version: 1,
    entries: KEPT_WORKSPACES,
    characters: KEPT_CHARACTERS,
    keyOf: (workspaceId) => workspaceId,
    schema: keptSettledSchema,
    keptOf: (kept) => kept,
    rowsOf: (kept) => kept,
  });
}

/** `read`'s tasks as a log's page, oldest first, read below where it says. */
function pageOf(read: SettledPageRead): LogPage<SettledTask, SettledPageCursor> {
  const rows = read.rows.tasks.toReversed();

  return read.next === undefined ? { rows } : { rows, before: read.next };
}

/** Whether two cursors name one place, as one handed back through a window is a copy of the one the host answered. */
function sameCursor(one: SettledPageCursor | undefined, other: SettledPageCursor): boolean {
  return one?.finishedAt === other.finishedAt && one.taskId === other.taskId;
}

/** When `task` was finished, as its list orders settled tasks (`settledPageCursorOf`). */
function finishedAt(task: SettledTask): number {
  return task.completedAt ?? task.updatedAt;
}

/** The answer that pages on below `next`, none after the last. */
function answerOf(next: SettledPageCursor | undefined): SettledPageAnswer {
  return next === undefined ? {} : { next };
}

/** A workspace's settled pages held and kept in `kept`, none held until its list reads one. */
export function settledPagesKeep(
  kept: HeldKept<string, KeptSettledPages> | undefined,
): SettledPagesKeep {
  let holdings = new Map<string, Holding>();

  const holdingOf = (workspaceId: string): Holding => {
    const held = holdings.get(workspaceId);

    if (held !== undefined) return held;
    const fresh: Holding = { window: undefined, agents: new Map(), unverified: [], apart: [] };
    holdings.set(workspaceId, fresh);

    return fresh;
  };

  /** `held` with `rows`' agents in place of those it held of their tasks, since a page answers every agent of each task it holds. */
  const withAgents = (held: Holding, rows: SettledPageRows) => {
    const taskIds = new Set(rows.tasks.map((task) => task.id));

    for (const [id, agent] of held.agents) {
      if (agent.taskId !== null && taskIds.has(agent.taskId)) held.agents.delete(id);
    }

    for (const agent of rows.agents) held.agents.set(agent.id, agent);
  };

  /** Lets go through `gone` of the tasks `held` drew from a launch before that its pages now say are gone, those they have not reached still unverified. */
  // Note that a page laid below the window says only of the tasks older than those it held, since it answers none above its cursor.
  const reconcile = (
    held: Holding,
    page: LogPage<SettledTask, SettledPageCursor>,
    ceiling: number,
    gone: (taskIds: readonly string[]) => Effect.Effect<void>,
  ): Effect.Effect<void> =>
    Effect.suspend(() => {
      const unverified = reconciledBelow(held.unverified, page, ceiling, finishedAt);
      const apart = reconciledBelow(held.apart, page, ceiling, finishedAt);
      held.unverified = unverified.unverified;
      held.apart = apart.unverified;

      return gone([...unverified.gone, ...apart.gone]);
    });

  // Note that only a holding still the session's is kept, so a page answering after the list was drawn anew keeps nothing.
  const keepNow = (workspaceId: string, held: Holding): Effect.Effect<void> =>
    Effect.suspend(() => {
      const { window } = held;

      if (kept === undefined || holdings.get(workspaceId) !== held || window === undefined) {
        return Effect.void;
      }

      const run = keptPages(window, KEPT_TASKS_ROOM);
      const taskIds = new Set(run.rows.map((row) => row.id));

      const agents = [...held.agents.values()].filter(
        (agent) => agent.taskId !== null && taskIds.has(agent.taskId),
      );

      return kept.keep(workspaceId, {
        tasks: run.rows,
        agents,
        ...(run.before === undefined ? undefined : { before: run.before }),
        ...(run.starts === undefined ? undefined : { starts: run.starts }),
      });
    });

  const page: SettledPagesKeep["page"] = (workspaceId, before, io) =>
    Effect.gen(function* () {
      const held = holdingOf(workspaceId);

      /** Reads the page below `at`, its agents taken beside those held, and each of its tasks the service's again, no longer unverified. */
      const read = (at: SettledPageCursor | undefined) =>
        Effect.map(io.read(at), (landed) => {
          if (landed === undefined) return landed;
          withAgents(held, landed.rows);
          const answered = new Set(landed.rows.tasks.map((task) => task.id));
          held.unverified = held.unverified.filter((task) => !answered.has(task.id));

          return landed;
        });

      if (before !== undefined) {
        const landed = yield* read(before);

        if (landed === undefined) return { failed: true } as const;

        const below = held.window;
        const page = pageOf(landed);
        // Note that the page is laid on the pages held only where it was read below their own cursor as it lands.
        const at = below?.before !== undefined && sameCursor(below.before, before);

        const laid =
          at && below?.before !== undefined ? withPageRead(below, below.before, page) : undefined;

        if (below !== undefined && laid !== undefined) {
          held.window = laid;
          yield* reconcile(held, page, Math.min(...below.rows.map(finishedAt)), io.gone);
        }

        yield* keepNow(workspaceId, held);

        return answerOf(landed.next);
      }

      // Note that a list never read this session draws what a launch before kept, before the service answers.
      if (held.window === undefined && kept !== undefined) {
        const stored = yield* kept.loaded(workspaceId);

        if (stored !== undefined && stored.tasks.length > 0 && holdings.get(workspaceId) === held) {
          const { tasks, agents, ...window } = stored;
          yield* io.drawKept({ tasks, agents });
          withAgents(held, { tasks, agents });
          held.window = { rows: tasks, ...window };
          held.unverified = tasks;
        }
      }

      const stood = held.window;

      if (stood === undefined) {
        const landed = yield* read(undefined);

        if (landed === undefined) return { failed: true } as const;
        held.window = withPageRead(undefined, undefined, pageOf(landed));
        yield* keepNow(workspaceId, held);

        return answerOf(landed.next);
      }

      let landedRows: readonly SettledTask[] = [];

      const span = yield* spanReadAgain(
        stood,
        rowsJoined(rowsJoined(stood.rows, held.unverified), held.apart),
        (at) =>
          Effect.map(read(at), (landed) => {
            if (landed === undefined) return undefined;
            landedRows = rowsJoined(landed.rows.tasks, landedRows);

            return pageOf(landed);
          }),
        finishedAt,
      );

      // Note that what a read again that did not finish drew stands apart from the window, said of by the next.
      if (span === undefined || holdings.get(workspaceId) !== held) {
        if (holdings.get(workspaceId) === held) held.apart = rowsJoined(landedRows, held.apart);

        return { failed: true } as const;
      }

      // Note that a task the span did not reach stays drawn but unverified, said of as the list pages down to it, or by the next span.
      const unverified = new Set(held.unverified.map((task) => task.id));
      const apart = new Set(held.apart.map((task) => task.id));
      yield* io.gone(span.gone);
      held.unverified = span.unverified.filter((task) => unverified.has(task.id));
      held.apart = span.unverified.filter((task) => apart.has(task.id));
      held.window = span.window;
      yield* keepNow(workspaceId, held);

      return answerOf(span.window.before);
    });

  const instantMoved: SettledPagesKeep["instantMoved"] = (instantIn, gone) =>
    Effect.suspend(() => {
      const off = [...holdings].filter(([workspaceId]) => !instantIn(workspaceId));

      for (const [workspaceId] of off) holdings.delete(workspaceId);

      return gone(off.flatMap(([, held]) => held.unverified.map((task) => task.id)));
    });

  return {
    page,
    instantMoved,
    clear: () => {
      holdings = new Map();
    },
  };
}
