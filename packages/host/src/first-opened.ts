import type { EntityPool } from "@repo/sync";
import { Effect } from "effect";
import { COMMENT_THREAD } from "./description-comment-reads.js";
import { MANAGER_PIN } from "./manager-pins-pool.js";
import { MANAGER_THREAD } from "./manager-threads-pool.js";
import { MESSAGE } from "./messages-pool.js";
import { PAGE } from "./pages-kept.js";
import { REVISION } from "./revisions-kept.js";
import { AGENT, PLAN } from "./task-list-collections.js";
import { TASK_RECORD } from "./task-record-kept.js";
import { TURN } from "./turns-pool.js";

const FIRST_OPENED: readonly ((pool: EntityPool) => Effect.Effect<void>)[] = [
  (pool) => pool.warm(MESSAGE),
  (pool) => pool.warm(TURN),
  (pool) => pool.warm(MANAGER_THREAD),
  (pool) => pool.warm(MANAGER_PIN),
  (pool) => pool.warm(PLAN),
  (pool) => pool.warm(AGENT),
  (pool) => pool.warm(TASK_RECORD),
  (pool) => pool.warm(COMMENT_THREAD),
  (pool) => pool.warm(PAGE),
  (pool) => pool.warm(REVISION),
];

export const firstOpenedWarmed = (pool: EntityPool): Effect.Effect<void> =>
  Effect.forEach(FIRST_OPENED, (warmed) => warmed(pool), { discard: true });
