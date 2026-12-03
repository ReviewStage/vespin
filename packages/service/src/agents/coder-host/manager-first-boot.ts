/**
 * manager-first-boot.ts -- the drive fill a Manager's first words publish, as a send asks for it.
 *
 * A send (`steer.ts`) asks it as a blank Manager's first words open its
 * first session. The fill itself is `boot.ts`'s `managerDriveFilled`, which
 * the web runtime provides (`managerFirstBootLayer`), since `boot.ts`
 * reaches the send through the queue (`agent-queue.ts`) and a send importing
 * it would close a cycle. Where none is provided, as in a test, nothing is
 * filled. Either way the words open the Manager's session at once.
 */

import type { DatabaseServices } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import type { Sandbox } from "@repo/sandbox";
import { Context, Effect } from "effect";
import type * as HttpClient from "effect/http/HttpClient";

/** The fill: the Manager's workspace's drive filled past the answer with what it misses. */
interface ManagerFirstBootService {
  readonly driveFilled: (
    agent: Agent,
  ) => Effect.Effect<void, never, DatabaseServices | HttpClient.HttpClient | Sandbox>;
}

/** The fill a send asks for, none by default. */
export const ManagerFirstBoot = Context.Reference<ManagerFirstBootService>(
  "@repo/service/ManagerFirstBoot",
  { defaultValue: () => ({ driveFilled: () => Effect.void }) },
);
