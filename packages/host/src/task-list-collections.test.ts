import { it } from "@effect/vitest";
import { TASK_LIST_READ } from "@repo/features/task-list-live";
import { type EntityPool, entityPool } from "@repo/sync";
import { Effect, Exit, Fiber, Schema } from "effect";
import { expect } from "vitest";
import { AGENT, taskListCollections } from "./task-list-collections.js";

const AGENT_KINDS: ReadonlySet<unknown> = new Set([AGENT]);

const redrawnAsStood = (pool: EntityPool): EntityPool => ({
  ...pool,
  stand: (kind, read) =>
    Effect.andThen(
      read.redraw(AGENT_KINDS.has(kind) ? ["agent-1"] : ["task-1"]),
      pool.stand(kind, read),
    ),
});

it.effect("a redraw that lands while the task list's reads stand draws without failing", () =>
  Effect.gen(function* () {
    const pool = yield* entityPool({
      mintKey: () => "key",
      replayRefused: Effect.void,
    });

    const stood = yield* Effect.exit(
      taskListCollections({
        pool: redrawnAsStood(pool),
        draw: () => undefined,
        txWait: () => undefined,
        readAgain: () => Effect.succeed(undefined),
      }),
    );

    expect(Exit.isSuccess(stood)).toBe(true);
  }).pipe(Effect.scoped),
);

const TASK_ID = "00000000-0000-4000-8000-000000000001";

const rows = Schema.decodeUnknownSync(TASK_LIST_READ.rows)({
  tasks: [
    {
      id: TASK_ID,
      workspaceId: "workspace-1",
      name: "Task",
      repository: null,
      ownerId: "user-1",
      ownerName: "Dana",
      pinnedAt: null,
      pinPosition: null,
      archivedAt: null,
      createdAt: 1,
      updatedAt: 1,
      assigneeId: null,
      assigneeName: null,
      status: "todo",
      priority: "none",
      number: 1,
    },
  ],
  agents: [
    {
      id: "agent-1",
      taskId: TASK_ID,
      workspaceId: "workspace-1",
      model: "model",
      effort: "high",
      contextWindow: null,
      title: "Agent",
      brief: "prompt",
      repository: null,
      starterId: "user-1",
      starterName: "Dana",
      automationId: null,
      automationName: null,
      archivedAt: null,
      archivedBy: null,
      archiverName: null,
      disabledServers: null,
      published: null,
      startedFrom: null,
      pinnedAt: null,
      pinPosition: null,
      createdAt: 1,
      turnId: "turn-1",
      turnStatus: "completed",
      cancelRequested: false,
      queuedAt: 1,
      startedAt: 1,
      settledAt: 2,
      turnSessionEnded: null,
      awaitingLineAt: null,
    },
  ],
});

it.effect(
  "an answer interrupted at its yield between tasks and agents still takes the agents",
  () =>
    Effect.gen(function* () {
      const pool = yield* entityPool({
        mintKey: () => "key",
        replayRefused: Effect.void,
      });

      const list = yield* taskListCollections({
        pool,
        draw: () => undefined,
        txWait: () => undefined,
        readAgain: () => Effect.succeed(undefined),
      });

      yield* list.keptRestored;

      const answering = yield* Effect.forkChild(
        list.answer(rows, undefined, undefined, undefined),
        {
          startImmediately: true,
        },
      );

      expect(answering.pollUnsafe()).toBeUndefined();
      expect([list.holds(TASK_ID), list.holds("agent-1")]).toEqual([true, false]);

      yield* Fiber.interrupt(answering);
      yield* Effect.yieldNow;

      expect(list.holds("agent-1")).toBe(true);
    }).pipe(Effect.scoped),
);
