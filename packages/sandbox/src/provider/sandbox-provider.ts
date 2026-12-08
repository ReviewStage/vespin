import { sail } from "@computesdk/sail";
import { vercel } from "@computesdk/vercel";
import type { Provider } from "computesdk";
import { Duration, Layer } from "effect";
import { computeSandbox } from "../compute-sandbox.js";
import { SANDBOX_UNEXTENDED_LIFETIME, Sandbox } from "../sandbox.js";
import { SANDBOX_IDS, SANDBOX_ROUTED_PORT } from "../vocabulary.js";
import { sailRefusal, vercelRefusal } from "./refusals.js";
import { sailStateOf } from "./states.js";
import { deploymentCredential } from "./vercel-credential.js";

const SANDBOX_PROVIDERS = {
  vercel: {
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
    tags: true,
    restoreEnv: true,
    classify: vercelRefusal,
    stateOf: undefined,
  },
  sail: {
    open: (): Provider => sail({}),
    lifetime: undefined,
    ids: SANDBOX_IDS.OPAQUE,
    vcpus: 2,
    tags: false,
    restoreEnv: false,
    classify: sailRefusal,
    stateOf: sailStateOf,
  },
} as const;

export type SandboxProviderKey = keyof typeof SANDBOX_PROVIDERS;

export const ACTIVE_SANDBOX_PROVIDER: SandboxProviderKey = "vercel";

export const ACTIVE_SANDBOX_VCPUS: number = SANDBOX_PROVIDERS[ACTIVE_SANDBOX_PROVIDER].vcpus;

export function activeSandboxLayer(unextendedCap: Duration.Duration): Layer.Layer<Sandbox> {
  const entry: (typeof SANDBOX_PROVIDERS)[SandboxProviderKey] =
    SANDBOX_PROVIDERS[ACTIVE_SANDBOX_PROVIDER];

  return Layer.sync(Sandbox, () =>
    computeSandbox(entry.open(), {
      name: ACTIVE_SANDBOX_PROVIDER,
      lifetime: entry.lifetime ?? unextendedCap,
      ids: entry.ids,
      vcpus: entry.vcpus,
      tags: entry.tags,
      restoreEnv: entry.restoreEnv,
      classify: entry.classify,
      stateOf: entry.stateOf,
    }),
  );
}
