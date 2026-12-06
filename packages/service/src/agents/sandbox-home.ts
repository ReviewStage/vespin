import type { SandboxHome } from "@repo/database/models/agent-session-sandboxes";
import { SANDBOX_VCPU_SIZES, type SandboxVcpus } from "@repo/features/sandbox-size";
import { Sandbox } from "@repo/sandbox";
import { ACTIVE_SANDBOX_PROVIDER, ACTIVE_SANDBOX_VCPUS } from "@repo/sandbox/provider";
import { Effect } from "effect";

export function offeredVcpus(vcpus: number): SandboxVcpus {
  const offered = SANDBOX_VCPU_SIZES.find((size) => size === vcpus);

  if (offered === undefined) {
    throw new Error(`the sandbox provider's default of ${vcpus} vCPUs is no offered size`);
  }

  return offered;
}

export const PROVIDER_DEFAULT_VCPUS: SandboxVcpus = offeredVcpus(ACTIVE_SANDBOX_VCPUS);

export const sandboxHome: Effect.Effect<SandboxHome, never, Sandbox> = Effect.map(
  Sandbox,
  (sandbox) => ({ provider: ACTIVE_SANDBOX_PROVIDER, namespace: sandbox.namespace }),
);
