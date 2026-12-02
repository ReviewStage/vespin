/**
 * manager-first-boot.ts -- the hold a Manager's first words take while its workspace's drive is built, as a send asks for it.
 *
 * A send (`steer.ts`) asks it before a blank Manager's first words open its
 * first session. The hold itself is `boot.ts`'s `managerFirstBootHeld`, which
 * the web runtime provides (`managerFirstBootLayer`), since `boot.ts`
 * reaches the send through the queue (`agent-queue.ts`) and a send importing
 * it would close a cycle. Where none is provided, as in a test, no Manager
 * is held, and its first words open its session as any do.
 */

import type { DatabaseServices } from "@repo/database/core/query";
import type { beginAgentBoot } from "@repo/database/models/agent-boot-store";
import type { Agent } from "@repo/database/models/agent-store";
import type { Sandbox } from "@repo/sandbox";
import { Context, Effect } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import type { HostedRefusal } from "../../http/http-effect.js";
import type { AgentSessions } from "../sessions/agent-sessions.js";

/** The words that open the Manager's first launch, as its boot queues them: their sender's account, and the line. */
export type ManagerFirstLine = NonNullable<Parameters<typeof beginAgentBoot>[2]>;

/** The hold: whether the Manager's first launch is now held for its workspace's drive, its first words queued with its boot. */
interface ManagerFirstBootService {
  readonly held: (
    sessions: AgentSessions,
    agent: Agent,
    first: ManagerFirstLine,
  ) => Effect.Effect<boolean, HostedRefusal, DatabaseServices | HttpClient.HttpClient | Sandbox>;
}

/** The hold a send asks for, none by default. */
export const ManagerFirstBoot = Context.Reference<ManagerFirstBootService>(
  "@repo/service/ManagerFirstBoot",
  { defaultValue: () => ({ held: () => Effect.succeed(false) }) },
);
