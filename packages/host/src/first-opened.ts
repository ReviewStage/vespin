import type { EntityPool } from "@repo/sync";
import { Effect } from "effect";
import { COMMENT_THREAD } from "./description-comment-reads.js";
import { MANAGER_THREAD } from "./manager-threads-pool.js";
import { MESSAGE } from "./messages-pool.js";
import { PAGE } from "./pages-kept.js";
import { REVISION } from "./revisions-kept.js";
import { AGENT, PLAN } from "./task-list-collections.js";
import { TASK_RECORD } from "./task-record-kept.js";
import { TURN } from "./turns-pool.js";

type Warmed = (pool: EntityPool) => Effect.Effect<void>;

const LANDING: readonly Warmed[] = [
  (pool) => pool.warm(MESSAGE),
  (pool) => pool.warm(MANAGER_THREAD),
  (pool) => pool.warm(AGENT),
  (pool) => pool.warm(TASK_RECORD),
];

const DETAIL: readonly Warmed[] = [
  (pool) => pool.warm(TURN),
  (pool) => pool.warm(PLAN),
  (pool) => pool.warm(COMMENT_THREAD),
  (pool) => pool.warm(PAGE),
  (pool) => pool.warm(REVISION),
];

const IDLE_TIMEOUT_MS = 2_000;

const idle = Effect.callback<void>((resume) => {
  const resumed = () => resume(Effect.void);

  if ("requestIdleCallback" in globalThis) {
    const handle = globalThis.requestIdleCallback(resumed, { timeout: IDLE_TIMEOUT_MS });

    return Effect.sync(() => globalThis.cancelIdleCallback(handle));
  }

  const timer = setTimeout(resumed, 0);

  return Effect.sync(() => clearTimeout(timer));
});

export const firstOpenedWarmed = (pool: EntityPool): Effect.Effect<void> =>
  Effect.andThen(
    Effect.forEach(LANDING, (warmed) => warmed(pool), { discard: true }),
    Effect.forEach(DETAIL, (warmed) => Effect.andThen(idle, warmed(pool)), { discard: true }),
  );
