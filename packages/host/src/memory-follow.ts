import {
  AGENT_CALL_FAILURE,
  type MemoriesAnswerView,
  type MemoryForgetParams,
  type MemorySaveAnswerView,
  type MemorySaveParams,
} from "@repo/features/agent-view";
import { orderedLiveRows } from "@repo/features/live-read";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  type MemoryLiveRow,
  memorySummaryOf,
  WORKSPACE_MEMORIES_READ,
  type WorkspaceMemoriesLiveAnswer,
} from "@repo/features/memory-live";
import { type MemorySummary, memorySummarySchema } from "@repo/features/memory-wire";
import {
  type EntityPool,
  type FieldChange,
  fieldKind,
  type Refused,
  ROW_GONE,
  type WriteDeclaration,
  type Written,
} from "@repo/sync";
import { Data, Effect, Equal, Schema, type Scope } from "effect";
import { type AppMemories, memoriesHolder, NO_KEYS_HELD } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";
import { type HeldSlice, heldSlice } from "./live-collection.js";
import { followLiveRead, type LiveReadUnanswered } from "./live-read-follow.js";

const MEMORY = fieldKind((row: MemoryLiveRow) => row.id);

export class MemoriesKey extends Data.Class<{
  readonly workspaceId: string;
  readonly managerId: string | undefined;
}> {}

export interface MemoriesFollowDependencies {
  readonly seal: (
    key: MemoriesKey,
    userId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<WorkspaceMemoriesLiveAnswer | LiveReadUnanswered>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly pool: EntityPool;
  readonly tell: (held: AppMemories) => void;
  readonly held?: HeldKeptStore | undefined;
  readonly made?: MemoriesMade | undefined;
}

export type MemoriesMade = Map<string, MemoriesKey>;

function firstOfEachId(rows: readonly MemoryLiveRow[]): readonly MemoryLiveRow[] {
  const seen = new Set<string>();

  return rows.filter((row) => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);

    return true;
  });
}

const KEPT_MEMORIES = { WORKSPACES: 10, MANAGERS: 20 } as const;

function keptMemories(store: HeldKeptStore): HeldKept<MemoriesKey, readonly MemorySummary[]> {
  const managers = keptHeld(store, {
    read: "manager-memories",
    version: 1,
    entries: KEPT_MEMORIES.MANAGERS,
    keyOf: (managerId: string) => managerId,
    schema: Schema.Array(memorySummarySchema),
    keptOf: (memories: readonly MemorySummary[]) => memories,
    rowsOf: (memories): readonly MemorySummary[] => memories,
  });

  const kept = keptHeld(store, {
    read: "memories",
    version: 1,
    entries: KEPT_MEMORIES.WORKSPACES,
    keyOf: (workspaceId: string) => workspaceId,
    schema: Schema.Array(memorySummarySchema),
    keptOf: (memories: readonly MemorySummary[]) => memories,
    rowsOf: (memories): readonly MemorySummary[] => memories,
  });

  return {
    loaded: ({ workspaceId, managerId }) =>
      managerId === undefined ? kept.loaded(workspaceId) : managers.loaded(managerId),
    keep: ({ workspaceId, managerId }, memories) =>
      managerId === undefined
        ? kept.keep(workspaceId, memories)
        : managers.keep(managerId, memories),
    forget: ({ workspaceId, managerId }) =>
      managerId === undefined ? kept.forget(workspaceId) : managers.forget(managerId),
  };
}

export function heldMemories(
  dependencies: MemoriesFollowDependencies,
): Effect.Effect<HeldSlice<MemoriesKey>, never, Scope.Scope> {
  return heldSlice<typeof LIVE_READ.MEMORIES, MemoriesKey>({
    empty: NO_KEYS_HELD,
    path: (key) => [key.workspaceId, memoriesHolder(key.managerId)],
    gate: dependencies.gate,
    follow: (key, answers) => {
      const userId = dependencies.accountId();

      return followLiveRead(
        {
          seal: (poll, after) =>
            userId === undefined
              ? Effect.succeed(LIVE_SIGNED_OUT)
              : dependencies.seal(key, userId, poll, after),
          rows: WORKSPACE_MEMORIES_READ.rows,
          part: "memories",
          pool: dependencies.pool,
          kind: MEMORY,
          endsFollow: (failure) => failure === AGENT_CALL_FAILURE.NOT_FOUND,
          beside: () => undefined,
          draw: (rows) =>
            orderedLiveRows(WORKSPACE_MEMORIES_READ.parts.memories, firstOfEachId(rows)).map(
              memorySummaryOf,
            ),
          adopts: (row) => Equal.equals(dependencies.made?.get(row.id), key),
        },
        answers,
      );
    },
    tell: dependencies.tell,
    kept: dependencies.held === undefined ? NOT_STORED : keptMemories(dependencies.held),
  });
}

export function memoryForget(
  send: (forget: MemoryForgetParams) => Effect.Effect<MemoriesAnswerView>,
): WriteDeclaration<
  MemoryLiveRow,
  FieldChange<MemoryLiveRow>,
  MemoryForgetParams,
  MemoriesAnswerView
> {
  return {
    kind: MEMORY,
    keys: (forget) => [forget.id],
    change: () => () => ROW_GONE,
    send: (forget) =>
      Effect.map(send(forget), (answer) =>
        "memories" in answer ? { answer, txid: answer.txid } : { refused: answer },
      ),
  };
}

export function memoryDrawn(
  save: MemorySaveParams,
  id: string,
  keeper: { readonly userId: string; readonly name: string } | undefined,
  now: number,
): MemoryLiveRow {
  return {
    id,
    text: save.text,
    keeperId: keeper?.userId ?? null,
    keeperName: keeper?.name ?? null,
    forgettable: false,
    createdAt: now,
    updatedAt: now,
    sourceAgentId: null,
    sourceMessageId: null,
    sourceTaskId: null,
    sourceTaskName: null,
    recalls30d: 0,
    lastRecalledAt: null,
    ...(save.pinned === undefined ? undefined : { pinned: save.pinned }),
  };
}

function memoryRowOf(memory: MemorySummary): MemoryLiveRow {
  const { source, managerSource } = memory;

  return {
    id: memory.id,
    text: memory.text,
    keeperId: memory.keptBy?.userId ?? null,
    keeperName: memory.keptBy?.name ?? null,
    forgettable: memory.forgettable,
    createdAt: memory.createdAt,
    updatedAt: memory.updatedAt,
    sourceAgentId: source?.agentId ?? managerSource?.agentId ?? null,
    sourceMessageId: source?.messageId ?? managerSource?.messageId ?? null,
    sourceTaskId: source?.taskId ?? null,
    sourceTaskName: source?.taskName ?? null,
    ...(managerSource === undefined ? undefined : { sourceManagerName: managerSource.name }),
    recalls30d: memory.recalls30d,
    lastRecalledAt: memory.lastRecalledAt,
    ...(memory.pinned === undefined ? undefined : { pinned: memory.pinned }),
  };
}

export interface MemorySave {
  readonly save: MemorySaveParams;
  readonly drawn: MemoryLiveRow | undefined;
}

const MEMORY_MADE: WriteDeclaration<
  MemoryLiveRow,
  FieldChange<MemoryLiveRow>,
  MemoryLiveRow,
  void
> = {
  kind: MEMORY,
  keys: (row) => [row.id],
  change: (row) => ({ made: row }),
  send: () => Effect.succeed({ answer: undefined, txid: undefined }),
};

export interface MemoryDrawing {
  readonly pool: EntityPool;
  readonly made: MemoriesMade;
}

export function memorySave(
  send: (save: MemorySaveParams) => Effect.Effect<MemorySaveAnswerView>,
  drawing?: MemoryDrawing,
): WriteDeclaration<MemoryLiveRow, FieldChange<MemoryLiveRow>, MemorySave, MemorySaveAnswerView> {
  const landed = (row: MemoryLiveRow, place: MemoriesKey | undefined) =>
    drawing === undefined || place === undefined
      ? Effect.void
      : Effect.suspend(() => {
          drawing.made.set(row.id, place);

          return Effect.ensuring(
            drawing.pool.write(MEMORY_MADE, row),
            Effect.sync(() => drawing.made.delete(row.id)),
          );
        });

  return {
    kind: MEMORY,
    keys: ({ save, drawn }) =>
      save.replaces !== undefined ? [save.replaces] : drawn === undefined ? [] : [drawn.id],
    change: ({ save, drawn }) =>
      save.replaces === undefined && drawn !== undefined
        ? { made: drawn }
        : () => ({
            text: save.text,
            ...(save.pinned === undefined ? undefined : { pinned: save.pinned }),
          }),
    send: ({ save, drawn }) =>
      Effect.suspend(() => {
        const place = drawn === undefined ? undefined : drawing?.made.get(drawn.id);

        if (drawn !== undefined) drawing?.made.delete(drawn.id);

        return Effect.flatMap(
          send(save),
          (
            answer,
          ): Effect.Effect<
            | Written<FieldChange<MemoryLiveRow>, MemorySaveAnswerView>
            | Refused<MemorySaveAnswerView>
          > => {
            if (!("memory" in answer)) return Effect.succeed({ refused: answer });
            const { memory } = answer;

            if (save.replaces === undefined && drawn !== undefined) {
              const row = memoryRowOf(memory);

              return Effect.map(Effect.cached(landed(row, place)), (carried) => ({
                answer,
                txid: undefined,
                standsAs: { made: row },
                taken: () => ({}),
                carried,
              }));
            }

            return Effect.succeed({
              answer,
              txid: undefined,
              taken: () => ({
                text: memory.text,
                keeperId: memory.keptBy?.userId ?? null,
                keeperName: memory.keptBy?.name ?? null,
                forgettable: memory.forgettable,
                updatedAt: memory.updatedAt,
                ...(memory.pinned === undefined ? undefined : { pinned: memory.pinned }),
              }),
            });
          },
        );
      }),
  };
}
