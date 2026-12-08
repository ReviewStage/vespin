import type { DatabaseServices } from "@repo/database/core/query";
import type { DueCheckKind } from "@repo/database/models/due-checks";
import type { Sandbox, SandboxRegistry } from "@repo/sandbox";
import type { Effect } from "effect";
import type { HttpClient } from "effect/http";

export const DUE_CHECK_OUTCOME = {
  SETTLED: "settled",
  MOVED: "moved",
  ACTED: "acted",
} as const;

export type DueCheckAnswer =
  | { readonly outcome: typeof DUE_CHECK_OUTCOME.SETTLED }
  | { readonly outcome: typeof DUE_CHECK_OUTCOME.ACTED }
  | { readonly outcome: typeof DUE_CHECK_OUTCOME.MOVED; readonly dueAt: number };

export type DueCheckServices = DatabaseServices | HttpClient.HttpClient | Sandbox | SandboxRegistry;

interface OverdueItem {
  readonly id: string;
  readonly dueAt: number;
}

export interface DueCheckHandler {
  readonly handle: (
    id: string,
    dueAt: number,
  ) => Effect.Effect<DueCheckAnswer, unknown, DueCheckServices>;
  readonly overdue: (
    now: number,
    graceMs: number,
    limit: number,
  ) => Effect.Effect<readonly OverdueItem[], unknown, DueCheckServices>;
}

export type DueCheckHandlers<Kind extends string = DueCheckKind> = {
  readonly [K in Kind]: DueCheckHandler;
};

export const DUE_CHECK_SETTLED: DueCheckAnswer = { outcome: DUE_CHECK_OUTCOME.SETTLED };

export const DUE_CHECK_ACTED: DueCheckAnswer = { outcome: DUE_CHECK_OUTCOME.ACTED };

export function dueCheckMoved(dueAt: number): DueCheckAnswer {
  return { outcome: DUE_CHECK_OUTCOME.MOVED, dueAt };
}
