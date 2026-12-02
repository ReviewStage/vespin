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
import type { Agent } from "@repo/database/models/agent-store";
import type { Sandbox } from "@repo/sandbox";
import { Context, Effect } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import type { HostedRefusal } from "../../http/http-effect.js";
import type { AgentSessions } from "../sessions/agent-sessions.js";

/** The hold: whether the Manager's first launch is now held for its workspace's drive, its words then to be queued. */
interface ManagerFirstBootService {
  readonly held: (
    sessions: AgentSessions,
    agent: Agent,
  ) => Effect.Effect<boolean, HostedRefusal, DatabaseServices | HttpClient.HttpClient | Sandbox>;
}

/** The hold a send asks for, none by default. */
export const ManagerFirstBoot = Context.Reference<ManagerFirstBootService>(
  "@repo/service/ManagerFirstBoot",
  { defaultValue: () => ({ held: () => Effect.succeed(false) }) },
);
