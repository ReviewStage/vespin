import { Schema } from "effect";
import { SEARCH_FOUND_KIND } from "./search-found-model.js";

const RECENT_KEPT = 30;

const RECENT_SHOWN = 10;

export const RECENT_WORDS = {
  TITLE: "Recent",
  CLEAR: "Clear",
  CLEAR_HEARD: "Clear recent searches",
  UNNAMED: "Reading…",
} as const;

const recentOpenedSchema = Schema.Struct({
  kind: Schema.Literals(Object.values(SEARCH_FOUND_KIND)),
  id: Schema.String,
  workspaceId: Schema.String,
  name: Schema.optionalKey(Schema.String),
});

export type RecentOpened = typeof recentOpenedSchema.Type;

export const recentKeptSchema = Schema.Array(recentOpenedSchema);

export type RecentRow<Task, Thread, Agent> =
  | { readonly kind: typeof SEARCH_FOUND_KIND.TASKS; readonly id: string; readonly row: Task }
  | { readonly kind: typeof SEARCH_FOUND_KIND.INBOX; readonly id: string; readonly row: Thread }
  | { readonly kind: typeof SEARCH_FOUND_KIND.AGENTS; readonly id: string; readonly row: Agent };

export interface RecentFinders<Task, Thread, Agent> {
  readonly task: (id: string, opened: RecentOpened) => Task | undefined;
  readonly thread: (id: string, opened: RecentOpened) => Thread | undefined;
  readonly agent: (id: string, opened: RecentOpened) => Agent | undefined;
}

function sameOpened(one: RecentOpened, other: RecentOpened): boolean {
  return one.kind === other.kind && one.id === other.id;
}

function recentRowOf<Task, Thread, Agent>(
  opened: RecentOpened,
  find: RecentFinders<Task, Thread, Agent>,
): RecentRow<Task, Thread, Agent> | undefined {
  const { kind, id } = opened;

  switch (kind) {
    case SEARCH_FOUND_KIND.TASKS: {
      const row = find.task(id, opened);

      return row === undefined ? undefined : { kind, id, row };
    }

    case SEARCH_FOUND_KIND.INBOX: {
      const row = find.thread(id, opened);

      return row === undefined ? undefined : { kind, id, row };
    }

    case SEARCH_FOUND_KIND.AGENTS: {
      const row = find.agent(id, opened);

      return row === undefined ? undefined : { kind, id, row };
    }
  }
}

export function withOpened(
  kept: readonly RecentOpened[],
  opened: RecentOpened,
): readonly RecentOpened[] {
  return [opened, ...kept.filter((each) => !sameOpened(each, opened))].slice(0, RECENT_KEPT);
}

export function recentRows<Task, Thread, Agent>(
  kept: readonly RecentOpened[],
  workspaceId: string | undefined,
  find: RecentFinders<Task, Thread, Agent>,
): readonly RecentRow<Task, Thread, Agent>[] {
  const rows: RecentRow<Task, Thread, Agent>[] = [];

  for (const opened of kept) {
    if (rows.length >= RECENT_SHOWN) break;

    if (opened.workspaceId !== workspaceId) continue;

    const row = recentRowOf(opened, find);

    if (row !== undefined) rows.push(row);
  }

  return rows;
}
