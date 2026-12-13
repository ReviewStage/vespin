import type { SandboxHome } from "@repo/database/models/agent-session-sandboxes";
import type { StoredStartedFrom } from "@repo/database/schemas/agent";
import { SANDBOX_SIZE } from "@repo/features/sandbox-size";
import { Sandbox, type SandboxService } from "@repo/sandbox";
import type { SandboxVcpus } from "@repo/wire";
import { Effect } from "effect";

export const UNCHOSEN_SANDBOX_VCPUS: SandboxVcpus = SANDBOX_SIZE.VCPUS;

export function homeOf(sandbox: Pick<SandboxService, "provider" | "namespace">): SandboxHome {
  return { provider: sandbox.provider, namespace: sandbox.namespace };
}

export function forkStartSnapshot(
  from: StoredStartedFrom | null,
  home: SandboxHome,
): string | undefined {
  return from?.snapshotProvider === home.provider &&
    (from.snapshotNamespace ?? "") === home.namespace
    ? from.snapshot
    : undefined;
}

export const sandboxHome: Effect.Effect<SandboxHome, never, Sandbox> = Effect.map(Sandbox, homeOf);
