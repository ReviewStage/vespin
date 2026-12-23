import { expect, it } from "@effect/vitest";
import { MEMORY_BOUNDS } from "@repo/features/memory-wire";
import { and, eq, sql } from "drizzle-orm";
import { DateTime, Effect, Exit } from "effect";
import { Database } from "../../core/query.js";
import { memory } from "../../schemas/memory.js";
import { getTestDB, openAccount, openManagerAgent, openWorkspace } from "../../testing/index.js";
import {
  listPinnedMemories,
  MEMORY_OUTCOME,
  MEMORY_SCOPE,
  MEMORY_UNSEARCHABLE,
  type MemoryScope,
  type MemorySource,
  matchMemories,
  rememberMemory,
  WORKSPACE_MEMORIES,
} from "../memory-store.js";

const DEPLOYS = "The web server deploys on every merge to main.";
const MERGING = "Merging waits on the queue's green run.";
const PROMPTS = "System prompts are cached by their exact bytes.";
const PULL_REQUESTS = "A PR opens ready for review.";

it.layer(getTestDB())("a memory's search column", (it) => {
  it.effect("the same words are kept once in the workspace and once in each Manager's own", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const manager = yield* openManagerAgent(owner, workspaceId);
      const now = yield* DateTime.nowAsDate;

      const insert = (managerId: string | null) =>
        Effect.exit(
          db.insert(memory).values({
            organizationId: workspaceId,
            managerId,
            text: DEPLOYS,
            createdAt: now,
            updatedAt: now,
          }),
        );

      const kept = [];

      for (const managerId of [null, null, manager.id, manager.id]) {
        kept.push(Exit.isSuccess(yield* insert(managerId)));
      }

      expect(kept).toEqual([true, false, true, false]);
    }),
  );

  it.effect(
    "a pinned memory corrected into another memory's words keeps its pin, at the cap an agent's correction into a pinned memory's words still pins, and a member's pin with replaces only pins",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);

        const agent = yield* openManagerAgent(owner, workspaceId);

        const keep = (text: string, pinned?: boolean, replaces?: string, source?: MemorySource) =>
          Effect.map(
            rememberMemory(
              workspaceId,
              owner,
              text,
              replaces,
              source,
              WORKSPACE_MEMORIES,
              undefined,
              pinned,
            ),
            (kept) => ("memory" in kept ? kept.memory : { id: "", text: kept.kind }),
          );

        const pinnedWords = Effect.map(listPinnedMemories(workspaceId), (kept) =>
          kept.map((memory) => memory.text),
        );

        const deploys = yield* keep(DEPLOYS, true);
        yield* keep(MERGING);
        yield* keep(MERGING, undefined, deploys.id);

        expect(yield* pinnedWords).toEqual([MERGING]);

        for (let at = 1; at < MEMORY_BOUNDS.MAX_PINNED; at += 1) {
          yield* keep(`Pinned memory number ${at}.`, true);
        }

        const prompts = yield* keep(PROMPTS);

        expect((yield* keep(PULL_REQUESTS, true)).text).toBe(MEMORY_OUTCOME.PINS_FULL);
        expect((yield* keep(MERGING, true, prompts.id)).text).toBe(MEMORY_OUTCOME.PINS_FULL);

        const fromAgent = { agentId: agent.id, messageId: null };

        expect(yield* keep(MERGING, true, prompts.id, fromAgent)).toMatchObject({ text: MERGING });
        expect(yield* pinnedWords).toHaveLength(MEMORY_BOUNDS.MAX_PINNED);
      }),
  );

  it.effect("matches a query by its words' stems, and no word the memory lacks", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      yield* rememberMemory(workspaceId, owner, DEPLOYS, undefined);

      const found = (query: string) =>
        Effect.map(
          db
            .select({ text: memory.text })
            .from(memory)
            .where(
              and(
                eq(memory.organizationId, workspaceId),
                sql`${memory.search} @@ websearch_to_tsquery('english', ${query})`,
              ),
            ),
          (rows) => rows.map((row) => row.text),
        );

      expect(yield* found("deploying merged")).toEqual([DEPLOYS]);
      expect(yield* found("deploy rollback")).toEqual([]);
    }),
  );

  it.effect(
    "a recall finds a word's other forms and longer words it begins, never a longer word a short word begins, ranked by how much it matches",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);

        for (const text of [DEPLOYS, MERGING, PROMPTS, PULL_REQUESTS]) {
          yield* rememberMemory(workspaceId, owner, text, undefined);
        }

        const found = (words: readonly string[], most = 5) =>
          Effect.map(matchMemories(workspaceId, words, most), (kept) =>
            kept.map((memory) => memory.text),
          );

        expect([...(yield* found(["merged"]))].sort()).toEqual([MERGING, DEPLOYS].sort());
        expect(yield* found(["pr"])).toEqual([PULL_REQUESTS]);
        expect(yield* found(["prom"])).toEqual([PROMPTS]);
        expect(yield* found(["deploys", "merged", "server"])).toEqual([DEPLOYS, MERGING]);
        expect(yield* found(["deploys", "merged", "server"], 1)).toEqual([DEPLOYS]);
        expect(yield* found(["rollback", "it's", "a&b", "!:*"])).toEqual([]);
        expect(yield* found([])).toEqual([]);
        expect(yield* found(["no", "own"])).toEqual([]);

        expect(
          yield* Effect.map(
            matchMemories(workspaceId, ["no", "own"], 2, undefined, MEMORY_UNSEARCHABLE.RECENT),
            (kept) => kept.length,
          ),
        ).toBe(2);

        expect(
          yield* Effect.map(
            matchMemories(workspaceId, ["merged", "no"], 5, undefined, MEMORY_UNSEARCHABLE.RECENT),
            (kept) => kept.map((memory) => memory.text).sort(),
          ),
        ).toEqual([DEPLOYS, MERGING].sort());
      }),
  );

  it.effect(
    "a recall finds only its own workspace's memories, and a Manager's only beside its workspace's",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const elsewhere = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const otherManager = yield* openManagerAgent(owner, workspaceId);
        const managerScope = { kind: MEMORY_SCOPE.MANAGER, managerId: manager.id } as const;

        yield* rememberMemory(workspaceId, owner, DEPLOYS, undefined);
        yield* rememberMemory(elsewhere, owner, MERGING, undefined);
        yield* rememberMemory(workspaceId, owner, MERGING, undefined, undefined, managerScope);

        yield* rememberMemory(workspaceId, owner, "Merges batch nightly.", undefined, undefined, {
          kind: MEMORY_SCOPE.MANAGER,
          managerId: otherManager.id,
        });

        const found = (inWorkspace: string, scope?: MemoryScope) =>
          Effect.map(matchMemories(inWorkspace, ["merged"], 5, scope), (kept) =>
            kept.map((memory) => memory.text).sort(),
          );

        expect(yield* found(workspaceId)).toEqual([DEPLOYS]);
        expect(yield* found(elsewhere)).toEqual([MERGING]);

        expect(
          yield* found(workspaceId, {
            kind: MEMORY_SCOPE.WORKSPACE_AND_MANAGER,
            managerId: manager.id,
          }),
        ).toEqual([DEPLOYS, MERGING].sort());
      }),
  );
});
