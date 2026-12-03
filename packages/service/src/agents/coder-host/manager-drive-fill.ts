/**
 * manager-drive-fill.ts -- the drive fill a Manager's launch publishes, as its machine asks for it.
 *
 * A Manager's launch (`machine/sandbox-machine.ts`) asks it as it opens a
 * sandbox, unless the workspace's drive is filling already. The fill itself
 * is `boot.ts`'s `managerDriveFilled`, which the web runtime provides
 * (`managerDriveFillLayer`), since `boot.ts` reaches the machine through the
 * queue and the machine importing it would close a cycle. Where none is
 * provided, as in a test, nothing is filled. Either way the launch opens at
 * once.
 */

import type { DatabaseServices } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import type { Sandbox } from "@repo/sandbox";
import { Context, Effect } from "effect";
import type * as HttpClient from "effect/http/HttpClient";

/** The fill: the Manager's workspace's drive filled past the answer with what it misses. */
interface ManagerDriveFillService {
  readonly filled: (
    agent: Agent,
  ) => Effect.Effect<void, never, DatabaseServices | HttpClient.HttpClient | Sandbox>;
}

/** The fill a launch asks for, none by default. */
export const ManagerDriveFill = Context.Reference<ManagerDriveFillService>(
  "@repo/service/ManagerDriveFill",
  { defaultValue: () => ({ filled: () => Effect.void }) },
);
