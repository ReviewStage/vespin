import type { SandboxHome } from "@repo/database/models/agent-session-sandboxes";
import { Sandbox } from "@repo/sandbox";
import { ACTIVE_SANDBOX_PROVIDER } from "@repo/sandbox/provider";
import { Effect } from "effect";

export const sandboxHome: Effect.Effect<SandboxHome, never, Sandbox> = Effect.map(
  Sandbox,
  (sandbox) => ({ provider: ACTIVE_SANDBOX_PROVIDER, namespace: sandbox.namespace }),
);
