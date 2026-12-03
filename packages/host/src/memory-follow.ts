import {
  AGENT_CALL_FAILURE,
  type MemoriesAnswerView,
  type MemoryForgetParams,
  type MemorySaveAnswerView,
  type MemorySaveParams,
} from "@repo/features/agent-view";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  type MemoryLiveRow,
  memoriesOfLiveRows,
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
import { type HeldKept, type HeldKeptStore, keptHeld, NOT_STORED, turningOf } from "./held-kept.js";
import { type HeldSlice, heldSlice } from "./live-collection.js";
import { followLiveRead, type LiveReadUnanswered } from "./live-read-follow.js";

/**
 * memory-follow.ts -- each workspace's memories the windows hold, followed over the service's held poll into the sync engine's pool by their ids, told whole on their app-state slice, and a forget drawn gone over them the moment it is asked.
 *
 * Settings › Memory holds its workspace's memories, and a Manager's Settings
 * › Memory that Manager's own (`managerId`), each its own read of the
 * workspace, and the host follows
 * them while any window holds them and a while after (`heldSlice`), so a
 * memory an agent keeps, corrects, or another member forgets draws on every
 * open page within the service's coalesce window. Each memory is one row of
 * the pool (`@repo/sync`), by its id, and the page draws them as the held
 * read answers them (`@repo/features/memory-live`), followed as every pool
 * read is (`followLiveRead`). A forget is a write the pool draws over its
 * memory at once (`memoryForget`), standing until the read carries its
 * transaction, so no answer from before it puts the memory back, and taken
 * back where the service refused it. One of a memory already gone commits
 * nothing and answers no transaction, so it settles on its own answer. A
 * correction (`memorySave` naming the memory it replaces) draws its new
 * words over the memory at once and takes the memory the service answered
 * in its place, since a keep answers no transaction; a new memory draws
 * once the read carries it, but under Instant surfaces, where it is drawn at
 * once on its own read under a key the host mints and stands as the memory
 * the service answered until the read carries it (`memoryDrawn`). A read of
 * a workspace the account is no member
 * of is told unanswered and ends. Each workspace's own memories last read
 * are kept on the account's disk (`held-kept.ts`), so Settings › Memory
 * draws them at once on a launch while the read asks for what changed.
 */

/** A memory as the pool holds it, by its id, every write to it a change of its fields or its deletion. */
const MEMORY = fieldKind((row: MemoryLiveRow) => row.id);

/** Whose memories one held read is: a workspace's own, or one Manager's alone in it. */
export class MemoriesKey extends Data.Class<{
  readonly workspaceId: string;
  /** The Manager whose own memories the read is; none for the workspace's own. */
  readonly managerId: string | undefined;
}> {}

export interface MemoriesFollowDependencies {
  /** One workspace's memories, or one Manager's in it, sealed for `userId`, its rows inline at the poll address where it polls, held past `after` where it names one. */
  readonly seal: (
    key: MemoriesKey,
    userId: string,
    poll: boolean,
    after?: string,
  ) => Effect.Effect<WorkspaceMemoriesLiveAnswer | LiveReadUnanswered>;
  /** The account signed in, which every seal names; none while nobody is. */
  readonly accountId: () => string | undefined;
  /** Whether the account gate stands open, so a follow may read. */
  readonly gate: () => boolean;
  /** The sync engine's pool, which each held workspace's memories stand in while it is followed. */
  readonly pool: EntityPool;
  readonly tell: (held: AppMemories) => void;
  /** Where the account keeps each workspace's own memories last read across a launch; none keeps nothing past the session. */
  readonly held?: HeldKeptStore | undefined;
  /** The new memories being drawn at once, whose read adopts each; none draws none. */
  readonly made?: MemoriesMade | undefined;
  /** Whether Instant surfaces is on in the workspace named, behind which a Manager's own memories are kept; off keeps them not, as before. */
  readonly instant?: ((workspaceId: string) => boolean) | undefined;
}

/**
 * Each new memory drawn at once and not yet sent, by the key minted for it,
 * and whose memories it is among. Note that a memory's row names no
 * workspace, so its read is told here which row it adopts as the save is
 * drawn, and the entry goes as the save is sent.
 */
export type MemoriesMade = Map<string, MemoriesKey>;

/**
 * `rows` with only the first row of each id, as the pool shows them: a read's
 * own rows before those a write made. Note that a new memory drawn under a
 * minted key stands as the memory the service kept once it answers, so it
 * names the id the read carries too until the save stands down, and is
 * drawn once.
 */
function firstOfEachId(rows: readonly MemoryLiveRow[]): readonly MemoryLiveRow[] {
  const seen = new Set<string>();

  return rows.filter((row) => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);

    return true;
  });
}

/** How many workspaces keep their memories across a launch, and how many Managers their own, the oldest kept let go first. */
const KEPT_MEMORIES = { WORKSPACES: 10, MANAGERS: 20 } as const;

/**
 * Each workspace's own memories last read, kept in `store` by the workspace,
 * and each Manager's own by the Manager alone, since its id names the
 * workspace it stands in, whole where they fit the kept bound and not kept
 * past it. Note that a Manager's are kept only behind Instant surfaces in
 * its workspace (`instant`), as its Settings › Memory reads them.
 */
function keptMemories(
  store: HeldKeptStore,
  instant: (workspaceId: string) => boolean,
): HeldKept<MemoriesKey, readonly MemorySummary[]> {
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
    loaded: ({ workspaceId, managerId }) => {
      if (managerId === undefined) return kept.loaded(workspaceId);

      return Effect.suspend(() =>
        instant(workspaceId) ? managers.loaded(managerId) : Effect.undefined,
      );
    },
    keep: ({ workspaceId, managerId }, memories) => {
      if (managerId === undefined) return kept.keep(workspaceId, memories);

      return Effect.suspend(() =>
        instant(workspaceId) ? managers.keep(managerId, memories) : Effect.void,
      );
    },
    // Note that a Manager's copy is let go whether or not the experiment is on, so none stands to draw once it is.
    forget: ({ workspaceId, managerId }) =>
      managerId === undefined ? kept.forget(workspaceId) : managers.forget(managerId),
    turnedOn: kept.turnedOn,
    // Note that a Manager's own memories are drawn behind the experiment in its workspace, so its hold lays them again once it turns on.
    behindExperiment: true,
  };
}

/**
 * The held lifetime over every workspace's memories the windows hold, and
 * every Manager's (`heldSlice`), keyed by the workspace and then whose they
 * are (`memoriesHolder`), told whole on their slice: each read as its follow
 * last told it, kept where a later read does not answer, and failed where it
 * never answered.
 */
export function heldMemories(
  dependencies: MemoriesFollowDependencies,
): Effect.Effect<HeldSlice<MemoriesKey>, never, Scope.Scope> {
  return heldSlice<typeof LIVE_READ.MEMORIES, MemoriesKey>({
    empty: NO_KEYS_HELD,
    path: (key) => [key.workspaceId, memoriesHolder(key.managerId)],
    gate: dependencies.gate,
    follow: (key, answers) => {
      // The account the follow starts for, which every seal names, so one under another's session is refused as signed out.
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
          // Note that a workspace the account is no member of is followed no longer.
          endsFollow: (failure) => failure === AGENT_CALL_FAILURE.NOT_FOUND,
          draw: (rows) => memoriesOfLiveRows(firstOfEachId(rows)),
          adopts: (row) => Equal.equals(dependencies.made?.get(row.id), key),
        },
        answers,
      );
    },
    tell: dependencies.tell,
    kept:
      dependencies.held === undefined
        ? NOT_STORED
        : keptMemories(
            dependencies.held,
            (workspaceId) => dependencies.instant?.(workspaceId) === true,
          ),
  });
}

/**
 * A memory forgotten, gone at once from every held read of its workspace,
 * sent as `send` asks. Note that a forget the service took answers the
 * memories as they then stand, and waits on the transaction it deleted in,
 * where it deleted one; a refusal puts the memory back.
 */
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

/**
 * A memory a member keeps, as it is drawn before the service answers: under
 * `id`, a key minted for it, kept by `keeper`, at `now`. Note that it is
 * drawn as one the reader may not change, so no Edit or Delete opens on a
 * key the service never knew; the memory the service kept takes its place
 * with its own id as it answers.
 */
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
  };
}

/** A memory's row as the service's answer says it stands. */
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
  };
}

/** A memory saved, and the row a new one is drawn as at once, where it is. */
export interface MemorySave {
  readonly save: MemorySaveParams;
  readonly drawn: MemoryLiveRow | undefined;
}

/** A memory the service kept, laid under its own id on the read the drawn one stood on, until that read carries it. */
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

/** Where a new memory is drawn at once: the pool, and the memories being drawn, whose read adopts each. */
export interface MemoryDrawing {
  readonly pool: EntityPool;
  readonly made: MemoriesMade;
}

/**
 * A memory kept in the reader's own words, or corrected in place where it
 * names the memory it `replaces`, sent as `send` asks. Note that a
 * correction's words are drawn over the memory at once, and the memory the
 * service answered is taken in the read's place, because a keep answers no
 * transaction for the read to carry; a refusal puts the old words back. A
 * new memory changes no row the read holds, so it draws as the read carries
 * it, but where it is `drawn`: made at once under its minted key on the read
 * `drawing` names, standing as the memory the service answered, drawn once
 * beside the read's own (`firstOfEachId`), until that memory is laid under
 * its own id, and taken back on a refusal.
 */
export function memorySave(
  send: (save: MemorySaveParams) => Effect.Effect<MemorySaveAnswerView>,
  drawing?: MemoryDrawing,
): WriteDeclaration<MemoryLiveRow, FieldChange<MemoryLiveRow>, MemorySave, MemorySaveAnswerView> {
  /** The memory the service kept laid under its own id on the read `place` names. */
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
        : () => ({ text: save.text }),
    send: ({ save, drawn }) =>
      Effect.suspend(() => {
        const place = drawn === undefined ? undefined : drawing?.made.get(drawn.id);

        // Note that the read adopted the drawn memory as it was drawn, so it is told of it no longer.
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
              }),
            });
          },
        );
      }),
  };
}
