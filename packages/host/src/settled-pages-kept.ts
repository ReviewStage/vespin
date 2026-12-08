import {
  type SettledPageCursor,
  TASK_PAGE_READ,
  type TaskListLiveRows,
} from "@repo/features/task-list-live";
import { taskFinishedAt } from "@repo/features/task-wire";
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

const KEPT_WORKSPACES = 8;

const KEPT_TASKS_ROOM = 192 * 1024;

const KEPT_CHARACTERS = 512 * 1024;

type SettledPageRows = typeof TASK_PAGE_READ.rows.Type;

type SettledTask = SettledPageRows["tasks"][number];

type SettledAgent = SettledPageRows["agents"][number];

export interface SettledPageRead {
  readonly rows: SettledPageRows;
  readonly next?: SettledPageCursor | undefined;
}

const cursorSchema = Schema.Struct({ finishedAt: Schema.Number, taskId: Schema.String });

const keptSettledSchema = Schema.Struct({
  ...TASK_PAGE_READ.rows.fields,
  before: Schema.optionalKey(cursorSchema),
  starts: Schema.optionalKey(
    Schema.Array(Schema.Struct({ from: Schema.String, before: Schema.optionalKey(cursorSchema) })),
  ),
});

type KeptSettledPages = typeof keptSettledSchema.Type;

type SettledWindow = LogWindow<SettledTask, SettledPageCursor>;

type SettledRunEnd = { readonly next?: SettledPageCursor };

type SettledPageAnswer = SettledRunEnd | { readonly failed: true };

interface SettledMoved {
  readonly taken: SettledPageRows;
  readonly left: readonly string[];
  readonly short: boolean;
}

interface Holding {
  window: SettledWindow | undefined;
  readonly agents: Map<string, SettledAgent>;
  unverified: readonly SettledTask[];
  apart: readonly SettledTask[];
}

interface SettledPagesKeep {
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
  readonly moved: (
    workspaceId: string,
    rows: SettledPageRows,
    gone: readonly string[],
  ) => Effect.Effect<SettledMoved>;
  readonly end: (workspaceId: string) => SettledRunEnd | undefined;
  readonly clear: () => void;
}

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

function pageOf(read: SettledPageRead): LogPage<SettledTask, SettledPageCursor> {
  const rows = read.rows.tasks.toReversed();

  return read.next === undefined ? { rows } : { rows, before: read.next };
}

function sameCursor(one: SettledPageCursor | undefined, other: SettledPageCursor): boolean {
  return one?.finishedAt === other.finishedAt && one.taskId === other.taskId;
}

function answerOf(next: SettledPageCursor | undefined): SettledRunEnd {
  return next === undefined ? {} : { next };
}

function ranked(one: SettledTask, other: SettledTask): number {
  const moved = taskFinishedAt(one) - taskFinishedAt(other);

  if (moved !== 0) return moved;

  return one.id < other.id ? -1 : one.id > other.id ? 1 : 0;
}

function oldestOf(rows: readonly SettledTask[]): SettledTask | undefined {
  return rows.reduce<SettledTask | undefined>(
    (oldest, row) => (oldest === undefined || ranked(row, oldest) < 0 ? row : oldest),
    undefined,
  );
}

function olderThan(one: SettledPageCursor, other: SettledPageCursor): boolean {
  if (one.finishedAt !== other.finishedAt) return one.finishedAt < other.finishedAt;

  return one.taskId < other.taskId;
}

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

  const withAgents = (held: Holding, rows: SettledPageRows) => {
    const taskIds = new Set(rows.tasks.map((task) => task.id));

    for (const [id, agent] of held.agents) {
      if (agent.taskId !== null && taskIds.has(agent.taskId)) held.agents.delete(id);
    }

    for (const agent of rows.agents) held.agents.set(agent.id, agent);
  };

  const reconcile = (
    held: Holding,
    page: LogPage<SettledTask, SettledPageCursor>,
    above: readonly SettledTask[],
    gone: (taskIds: readonly string[]) => Effect.Effect<void>,
  ): Effect.Effect<void> =>
    Effect.suspend(() => {
      const unverified = reconciledBelow(held.unverified, page, above, taskFinishedAt);
      const apart = reconciledBelow(held.apart, page, above, taskFinishedAt);
      held.unverified = unverified.unverified;
      held.apart = apart.unverified;

      return gone([...unverified.gone, ...apart.gone]);
    });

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

      const read = (at: SettledPageCursor | undefined) =>
        Effect.map(io.read(at), (landed) => {
          if (landed === undefined) return landed;
          withAgents(held, landed.rows);
          const answered = new Set(landed.rows.tasks.map((task) => task.id));
          held.unverified = held.unverified.filter((task) => !answered.has(task.id));

          return landed;
        });

      if (before !== undefined) {
        const below = held.window;
        const end = below?.before;
        const from = end !== undefined && !olderThan(before, end) ? end : before;
        const landed = yield* read(from);

        if (landed === undefined) return { failed: true } as const;

        const page = pageOf(landed);
        const at = below?.before !== undefined && sameCursor(below.before, from);

        const laid =
          at && below?.before !== undefined ? withPageRead(below, below.before, page) : undefined;

        if (below !== undefined && laid !== undefined) {
          held.window = laid;
          yield* reconcile(held, page, below.rows, io.gone);
        }

        yield* keepNow(workspaceId, held);

        return answerOf(landed.next);
      }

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
        taskFinishedAt,
      );

      if (span === undefined || holdings.get(workspaceId) !== held) {
        if (holdings.get(workspaceId) === held) held.apart = rowsJoined(landedRows, held.apart);

        return { failed: true } as const;
      }

      const unverified = new Set(held.unverified.map((task) => task.id));
      const apart = new Set(held.apart.map((task) => task.id));
      yield* io.gone(span.gone);
      held.unverified = span.unverified.filter((task) => unverified.has(task.id));
      held.apart = span.unverified.filter((task) => apart.has(task.id));
      held.window = span.window;
      yield* keepNow(workspaceId, held);

      return answerOf(span.window.before);
    });

  const moved: SettledPagesKeep["moved"] = (workspaceId, rows, gone) =>
    Effect.suspend((): Effect.Effect<SettledMoved> => {
      const held = holdings.get(workspaceId);
      const window = held?.window;

      if (held === undefined || window === undefined) {
        return Effect.succeed({ taken: { tasks: [], agents: [] }, left: gone, short: false });
      }

      const floor = window.before === undefined ? undefined : oldestOf(window.rows);
      const within = (task: SettledTask) => floor === undefined || ranked(task, floor) >= 0;
      const entered = rows.tasks.filter(within);
      const enteredIds = new Set(entered.map((task) => task.id));
      const outside = rows.tasks.flatMap((task) => (within(task) ? [] : [task.id]));
      const leaving = new Set([...gone, ...outside]);
      const stays = (task: SettledTask) => !leaving.has(task.id) && !enteredIds.has(task.id);
      const laid = [...window.rows.filter(stays), ...entered].toSorted(ranked);
      const standing = new Set(laid.map((task) => task.id));

      const agents = rows.agents.filter(
        (agent) => agent.taskId !== null && standing.has(agent.taskId),
      );

      for (const [id, agent] of held.agents) {
        if (leaving.has(id) || (agent.taskId !== null && leaving.has(agent.taskId))) {
          held.agents.delete(id);
        }
      }

      for (const agent of agents) held.agents.set(agent.id, agent);
      const { starts: _starts, ...stood } = window;
      const starts = (window.starts ?? []).filter((start) => standing.has(start.from));
      held.window = { ...stood, rows: laid, ...(starts.length === 0 ? undefined : { starts }) };
      held.unverified = held.unverified.filter(stays);
      held.apart = held.apart.filter(stays);
      const short = window.before !== undefined && laid.length < window.rows.length;

      return Effect.as(keepNow(workspaceId, held), {
        taken: { tasks: entered, agents },
        left: [...leaving],
        short,
      });
    });

  return {
    page,
    moved,
    end: (workspaceId) => {
      const window = holdings.get(workspaceId)?.window;

      return window === undefined ? undefined : answerOf(window.before);
    },
    clear: () => {
      holdings = new Map();
    },
  };
}
