import type { SandboxHome } from "@repo/database/models/agent-session-sandboxes";
import { SANDBOX_SIZE, SANDBOX_VCPU_SIZES, type SandboxVcpus } from "@repo/features/sandbox-size";
import { Sandbox, type SandboxService } from "@repo/sandbox";
import { Effect } from "effect";

export function offeredVcpus(vcpus: number): SandboxVcpus {
  const offered = SANDBOX_VCPU_SIZES.find((size) => size === vcpus);

  if (offered === undefined) {
    throw new Error(`the sandbox provider's default of ${vcpus} vCPUs is no offered size`);
  }

  return offered;
}

export const UNCHOSEN_SANDBOX_VCPUS: SandboxVcpus = SANDBOX_SIZE.VCPUS;

export function homeOf(sandbox: Pick<SandboxService, "provider" | "namespace">): SandboxHome {
  return { provider: sandbox.provider, namespace: sandbox.namespace };
}

export const sandboxHome: Effect.Effect<SandboxHome, never, Sandbox> = Effect.map(Sandbox, homeOf);
