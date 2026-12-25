import {
  MEMORY_SCOPE,
  type MemoryKeepScope,
  WORKSPACE_MEMORIES,
} from "@repo/database/models/memory-store";
import { hostedOperations } from "@repo/features/contract";
import { Effect } from "effect";
import { recordServerEvent, SERVER_EVENT } from "../events/server-events.js";
import {
  HOSTED_REFUSAL,
  hostedStoreOrUnavailable,
  type UserIdResolver,
} from "../http/http-effect.js";
import { accountMiddleware, hostedPart } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import {
  forgetWorkspaceMemory,
  readWorkspaceMemories,
  saveWorkspaceMemory,
  searchWorkspaceMemories,
  WORKSPACE_MEMORY,
  WORKSPACE_MEMORY_SAVE,
  type WorkspaceMemoryAnswer,
  type WorkspaceMemorySaveAnswer,
} from "./workspace-memories.js";

export interface MemoriesProcedureSeams {
  resolveUserId: UserIdResolver;
}

function memoriesAnswer(answer: WorkspaceMemoryAnswer) {
  switch (answer.kind) {
    case WORKSPACE_MEMORY.NOT_MEMBER:
      return Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    case WORKSPACE_MEMORY.NOT_PERMITTED:
      return Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
    case WORKSPACE_MEMORY.READ:
      return Effect.succeed({
        memories: answer.memories,
        ...(answer.txid === undefined ? undefined : { txid: answer.txid }),
      });
  }
}

function saveAnswer(answer: WorkspaceMemorySaveAnswer) {
  switch (answer.kind) {
    case WORKSPACE_MEMORY_SAVE.NOT_MEMBER:
    case WORKSPACE_MEMORY_SAVE.NOT_FOUND:
      return Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    case WORKSPACE_MEMORY_SAVE.CREDENTIAL:
      return Effect.fail(HOSTED_REFUSAL.MEMORY_CREDENTIAL);
    case WORKSPACE_MEMORY_SAVE.ID_TAKEN:
      return Effect.fail(HOSTED_REFUSAL.ID_TAKEN);
    case WORKSPACE_MEMORY_SAVE.PINS_FULL:
      return Effect.fail(HOSTED_REFUSAL.MEMORY_FULL);
    case WORKSPACE_MEMORY_SAVE.SAVED:
      return Effect.succeed({ outcome: answer.outcome, memory: answer.memory });
  }
}

function scopeOf(managerId: string | undefined): MemoryKeepScope {
  return managerId === undefined ? WORKSPACE_MEMORIES : { kind: MEMORY_SCOPE.MANAGER, managerId };
}

export function memoriesProcedures(seams: MemoriesProcedureSeams) {
  const signedIn = hostedPart.use(accountMiddleware(seams.resolveUserId));

  return signedIn.router({
    memories: handle(hostedOperations["account.memories"], function* ({ input, userId }) {
      return yield* memoriesAnswer(
        yield* hostedStoreOrUnavailable(
          readWorkspaceMemories(userId, input.workspaceId, scopeOf(input.managerId)),
        ),
      );
    }),

    forgetMemory: handle(hostedOperations["account.forgetMemory"], function* ({ input, userId }) {
      const { workspaceId, id, managerId } = input.query;

      const answer = yield* hostedStoreOrUnavailable(
        forgetWorkspaceMemory(userId, workspaceId, id, scopeOf(managerId)),
      );

      const answered = yield* memoriesAnswer(answer);
      yield* recordServerEvent(SERVER_EVENT.MEMORY_FORGET, { userId, workspaceId }, {});

      return answered;
    }),

    saveMemory: handle(hostedOperations["account.saveMemory"], function* ({ input, userId }) {
      const { id, workspaceId, text, replaces, managerId, pinned } = input;

      return yield* saveAnswer(
        yield* hostedStoreOrUnavailable(
          saveWorkspaceMemory(
            userId,
            workspaceId,
            text,
            replaces,
            undefined,
            scopeOf(managerId),
            id,
            pinned,
          ),
        ),
      );
    }),

    searchMemories: handle(
      hostedOperations["account.searchMemories"],
      function* ({ input, userId }) {
        const answer = yield* hostedStoreOrUnavailable(
          searchWorkspaceMemories(userId, input.workspaceId, input.query),
        );

        if (answer.kind === WORKSPACE_MEMORY.NOT_MEMBER) {
          return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
        }

        return { memories: answer.memories, total: answer.total };
      },
    ),
  });
}
