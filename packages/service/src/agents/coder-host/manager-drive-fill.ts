import type { DatabaseServices } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import type { Sandbox } from "@repo/sandbox";
import { Context, Effect } from "effect";
import type * as HttpClient from "effect/http/HttpClient";

interface ManagerDriveFillService {
  readonly filled: (
    agent: Agent,
  ) => Effect.Effect<void, never, DatabaseServices | HttpClient.HttpClient | Sandbox>;
}

export const ManagerDriveFill = Context.Reference<ManagerDriveFillService>(
  "@repo/service/ManagerDriveFill",
  { defaultValue: () => ({ filled: () => Effect.void }) },
);
