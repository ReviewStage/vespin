import { vercel } from "@computesdk/vercel";
import {
  DEVICE_ARCH,
  SANDBOX_PROVIDER,
  type SandboxProviderKey,
  sandboxProviderOf,
} from "@repo/wire";
import { Duration, Effect } from "effect";
import type { SandboxProviderEntry } from "../registry.js";
import { SANDBOX_UNEXTENDED_LIFETIME } from "../sandbox.js";
import { SANDBOX_IDS, SANDBOX_ROUTED_PORT } from "../vocabulary.js";
import { vercelRefusal } from "./refusals.js";
import { deploymentCredential } from "./vercel-credential.js";

const DEPLOYMENT_PROVIDER_ENVIRONMENT = "SANDBOX_PROVIDER";

const VERCEL_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.VERCEL,
  open: () =>
    vercel(
      Object.assign(deploymentCredential(), {
        timeout: Duration.toMillis(SANDBOX_UNEXTENDED_LIFETIME),
        ports: [SANDBOX_ROUTED_PORT],
        daemonSsePort: false as const,
      }),
    ),
  lifetime: SANDBOX_UNEXTENDED_LIFETIME,
  ids: SANDBOX_IDS.LABELED,
  vcpus: 2,
  classify: vercelRefusal,
  stateOf: undefined,
  createOptions: { tags: true, restoreEnv: true },
  declared: { ports: [SANDBOX_ROUTED_PORT], stop: true, billed: true },
  arch: () => DEVICE_ARCH.X64,
  cloudPlaceable: true,
};

export const cloudSandboxEntries: Effect.Effect<readonly SandboxProviderEntry[]> = Effect.succeed([
  VERCEL_SANDBOX_ENTRY,
]);

export function deploymentSandboxProvider(
  environment: Readonly<Record<string, string | undefined>>,
): SandboxProviderKey | undefined {
  return sandboxProviderOf(environment[DEPLOYMENT_PROVIDER_ENVIRONMENT]);
}
