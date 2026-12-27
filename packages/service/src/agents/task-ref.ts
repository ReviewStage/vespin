import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { taskIdOfNumber } from "@repo/database/models/task-number-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { cliTaskRefOf, taskRefSchema } from "@repo/features/cli-task-ref";
import { taskKeyPrefix } from "@repo/features/workspace-key";
import { Effect, Match, Option, Result } from "effect";
import { workspaceNamingOf } from "./written-mentions.js";

export const TASK_REF_INPUT = taskRefSchema;

export const TASK_REF_WORDS = `the id ${AGENT_TOOL.LIST_TASKS} answered or its key, such as ACME-42`;

export const TASK_REF_MISS = {
  UNREADABLE: "unreadable",
  OTHER_PREFIX: "other-prefix",
  NO_TASK: "no-task",
} as const;

export type TaskRefMiss =
  | { readonly kind: typeof TASK_REF_MISS.UNREADABLE | typeof TASK_REF_MISS.NO_TASK }
  | {
      readonly kind: typeof TASK_REF_MISS.OTHER_PREFIX;
      readonly prefix: string;
      readonly key: string;
    };

export function taskIdOfRef(
  userId: string,
  workspaceId: string,
  written: string,
): Effect.Effect<Result.Result<string, TaskRefMiss>, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const ref = cliTaskRefOf(written);

    if (ref === undefined) return Result.fail({ kind: TASK_REF_MISS.UNREADABLE });

    if ("id" in ref) return Result.succeed(ref.id);

    const { name } = yield* workspaceNamingOf(userId, workspaceId);
    const prefix = taskKeyPrefix(name);

    if (ref.prefix !== undefined && ref.prefix.toLocaleUpperCase() !== prefix) {
      return Result.fail({
        kind: TASK_REF_MISS.OTHER_PREFIX,
        prefix,
        key: `${prefix}-${ref.number}`,
      });
    }

    const taskId = yield* taskIdOfNumber(yield* memberDb(userId), workspaceId, ref.number);

    return Option.match(taskId, {
      onNone: () => Result.fail({ kind: TASK_REF_MISS.NO_TASK }),
      onSome: (id) => Result.succeed(id),
    });
  });
}

export function taskRefRefusal(opening: string, field: string, miss: TaskRefMiss): string {
  return Match.value(miss).pipe(
    Match.discriminatorsExhaustive("kind")({
      [TASK_REF_MISS.UNREADABLE]: () =>
        `${opening}: name the task in ${field} by ${TASK_REF_WORDS}.`,
      [TASK_REF_MISS.NO_TASK]: () =>
        `${opening}: no task of your workspace has the id or key ${field} names; ` +
        `${AGENT_TOOL.LIST_TASKS} names them.`,
      [TASK_REF_MISS.OTHER_PREFIX]: ({ prefix, key }) =>
        `${opening}: the key in ${field} names no task of your workspace, whose keys open with ` +
        `${prefix}-; name it by a key such as ${key}, or by the id ${AGENT_TOOL.LIST_TASKS} answered.`,
    }),
  );
}

export function taskIdOfInput(
  userId: string,
  workspaceId: string,
  named: { readonly opening: string; readonly field: string },
  written: string,
): Effect.Effect<Result.Result<string, string>, StoreFailure, DatabaseServices> {
  return Effect.map(
    taskIdOfRef(userId, workspaceId, written),
    Result.mapError((miss) => taskRefRefusal(named.opening, named.field, miss)),
  );
}

export function taskIdsOfInput(
  userId: string,
  workspaceId: string,
  named: { readonly opening: string; readonly field: string },
  written: readonly string[],
): Effect.Effect<Result.Result<string[], string>, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const ids: string[] = [];

    for (const one of written) {
      const id = yield* taskIdOfInput(userId, workspaceId, named, one);

      if (Result.isFailure(id)) return Result.fail(id.failure);
      ids.push(id.success);
    }

    return Result.succeed(ids);
  });
}
