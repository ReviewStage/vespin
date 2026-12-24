import { memberDb } from "@repo/database/core/scoped-db";
import {
  addTaskBlock,
  readTaskBlocks,
  removeTaskBlock,
  type TaskBlockPair,
} from "@repo/database/models/task-block-store";
import { readTaskHeaders } from "@repo/database/models/task-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { describeWire } from "@repo/wire/effect";
import { Data, Effect, Option, Result, Schema } from "effect";
import { type AnswerReach, answers, REACHED_ROW } from "./answer-reach.js";
import { TASK_REF_INPUT, TASK_REF_WORDS, taskIdsOfInput } from "./task-ref.js";

const MAX_TASKS_PER_LIST = 50;

export const TASK_BLOCK_REFUSAL = {
  NO_TASK:
    "Not run: a task named in blockedBy or blocks is no task of your workspace, so it is none " +
    `you can join to this one; ${AGENT_TOOL.LIST_TASKS} names them.`,
  SELF: "Not run: a task does not block itself; name another task in blockedBy and blocks.",
  CYCLE:
    "Not run: that block would close a cycle, since the task it would block already blocks the " +
    "blocker, directly or through other tasks; take away the block that runs the other way first.",
} as const;

export const TASK_IDS = Schema.Array(TASK_REF_INPUT).check(Schema.isMaxLength(MAX_TASKS_PER_LIST));

const blockChangesInput = (side: string) =>
  describeWire(
    Schema.Struct({
      add: Schema.optionalKey(TASK_IDS),
      remove: Schema.optionalKey(TASK_IDS),
    }),
    `Its ${side}, changed: tasks of your workspace to add and to take away, each by ${TASK_REF_WORDS}.`,
  );

export const BLOCKED_BY_INPUT = blockChangesInput("blocked-by (the tasks it waits on)");

export const BLOCKS_INPUT = blockChangesInput("blocks (the tasks that wait on it)");

interface BlockSideChanges {
  readonly add?: readonly string[];
  readonly remove?: readonly string[];
}

export interface TaskBlockChanges {
  readonly blockedBy?: BlockSideChanges;
  readonly blocks?: BlockSideChanges;
}

export interface TaskBlockWrites {
  readonly removes: readonly TaskBlockPair[];
  readonly adds: readonly TaskBlockPair[];
}

class TaskBlockRefused extends Data.TaggedError("TaskBlockRefused")<{
  readonly words: string;
}> {}

type TaskBlockReading = {
  readonly id: string;
  readonly name: string;
  readonly status: string;
};

export function blockChangesNamed(changes: TaskBlockChanges): boolean {
  return changes.blockedBy !== undefined || changes.blocks !== undefined;
}

interface BlockChangesById {
  blockedBy?: BlockSideChanges;
  blocks?: BlockSideChanges;
}

const BLOCK_LISTS = [
  ["blockedBy", "add"],
  ["blockedBy", "remove"],
  ["blocks", "add"],
  ["blocks", "remove"],
] as const;

const blockChangesByIdOf = (userId: string, workspaceId: string, changes: TaskBlockChanges) =>
  Effect.gen(function* () {
    const byId: BlockChangesById = {};

    for (const [side, list] of BLOCK_LISTS) {
      const written = changes[side]?.[list];

      if (written === undefined) continue;

      const field = `${side}.${list}`;

      const ids = yield* taskIdsOfInput(
        userId,
        workspaceId,
        { opening: "Not run", field },
        written,
      );

      if (Result.isFailure(ids)) return Result.fail(ids.failure);
      byId[side] = { ...byId[side], [list]: ids.success };
    }

    return Result.succeed(byId);
  });

function pairsOf(
  taskId: string,
  otherIds: readonly string[] | undefined,
  side: keyof TaskBlockChanges,
): TaskBlockPair[] {
  return (otherIds ?? []).map((otherId) =>
    side === "blockedBy"
      ? { blockerTaskId: otherId, blockedTaskId: taskId }
      : { blockerTaskId: taskId, blockedTaskId: otherId },
  );
}

export const blockWritesAsked = (
  userId: string,
  workspaceId: string,
  taskId: string,
  changes: TaskBlockChanges,
) =>
  Effect.gen(function* () {
    const named = yield* blockChangesByIdOf(userId, workspaceId, changes);

    if (Result.isFailure(named)) return Result.fail(named.failure);
    const { blockedBy, blocks } = named.success;

    const writes: TaskBlockWrites = {
      removes: [
        ...pairsOf(taskId, blockedBy?.remove, "blockedBy"),
        ...pairsOf(taskId, blocks?.remove, "blocks"),
      ],
      adds: [
        ...pairsOf(taskId, blockedBy?.add, "blockedBy"),
        ...pairsOf(taskId, blocks?.add, "blocks"),
      ],
    };

    const others = new Set(tasksOfWrites(writes));

    if (writes.adds.some((pair) => pair.blockerTaskId === pair.blockedTaskId)) {
      return Result.fail(TASK_BLOCK_REFUSAL.SELF);
    }

    others.delete(taskId);
    const headers = yield* readTaskHeaders(yield* memberDb(userId), [...others]);

    for (const otherId of others) {
      if (headers.get(otherId)?.workspaceId !== workspaceId) {
        return Result.fail(TASK_BLOCK_REFUSAL.NO_TASK);
      }
    }

    return Result.succeed(writes);
  });

export function tasksOfWrites(writes: TaskBlockWrites): string[] {
  return [...writes.removes, ...writes.adds].flatMap((pair) => [
    pair.blockerTaskId,
    pair.blockedTaskId,
  ]);
}

export const writeTaskBlocks = (userId: string, writes: TaskBlockWrites) =>
  Effect.gen(function* () {
    let changed = false;

    for (const pair of writes.removes) {
      const removed = yield* removeTaskBlock(yield* memberDb(userId), pair);

      if (Option.isNone(removed))
        return yield* new TaskBlockRefused({ words: TASK_BLOCK_REFUSAL.NO_TASK });
      changed ||= removed.value.txid !== undefined;
    }

    for (const pair of writes.adds) {
      const added = yield* addTaskBlock(yield* memberDb(userId), pair).pipe(
        Effect.catchTags({
          TaskBlockSelf: () => new TaskBlockRefused({ words: TASK_BLOCK_REFUSAL.SELF }),
          TaskBlockAcrossWorkspaces: () =>
            new TaskBlockRefused({ words: TASK_BLOCK_REFUSAL.NO_TASK }),
          TaskBlockCycle: () => new TaskBlockRefused({ words: TASK_BLOCK_REFUSAL.CYCLE }),
        }),
      );

      if (Option.isNone(added))
        return yield* new TaskBlockRefused({ words: TASK_BLOCK_REFUSAL.NO_TASK });
      changed ||= added.value.txid !== undefined;
    }

    return changed;
  });

const readingsOf = (userId: string, taskIds: readonly string[], reach: AnswerReach | undefined) =>
  Effect.map(
    Effect.flatMap(memberDb(userId), (db) => readTaskHeaders(db, taskIds)),
    (headers) =>
      taskIds.flatMap((taskId): TaskBlockReading[] => {
        const header = headers.get(taskId);

        if (
          header === undefined ||
          !answers(reach, { kind: REACHED_ROW.TASK, id: taskId, ...header })
        )
          return [];
        const { name, status } = header;

        return [{ id: taskId, name, status }];
      }),
  );

export const taskBlockReadings = (
  userId: string,
  blocks: { readonly blockedBy?: readonly string[]; readonly blocks?: readonly string[] },
  reach: AnswerReach | undefined,
) =>
  Effect.all({
    blockedBy: readingsOf(userId, blocks.blockedBy ?? [], reach),
    blocks: readingsOf(userId, blocks.blocks ?? [], reach),
  });

export const taskBlockReadingsNow = (
  userId: string,
  taskId: string,
  reach: AnswerReach | undefined,
) =>
  Effect.flatMap(
    Effect.flatMap(memberDb(userId), (db) => readTaskBlocks(db, taskId)),
    (read) =>
      taskBlockReadings(
        userId,
        Option.getOrElse(read, () => ({ blockedBy: [], blocks: [] })),
        reach,
      ),
  );
