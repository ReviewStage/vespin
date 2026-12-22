import { providerKeysAnswerSchema } from "@repo/features/provider-key-wire";
import { Deferred, Effect, Schema } from "effect";
import type { AppProviderKeyList } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptNested } from "./held-kept.js";

const KEPT_WORKSPACES_EACH = 8;

const keptKeysSchema = Schema.Struct({
  keys: providerKeysAnswerSchema.fields.keys,
  subscriptions: providerKeysAnswerSchema.fields.subscriptions,
});

interface WorkspaceKeysKey {
  readonly userId: string;
  readonly workspaceId: string;
}

export interface WorkspaceKeysRead {
  readonly rows: AppProviderKeyList;
  readonly kept: boolean;
}

export interface WorkspaceKeys {
  readonly told: Effect.Effect<string | undefined>;
  readonly heard: () => void;
  readonly listed: (
    userId: string,
    workspaceId: string | undefined,
  ) => Effect.Effect<WorkspaceKeysRead | undefined>;
  readonly keep: (
    userId: string,
    workspaceId: string | undefined,
    rows: AppProviderKeyList,
  ) => Effect.Effect<void>;
}

export function workspaceKeys(options: {
  readonly shown: () => Effect.Effect<string | undefined>;
  readonly waits: boolean;
  readonly held: HeldKeptStore | undefined;
}): WorkspaceKeys {
  const answered = new Map<string, Map<string, AppProviderKeyList>>();
  let latch = Deferred.makeUnsafe<void>();

  const disk: HeldKept<WorkspaceKeysKey, AppProviderKeyList> | undefined =
    options.held === undefined
      ? undefined
      : keptNested(options.held, {
          read: "providerKeysByWorkspace",
          version: 1,
          entries: 1,
          each: KEPT_WORKSPACES_EACH,
          outerOf: ({ userId }) => userId,
          innerOf: ({ workspaceId }) => workspaceId,
          schema: keptKeysSchema,
        });

  const told: Effect.Effect<string | undefined> = Effect.gen(function* () {
    let workspaceId = yield* options.shown();

    while (options.waits && workspaceId === undefined) {
      if (Deferred.isDoneUnsafe(latch)) latch = Deferred.makeUnsafe<void>();
      yield* Deferred.await(latch);
      workspaceId = yield* options.shown();
    }

    return workspaceId;
  });

  return {
    told,
    heard: () => void Deferred.doneUnsafe(latch, Effect.void),
    listed: (userId, workspaceId) =>
      Effect.suspend((): Effect.Effect<WorkspaceKeysRead | undefined> => {
        if (workspaceId === undefined) return Effect.succeed(undefined);
        const inMemory = answered.get(userId)?.get(workspaceId);

        if (inMemory !== undefined) return Effect.succeed({ rows: inMemory, kept: false });

        if (disk === undefined) return Effect.succeed(undefined);

        return Effect.map(disk.loaded({ userId, workspaceId }), (rows) =>
          rows === undefined ? undefined : { rows, kept: true },
        );
      }),
    keep: (userId, workspaceId, rows) =>
      Effect.suspend(() => {
        if (workspaceId === undefined) return Effect.void;
        const byWorkspace = answered.get(userId) ?? new Map<string, AppProviderKeyList>();
        byWorkspace.set(workspaceId, rows);
        answered.set(userId, byWorkspace);

        return disk === undefined ? Effect.void : disk.keep({ userId, workspaceId }, rows);
      }),
  };
}
