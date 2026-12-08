import { vercel } from "@computesdk/vercel";
import { type Duration, Layer } from "effect";
import { computeSandbox } from "../compute-sandbox.js";
import { Sandbox } from "../sandbox.js";
import { SANDBOX_IDS, SANDBOX_ROUTED_PORT } from "../vocabulary.js";
import { vercelRefusal } from "./refusals.js";
import { deploymentCredential } from "./vercel-credential.js";

const SANDBOX_PROVIDERS = {
  vercel: {
    open: () =>
      vercel(
        Object.assign(deploymentCredential(), {
          ports: [SANDBOX_ROUTED_PORT],
          daemonSsePort: false as const,
        }),
      ),
    ids: SANDBOX_IDS.LABELED,
    vcpus: 2,
    classify: vercelRefusal,
    stateOf: undefined,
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
      lifetime: unextendedCap,
      ids: entry.ids,
      vcpus: entry.vcpus,
      classify: entry.classify,
      stateOf: entry.stateOf,
    }),
  );
}
