import { instabox } from "@computesdk/instabox";
import { sail } from "@computesdk/sail";
import { vercel } from "@computesdk/vercel";
import { DEVICE_ARCH, SANDBOX_PROVIDER, SANDBOX_VCPUS } from "@repo/wire";
import { Duration, Effect } from "effect";
import type { SandboxProviderEntry } from "../registry.js";
import { SANDBOX_UNEXTENDED_LIFETIME } from "../sandbox.js";
import { SANDBOX_IDS, SANDBOX_ROUTED_PORT, type SandboxCapabilities } from "../vocabulary.js";
import { instaboxRefusal, sailRefusal, vercelRefusal } from "./refusals.js";
import { instaboxStateOf, sailStateOf } from "./states.js";
import { deploymentCredential } from "./vercel-credential.js";

const COMPUTESDK_CAPABILITIES: SandboxCapabilities = {
  extendTimeout: false,
  snapshot: true,
  sizes: true,
  pause: true,
};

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
  vcpus: SANDBOX_VCPUS.TWO,
  capabilities: COMPUTESDK_CAPABILITIES,
  classify: vercelRefusal,
  stateOf: undefined,
  createOptions: { tags: true, restoreEnv: true },
  declared: { ports: [SANDBOX_ROUTED_PORT], billed: true },
  arch: () => DEVICE_ARCH.X64,
  cloudPlaceable: true,
};

const SAIL_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.SAIL,
  open: () => sail({}),
  lifetime: undefined,
  ids: SANDBOX_IDS.OPAQUE,
  vcpus: SANDBOX_VCPUS.TWO,
  capabilities: COMPUTESDK_CAPABILITIES,
  classify: sailRefusal,
  stateOf: sailStateOf,
  createOptions: { tags: false, restoreEnv: false },
  declared: { ports: [SANDBOX_ROUTED_PORT], billed: true },
  arch: () => DEVICE_ARCH.X64,
  cloudPlaceable: true,
};

const INSTABOX_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.INSTABOX,
  open: () => instabox({}),
  lifetime: undefined,
  ids: SANDBOX_IDS.OPAQUE,
  vcpus: SANDBOX_VCPUS.FOUR,
  capabilities: COMPUTESDK_CAPABILITIES,
  classify: instaboxRefusal,
  stateOf: instaboxStateOf,
  createOptions: { tags: true, restoreEnv: true },
  declared: { ports: [SANDBOX_ROUTED_PORT], billed: true },
  arch: () => DEVICE_ARCH.X64,
  cloudPlaceable: true,
};

export const cloudSandboxEntries: Effect.Effect<readonly SandboxProviderEntry[]> = Effect.succeed([
  VERCEL_SANDBOX_ENTRY,
  SAIL_SANDBOX_ENTRY,
  INSTABOX_SANDBOX_ENTRY,
]);
