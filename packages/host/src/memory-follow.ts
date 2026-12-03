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
  ROW_GONE,
  type WriteDeclaration,
} from "@repo/sync";
import { Data, Effect, Schema, type Scope } from "effect";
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
 * once the read carries it. A read of a workspace the account is no member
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
}

/** How many workspaces keep their memories across a launch, the oldest kept let go first. */
const KEPT_MEMORIES = 10;

/**
 * Each workspace's own memories last read, kept in `store` by the workspace,
 * whole where they fit the kept bound and not kept past it. Note that a
 * Manager's own memories are not kept, since only Settings › Memory opens
 * on the first frame of a launch, and its key would name two ids.
 */
function keptMemories(store: HeldKeptStore): HeldKept<MemoriesKey, readonly MemorySummary[]> {
  const kept = keptHeld(store, {
    read: "memories",
    version: 1,
    entries: KEPT_MEMORIES,
    keyOf: (workspaceId: string) => workspaceId,
    schema: Schema.Array(memorySummarySchema),
    keptOf: (memories: readonly MemorySummary[]) => memories,
    rowsOf: (memories): readonly MemorySummary[] => memories,
  });

  return {
    loaded: (key) =>
      key.managerId === undefined ? kept.loaded(key.workspaceId) : Effect.undefined,
    keep: (key, memories) =>
      key.managerId === undefined ? kept.keep(key.workspaceId, memories) : Effect.void,
    forget: (key) => (key.managerId === undefined ? kept.forget(key.workspaceId) : Effect.void),
    ...turningOf(kept),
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
          draw: memoriesOfLiveRows,
        },
        answers,
      );
    },
    tell: dependencies.tell,
    kept: dependencies.held === undefined ? NOT_STORED : keptMemories(dependencies.held),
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
 * A memory kept in the reader's own words, or corrected in place where it
 * names the memory it `replaces`, sent as `send` asks. Note that a
 * correction's words are drawn over the memory at once, and the memory the
 * service answered is taken in the read's place, because a keep answers no
 * transaction for the read to carry; a refusal puts the old words back. A
 * new memory changes no row the read holds, so it draws as the read carries
 * it.
 */
export function memorySave(
  send: (save: MemorySaveParams) => Effect.Effect<MemorySaveAnswerView>,
): WriteDeclaration<
  MemoryLiveRow,
  FieldChange<MemoryLiveRow>,
  MemorySaveParams,
  MemorySaveAnswerView
> {
  return {
    kind: MEMORY,
    keys: (save) => (save.replaces === undefined ? [] : [save.replaces]),
    change: (save) => () => ({ text: save.text }),
    send: (save) =>
      Effect.map(send(save), (answer) => {
        if (!("memory" in answer)) return { refused: answer };
        const { memory } = answer;

        return {
          answer,
          txid: undefined,
          taken: () => ({
            text: memory.text,
            keeperId: memory.keptBy?.userId ?? null,
            keeperName: memory.keptBy?.name ?? null,
            forgettable: memory.forgettable,
            updatedAt: memory.updatedAt,
          }),
        };
      }),
  };
}
