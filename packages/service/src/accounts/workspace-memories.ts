import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { type Agent, readReachedAgent } from "@repo/database/models/agent-store";
import {
  type MemoryRecallTally,
  tallyMemoryRecalls,
} from "@repo/database/models/memory-recall-store";
import {
  countMemoriesIn,
  forgetMemory,
  listMemories,
  MEMORY_FORGET,
  MEMORY_OUTCOME,
  MEMORY_SCOPE,
  MEMORY_UNSEARCHABLE,
  type MemoryKeepScope,
  type MemoryScope,
  type MemorySource,
  type MemorySourceRead,
  matchMemories,
  readMemorySources,
  rememberMemory,
  type StoredMemory,
  WORKSPACE_MEMORIES,
} from "@repo/database/models/memory-store";
import {
  readAccountNames,
  type WorkspaceStoreEffect,
  workspaceOf,
} from "@repo/database/models/workspace-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { looksLikeCredential } from "@repo/features/credential-shape";
import type { MemorySaveAnswer, MemorySummary } from "@repo/features/memory-wire";
import { managesAs } from "@repo/features/workspace-role";
import type { WorkspaceRole } from "@repo/features/workspace-wire";
import { Effect, Option } from "effect";
import { recordServerEvent, SERVER_EVENT, SERVER_MEMORY_KEEPER } from "../events/server-events.js";
import { workspaceMemoriesServed } from "../live/reads/workspace-memories.js";

export const WORKSPACE_MEMORY = {
  READ: "read",
  NOT_MEMBER: "not_member",
  NOT_PERMITTED: "not_permitted",
} as const;

export type WorkspaceMemoryAnswer =
  | {
      readonly kind: typeof WORKSPACE_MEMORY.READ;
      readonly memories: readonly MemorySummary[];
      readonly txid?: string;
    }
  | {
      readonly kind: typeof WORKSPACE_MEMORY.NOT_MEMBER | typeof WORKSPACE_MEMORY.NOT_PERMITTED;
    };

const MEMORY_SEARCH_BOUNDS = {
  RECALL_RESULTS: 8,
  TURN_RESULTS: 5,
  QUERY_WORDS: 64,
  TURN_SHORTEST_WORD: 2,
} as const;

const COMMON_WORDS: ReadonlySet<string> = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "do",
  "for",
  "from",
  "how",
  "in",
  "is",
  "it",
  "of",
  "on",
  "or",
  "our",
  "the",
  "to",
  "use",
  "we",
  "what",
  "with",
]);

function roleIn(
  db: MemberDatabase,
  workspaceId: string,
  scope: MemoryScope,
): WorkspaceStoreEffect<Option.Option<WorkspaceRole>> {
  return Effect.gen(function* () {
    const role = Option.map(
      yield* workspaceOf(db.userId, workspaceId),
      (workspace) => workspace.role,
    );

    if (Option.isNone(role) || scope.kind === MEMORY_SCOPE.WORKSPACE) return role;

    const manager = yield* readReachedAgent(db, scope.managerId);

    return Option.isSome(manager) && manager.value.organizationId === workspaceId
      ? role
      : Option.none();
  });
}

function keeperOf(
  userId: string | null,
  names: ReadonlyMap<string, string>,
): MemorySummary["keptBy"] {
  if (userId === null) return null;
  const name = names.get(userId);

  return name === undefined ? null : { userId, name };
}

function askedWords(query: string, shortest = 1): readonly string[] {
  const words = new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

  return [...words]
    .filter((word) => word.length >= shortest && !COMMON_WORDS.has(word))
    .sort((a, b) => b.length - a.length)
    .slice(0, MEMORY_SEARCH_BOUNDS.QUERY_WORDS);
}

interface MemoryReadings {
  readonly names: ReadonlyMap<string, string>;
  readonly sources: ReadonlyMap<string, MemorySourceRead>;
  readonly tallies: ReadonlyMap<string, MemoryRecallTally>;
}

function readingsOf(
  db: MemberDatabase,
  workspaceId: string,
  stored: readonly StoredMemory[],
): WorkspaceStoreEffect<MemoryReadings> {
  const members = stored.flatMap((kept) => (kept.userId === null ? [] : [kept.userId]));
  const ids = stored.map((kept) => kept.id);

  return Effect.all(
    {
      names: readAccountNames(members),
      sources: readMemorySources(db, workspaceId, ids),
      tallies: tallyMemoryRecalls(workspaceId, ids),
    },
    { concurrency: "unbounded" },
  );
}

function summariesFor(
  db: MemberDatabase,
  workspaceId: string,
  manages: boolean,
  stored: readonly StoredMemory[],
): WorkspaceStoreEffect<readonly MemorySummary[]> {
  return Effect.map(readingsOf(db, workspaceId, stored), (readings) =>
    stored.map((kept) => summaryOf(db.userId, manages, readings, kept)),
  );
}

function sourcesOf(
  read: MemorySourceRead | undefined,
): Pick<MemorySummary, "source" | "managerSource"> {
  if (read === undefined) return { source: null };
  const { agentId, messageId } = read;

  return read.taskId === null
    ? { source: null, managerSource: { agentId, messageId, name: read.managerName } }
    : { source: { agentId, messageId, taskId: read.taskId, taskName: read.taskName } };
}

function summaryOf(
  userId: string,
  manages: boolean,
  readings: MemoryReadings,
  kept: StoredMemory,
): MemorySummary {
  const tally = readings.tallies.get(kept.id);

  return {
    id: kept.id,
    text: kept.text,
    keptBy: keeperOf(kept.userId, readings.names),
    forgettable: manages || kept.userId === userId,
    createdAt: kept.createdAt,
    updatedAt: kept.updatedAt,
    ...sourcesOf(readings.sources.get(kept.id)),
    recalls30d: tally?.recalls30d ?? 0,
    lastRecalledAt: tally?.lastRecalledAt ?? null,
    pinned: kept.pinnedAt !== null,
  };
}

export function readWorkspaceMemories(
  db: MemberDatabase,
  workspaceId: string,
  scope: MemoryScope = WORKSPACE_MEMORIES,
): WorkspaceStoreEffect<WorkspaceMemoryAnswer> {
  return Effect.gen(function* () {
    const role = yield* roleIn(db, workspaceId, scope);

    if (Option.isNone(role)) return { kind: WORKSPACE_MEMORY.NOT_MEMBER } as const;

    const memories = yield* workspaceMemoriesServed.read({
      userId: db.userId,
      input: { workspaceId, scope },
    });

    return { kind: WORKSPACE_MEMORY.READ, memories } as const;
  });
}

export function forgetWorkspaceMemory(
  db: MemberDatabase,
  workspaceId: string,
  id: string,
  scope: MemoryScope = WORKSPACE_MEMORIES,
): WorkspaceStoreEffect<WorkspaceMemoryAnswer> {
  return Effect.gen(function* () {
    const role = yield* roleIn(db, workspaceId, scope);

    if (Option.isNone(role)) return { kind: WORKSPACE_MEMORY.NOT_MEMBER } as const;
    const manages = managesAs(role.value);
    const forgot = yield* forgetMemory(db, workspaceId, id, manages, scope);

    if (forgot.outcome === MEMORY_FORGET.NOT_PERMITTED)
      return { kind: WORKSPACE_MEMORY.NOT_PERMITTED } as const;

    const memories = yield* workspaceMemoriesServed.read({
      userId: db.userId,
      input: { workspaceId, scope },
    });

    return {
      kind: WORKSPACE_MEMORY.READ,
      memories,
      ...(forgot.txid === undefined ? undefined : { txid: forgot.txid }),
    } as const;
  });
}

export const WORKSPACE_MEMORY_SAVE = {
  SAVED: "saved",
  NOT_MEMBER: "not_member",
  CREDENTIAL: "credential",
  NOT_FOUND: "not_found",
  ID_TAKEN: "id_taken",
  PINS_FULL: "pins_full",
} as const;

export type WorkspaceMemorySaveAnswer =
  | ({
      readonly kind: typeof WORKSPACE_MEMORY_SAVE.SAVED;
      readonly displaced: readonly StoredMemory[];
    } & MemorySaveAnswer)
  | {
      readonly kind: Exclude<
        (typeof WORKSPACE_MEMORY_SAVE)[keyof typeof WORKSPACE_MEMORY_SAVE],
        typeof WORKSPACE_MEMORY_SAVE.SAVED
      >;
    };

export type WorkspaceMemoryPageAnswer =
  | {
      readonly kind: typeof WORKSPACE_MEMORY.READ;
      readonly memories: readonly MemorySummary[];
      readonly total: number;
    }
  | { readonly kind: typeof WORKSPACE_MEMORY.NOT_MEMBER };

export type WorkspaceMemorySearchAnswer =
  | {
      readonly kind: typeof WORKSPACE_MEMORY.READ;
      readonly memories: readonly MemorySummary[];
      readonly total: number;
    }
  | { readonly kind: typeof WORKSPACE_MEMORY.NOT_MEMBER };

export function saveWorkspaceMemory(
  db: MemberDatabase,
  workspaceId: string,
  text: string,
  replaces: string | undefined,
  source?: MemorySource,
  scope: MemoryKeepScope = WORKSPACE_MEMORIES,
  id?: string,
  pinned?: boolean,
): WorkspaceStoreEffect<WorkspaceMemorySaveAnswer> {
  return Effect.gen(function* () {
    const role = yield* roleIn(db, workspaceId, scope);

    if (Option.isNone(role)) return { kind: WORKSPACE_MEMORY_SAVE.NOT_MEMBER } as const;

    if (looksLikeCredential(text)) return { kind: WORKSPACE_MEMORY_SAVE.CREDENTIAL } as const;

    const outcome = yield* rememberMemory(
      db,
      workspaceId,
      text,
      replaces,
      source,
      scope,
      id,
      pinned,
    );

    switch (outcome.kind) {
      case MEMORY_OUTCOME.NOT_FOUND:
        return { kind: WORKSPACE_MEMORY_SAVE.NOT_FOUND } as const;
      case MEMORY_OUTCOME.ID_TAKEN:
        return { kind: WORKSPACE_MEMORY_SAVE.ID_TAKEN } as const;
      case MEMORY_OUTCOME.PINS_FULL:
        return { kind: WORKSPACE_MEMORY_SAVE.PINS_FULL } as const;
      default: {
        const kept = outcome.memory;
        const readings = yield* readingsOf(db, workspaceId, [kept]);
        const memory = summaryOf(db.userId, managesAs(role.value), readings, kept);
        yield* recordServerEvent(
          SERVER_EVENT.MEMORY_SAVE,
          { userId: db.userId, workspaceId },
          {
            outcome: outcome.kind,
            by: source === undefined ? SERVER_MEMORY_KEEPER.MEMBER : SERVER_MEMORY_KEEPER.AGENT,
            evicted: outcome.evicted.length,
          },
        );

        const displaced = outcome.evicted.filter(
          (gone) =>
            gone.managerId === null ||
            (scope.kind === MEMORY_SCOPE.MANAGER && gone.managerId === scope.managerId),
        );

        return {
          kind: WORKSPACE_MEMORY_SAVE.SAVED,
          outcome: outcome.kind,
          memory,
          displaced,
        } as const;
      }
    }
  });
}

export function searchWorkspaceMemories(
  db: MemberDatabase,
  workspaceId: string,
  query: string | undefined,
  scope: MemoryScope = WORKSPACE_MEMORIES,
): WorkspaceStoreEffect<WorkspaceMemorySearchAnswer> {
  return Effect.gen(function* () {
    const role = yield* roleIn(db, workspaceId, scope);

    if (Option.isNone(role)) return { kind: WORKSPACE_MEMORY.NOT_MEMBER } as const;
    const asked = askedWords(query ?? "");

    const { found, total } =
      asked.length === 0
        ? yield* Effect.map(listMemories(db, workspaceId, scope), (stored) => ({
            found: stored.slice(0, MEMORY_SEARCH_BOUNDS.RECALL_RESULTS),
            total: stored.length,
          }))
        : yield* Effect.all(
            {
              found: matchMemories(
                db,
                workspaceId,
                asked,
                MEMORY_SEARCH_BOUNDS.RECALL_RESULTS,
                scope,
                MEMORY_UNSEARCHABLE.RECENT,
              ),
              total: countMemoriesIn(db, workspaceId, scope),
            },
            { concurrency: "unbounded" },
          );

    const memories = yield* summariesFor(db, workspaceId, managesAs(role.value), found);

    return { kind: WORKSPACE_MEMORY.READ, memories, total } as const;
  });
}

export function matchWorkspaceMemories(
  db: MemberDatabase,
  workspaceId: string,
  text: string,
  scope: MemoryScope = WORKSPACE_MEMORIES,
): WorkspaceStoreEffect<Option.Option<readonly StoredMemory[]>> {
  return Effect.gen(function* () {
    const asked = askedWords(text, MEMORY_SEARCH_BOUNDS.TURN_SHORTEST_WORD);

    if (asked.length === 0) return Option.none();

    if (Option.isNone(yield* roleIn(db, workspaceId, scope))) return Option.none();

    return Option.some(
      yield* matchMemories(db, workspaceId, asked, MEMORY_SEARCH_BOUNDS.TURN_RESULTS, scope),
    );
  });
}

export function listWorkspaceMemoriesSince(
  db: MemberDatabase,
  workspaceId: string,
  since: number,
  page: { readonly offset: number; readonly limit: number },
  scope: MemoryScope = WORKSPACE_MEMORIES,
): WorkspaceStoreEffect<WorkspaceMemoryPageAnswer> {
  return Effect.gen(function* () {
    const role = yield* roleIn(db, workspaceId, scope);

    if (Option.isNone(role)) return { kind: WORKSPACE_MEMORY.NOT_MEMBER } as const;

    const recent = (yield* listMemories(db, workspaceId, scope)).filter(
      (kept) => kept.updatedAt >= since,
    );

    const memories = yield* summariesFor(
      db,
      workspaceId,
      managesAs(role.value),
      recent.slice(page.offset, page.offset + page.limit),
    );

    return { kind: WORKSPACE_MEMORY.READ, memories, total: recent.length } as const;
  });
}

export function managerMemories(managerId: string): MemoryScope {
  return { kind: MEMORY_SCOPE.WORKSPACE_AND_MANAGER, managerId };
}

export function memoryManagerOf(
  agent: Pick<Agent, "id" | "kind" | "privateManagerId">,
): string | undefined {
  if (agent.privateManagerId !== null) return agent.privateManagerId;

  return agent.kind === AGENT_KIND.MANAGER ? agent.id : undefined;
}

export function memoriesRecalledBy(
  agent: Pick<Agent, "id" | "kind" | "privateManagerId">,
): MemoryScope {
  const managerId = memoryManagerOf(agent);

  return managerId === undefined ? WORKSPACE_MEMORIES : managerMemories(managerId);
}

export function correctionScope(
  db: MemberDatabase,
  workspaceId: string,
  managerId: string,
  replaces: string | undefined,
  chosen: MemoryKeepScope,
): WorkspaceStoreEffect<MemoryKeepScope> {
  if (replaces === undefined) return Effect.succeed(chosen);

  return Effect.map(listMemories(db, workspaceId, managerMemories(managerId)), (recalled) => {
    const target = recalled.find((kept) => kept.id === replaces.toLowerCase());

    if (target === undefined) return chosen;

    return target.managerId === null
      ? WORKSPACE_MEMORIES
      : { kind: MEMORY_SCOPE.MANAGER, managerId: target.managerId };
  });
}
