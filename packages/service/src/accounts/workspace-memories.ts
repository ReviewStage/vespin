import { readVisibleAgent } from "@repo/database/models/agent-store";
import {
  type MemoryRecallTally,
  tallyMemoryRecalls,
} from "@repo/database/models/memory-recall-store";
import {
  forgetMemory,
  listMemories,
  MEMORY_FORGET,
  MEMORY_OUTCOME,
  MEMORY_SCOPE,
  type MemoryKeepScope,
  type MemoryScope,
  type MemorySource,
  type MemorySourceRead,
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
import type { MemorySaveAnswer, MemorySummary } from "@repo/features/memory-wire";
import { WORKSPACE_ROLE, type WorkspaceRole } from "@repo/features/workspace-wire";
import { Effect, Option } from "effect";
import { recordServerEvent, SERVER_EVENT, SERVER_MEMORY_KEEPER } from "../events/server-events.js";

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

const MANAGING_ROLES: ReadonlySet<WorkspaceRole> = new Set([
  WORKSPACE_ROLE.OWNER,
  WORKSPACE_ROLE.ADMIN,
]);

const MEMORY_SEARCH_BOUNDS = {
  RECALL_RESULTS: 8,
  QUERY_WORDS: 16,
  TURN_RESULTS: 5,
  TURN_QUERY_WORDS: 64,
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

const CREDENTIAL_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/u,
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/u,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/u,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/u,
  /\bglpat-[A-Za-z0-9_-]{20,}/u,
  /\bxox[abposr]-[A-Za-z0-9-]{10,}/u,
  /\bAKIA[0-9A-Z]{16}\b/u,
  /\bAIza[A-Za-z0-9_-]{30,}/u,
  /\bnpm_[A-Za-z0-9]{30,}/u,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/u,
  /[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/iu,
  /\b(?:password|passwd|passphrase|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret)\b\s*[:=]\s*\S{6,}/iu,
];

const OPAQUE_RUN = /[A-Za-z0-9+/=_-]{32,}/gu;

function roleIn(
  userId: string,
  workspaceId: string,
  scope: MemoryScope,
): WorkspaceStoreEffect<Option.Option<WorkspaceRole>> {
  return Effect.gen(function* () {
    const role = Option.map(yield* workspaceOf(userId, workspaceId), (workspace) => workspace.role);

    if (Option.isNone(role) || scope.kind === MEMORY_SCOPE.WORKSPACE) return role;

    const manager = yield* readVisibleAgent(userId, scope.managerId);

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

function looksLikeCredential(text: string): boolean {
  if (CREDENTIAL_PATTERNS.some((pattern) => pattern.test(text))) return true;

  return (text.match(OPAQUE_RUN) ?? []).some(
    (run) => /[a-z]/u.test(run) && /[A-Z]/u.test(run) && /[0-9]/u.test(run),
  );
}

function wordsOf(text: string): readonly string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function askedWords(query: string, most: number, shortest = 1): readonly string[] {
  return [...new Set(wordsOf(query))]
    .filter((word) => word.length >= shortest && !COMMON_WORDS.has(word))
    .slice(0, most);
}

function matchingMemories(
  memories: readonly StoredMemory[],
  asked: readonly string[],
  most: number,
): readonly StoredMemory[] {
  return memories
    .flatMap((memory, recency) => {
      const own = wordsOf(memory.text);
      const score = asked.filter((word) => own.some((held) => held.startsWith(word))).length;

      return score > 0 ? [{ memory, score, recency }] : [];
    })
    .sort((a, b) => b.score - a.score || a.recency - b.recency)
    .slice(0, most)
    .map((scored) => scored.memory);
}

function rankMemories(
  memories: readonly StoredMemory[],
  query: string | undefined,
): readonly StoredMemory[] {
  const asked = askedWords(query ?? "", MEMORY_SEARCH_BOUNDS.QUERY_WORDS);

  if (asked.length === 0) return memories.slice(0, MEMORY_SEARCH_BOUNDS.RECALL_RESULTS);

  return matchingMemories(memories, asked, MEMORY_SEARCH_BOUNDS.RECALL_RESULTS);
}

interface MemoryReadings {
  readonly names: ReadonlyMap<string, string>;
  readonly sources: ReadonlyMap<string, MemorySourceRead>;
  readonly tallies: ReadonlyMap<string, MemoryRecallTally>;
}

function readingsOf(
  userId: string,
  workspaceId: string,
  stored: readonly StoredMemory[],
): WorkspaceStoreEffect<MemoryReadings> {
  const members = stored.flatMap((kept) => (kept.userId === null ? [] : [kept.userId]));
  const ids = stored.map((kept) => kept.id);

  return Effect.all(
    {
      names: readAccountNames(members),
      sources: readMemorySources(userId, workspaceId, ids),
      tallies: tallyMemoryRecalls(workspaceId, ids),
    },
    { concurrency: "unbounded" },
  );
}

function summariesFor(
  userId: string,
  workspaceId: string,
  manages: boolean,
  stored: readonly StoredMemory[],
): WorkspaceStoreEffect<readonly MemorySummary[]> {
  return Effect.map(readingsOf(userId, workspaceId, stored), (readings) =>
    stored.map((kept) => summaryOf(userId, manages, readings, kept)),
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
  };
}

export function readWorkspaceMemories(
  userId: string,
  workspaceId: string,
  scope: MemoryScope = WORKSPACE_MEMORIES,
): WorkspaceStoreEffect<WorkspaceMemoryAnswer> {
  return Effect.gen(function* () {
    const role = yield* roleIn(userId, workspaceId, scope);

    if (Option.isNone(role)) return { kind: WORKSPACE_MEMORY.NOT_MEMBER } as const;
    const stored = yield* listMemories(workspaceId, scope);

    const memories = yield* summariesFor(
      userId,
      workspaceId,
      MANAGING_ROLES.has(role.value),
      stored,
    );

    return { kind: WORKSPACE_MEMORY.READ, memories } as const;
  });
}

export function forgetWorkspaceMemory(
  userId: string,
  workspaceId: string,
  id: string,
  scope: MemoryScope = WORKSPACE_MEMORIES,
): WorkspaceStoreEffect<WorkspaceMemoryAnswer> {
  return Effect.gen(function* () {
    const role = yield* roleIn(userId, workspaceId, scope);

    if (Option.isNone(role)) return { kind: WORKSPACE_MEMORY.NOT_MEMBER } as const;
    const manages = MANAGING_ROLES.has(role.value);
    const forgot = yield* forgetMemory(workspaceId, id, { userId, manages }, scope);

    if (forgot.outcome === MEMORY_FORGET.NOT_PERMITTED)
      return { kind: WORKSPACE_MEMORY.NOT_PERMITTED } as const;

    const memories = yield* summariesFor(
      userId,
      workspaceId,
      manages,
      yield* listMemories(workspaceId, scope),
    );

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
  userId: string,
  workspaceId: string,
  text: string,
  replaces: string | undefined,
  source?: MemorySource,
  scope: MemoryKeepScope = WORKSPACE_MEMORIES,
): WorkspaceStoreEffect<WorkspaceMemorySaveAnswer> {
  return Effect.gen(function* () {
    const role = yield* roleIn(userId, workspaceId, scope);

    if (Option.isNone(role)) return { kind: WORKSPACE_MEMORY_SAVE.NOT_MEMBER } as const;

    if (looksLikeCredential(text)) return { kind: WORKSPACE_MEMORY_SAVE.CREDENTIAL } as const;
    const outcome = yield* rememberMemory(workspaceId, userId, text, replaces, source, scope);

    switch (outcome.kind) {
      case MEMORY_OUTCOME.NOT_FOUND:
        return { kind: WORKSPACE_MEMORY_SAVE.NOT_FOUND } as const;
      default: {
        const kept = outcome.memory;
        const readings = yield* readingsOf(userId, workspaceId, [kept]);
        const memory = summaryOf(userId, MANAGING_ROLES.has(role.value), readings, kept);
        yield* recordServerEvent(
          SERVER_EVENT.MEMORY_SAVE,
          { userId, workspaceId },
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
  userId: string,
  workspaceId: string,
  query: string | undefined,
  scope: MemoryScope = WORKSPACE_MEMORIES,
): WorkspaceStoreEffect<WorkspaceMemorySearchAnswer> {
  return Effect.gen(function* () {
    const role = yield* roleIn(userId, workspaceId, scope);

    if (Option.isNone(role)) return { kind: WORKSPACE_MEMORY.NOT_MEMBER } as const;
    const stored = yield* listMemories(workspaceId, scope);
    const found = rankMemories(stored, query);

    const memories = yield* summariesFor(
      userId,
      workspaceId,
      MANAGING_ROLES.has(role.value),
      found,
    );

    return { kind: WORKSPACE_MEMORY.READ, memories, total: stored.length } as const;
  });
}

export function matchWorkspaceMemories(
  userId: string,
  workspaceId: string,
  text: string,
  scope: MemoryScope = WORKSPACE_MEMORIES,
): WorkspaceStoreEffect<readonly StoredMemory[]> {
  return Effect.gen(function* () {
    const asked = askedWords(
      text,
      MEMORY_SEARCH_BOUNDS.TURN_QUERY_WORDS,
      MEMORY_SEARCH_BOUNDS.TURN_SHORTEST_WORD,
    );

    if (asked.length === 0) return [];

    if (Option.isNone(yield* roleIn(userId, workspaceId, scope))) return [];

    return matchingMemories(
      yield* listMemories(workspaceId, scope),
      asked,
      MEMORY_SEARCH_BOUNDS.TURN_RESULTS,
    );
  });
}

export function listWorkspaceMemoriesSince(
  userId: string,
  workspaceId: string,
  since: number,
  page: { readonly offset: number; readonly limit: number },
  scope: MemoryScope = WORKSPACE_MEMORIES,
): WorkspaceStoreEffect<WorkspaceMemoryPageAnswer> {
  return Effect.gen(function* () {
    const role = yield* roleIn(userId, workspaceId, scope);

    if (Option.isNone(role)) return { kind: WORKSPACE_MEMORY.NOT_MEMBER } as const;

    const recent = (yield* listMemories(workspaceId, scope)).filter(
      (kept) => kept.updatedAt >= since,
    );

    const memories = yield* summariesFor(
      userId,
      workspaceId,
      MANAGING_ROLES.has(role.value),
      recent.slice(page.offset, page.offset + page.limit),
    );

    return { kind: WORKSPACE_MEMORY.READ, memories, total: recent.length } as const;
  });
}

export function managerMemories(managerId: string): MemoryScope {
  return { kind: MEMORY_SCOPE.WORKSPACE_AND_MANAGER, managerId };
}

export function correctionScope(
  workspaceId: string,
  managerId: string,
  replaces: string | undefined,
  chosen: MemoryKeepScope,
): WorkspaceStoreEffect<MemoryKeepScope> {
  if (replaces === undefined) return Effect.succeed(chosen);

  return Effect.map(listMemories(workspaceId, managerMemories(managerId)), (recalled) => {
    const target = recalled.find((kept) => kept.id === replaces.toLowerCase());

    if (target === undefined) return chosen;

    return target.managerId === null
      ? WORKSPACE_MEMORIES
      : { kind: MEMORY_SCOPE.MANAGER, managerId: target.managerId };
  });
}
