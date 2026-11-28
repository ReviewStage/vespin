/**
 * task-list-kinds.ts -- the kinds of the pool the task list's plans and agents stand in: in memory, or kept on disk whole where the platform keeps collections, one version hashed from their shape.
 *
 * A plan and an agent are kinds of the pool (`@repo/sync`), one row however
 * many reads hold it. A platform that keeps collections on disk keeps the
 * list's plans and agents there, loaded on demand (`task-list-stored.ts`),
 * as stored twins of the plain kinds with the same key and drawing; a task
 * read outside the list stands on the plain kinds always, in memory. The
 * composition picks the kinds once (`taskListKinds`), and every write to a
 * plan or an agent is drawn over the kind it picked.
 */

import { TASK_LIST_READ } from "@repo/features/task-list-live";
import { type FieldChange, fieldKind, type RowKind } from "@repo/sync";
import { Hash, Schema } from "effect";
import type { AgentRow, PlanRow } from "./task-list-rows.js";

/** A plan as the pool holds it, by its id, in memory. */
export const PLAN = fieldKind((row: PlanRow) => row.id);

/** An agent as the pool holds it, by its id, in memory. */
export const AGENT = fieldKind((row: AgentRow) => row.id);

/**
 * How a platform keeps the task list's plans and agents in the pool: in
 * memory, kept beside them in the local database's rows store as the desktop
 * keeps them (`KEPT_LIST`), or on disk whole in the account's database of
 * collections, loaded on demand, as the iPhone's screens read them.
 */
export const TASK_LIST_KEEPING = {
  WHOLE: "whole",
  STORED: "stored",
} as const;

export type TaskListKeeping = (typeof TASK_LIST_KEEPING)[keyof typeof TASK_LIST_KEEPING];

/** The kinds the task list's plans and agents stand in, as a platform keeps them (`TASK_LIST_KEEPING`). */
export interface TaskListKinds {
  readonly plan: RowKind<PlanRow, FieldChange<PlanRow>>;
  readonly agent: RowKind<AgentRow, FieldChange<AgentRow>>;
  /** Whether the plans and agents are kept on disk whole where the account's database opened. */
  readonly stored: boolean;
}

/** The plans and agents held in memory, as the desktop and the web keep them. */
export const WHOLE_KINDS: TaskListKinds = { plan: PLAN, agent: AGENT, stored: false };

/**
 * The generation of the kept plans and agents, hashed beside their shape
 * (`storedVersion`), moved where a list kept at the current shape still has
 * to be read again, as `local-database.ts`'s `KEPT_ROWS_GENERATION` is.
 */
const TASK_LIST_KEPT_GENERATION = 1;

/**
 * The version both stored kinds are kept at: a hash of the list's rows'
 * shape (`TASK_LIST_READ.rows`) and their generation, so a build that
 * carries a new field reads the plans and agents whole again, as the rows
 * store's schema hash does, and never reads past a sync id rows it kept
 * without the field. Note that the two share one version, since each keeps
 * the sync id the other is read past.
 */
function storedVersion(): number {
  const keptRows = JSON.stringify({
    generation: TASK_LIST_KEPT_GENERATION,
    rows: Schema.toJsonSchemaDocument(TASK_LIST_READ.rows),
  });

  return Hash.string(keptRows) >>> 0;
}

/**
 * The plans and agents as a platform keeps them: in memory, or, where it
 * keeps collections on disk (`TASK_LIST_KEEPING.STORED`), as stored twins of
 * `PLAN` and `AGENT` with the same key and drawing. The stored twins are
 * made once for the host's composition, since a kind is told apart by its
 * own object.
 */
export function taskListKinds(keeping: TaskListKeeping): TaskListKinds {
  if (keeping === TASK_LIST_KEEPING.WHOLE) return WHOLE_KINDS;
  const version = storedVersion();

  return {
    plan: { ...PLAN, stored: { name: "plan", version } },
    agent: { ...AGENT, stored: { name: "agent", version } },
    stored: true,
  };
}
