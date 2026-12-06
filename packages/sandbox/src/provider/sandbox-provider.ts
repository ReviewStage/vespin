import { sprites } from "@computesdk/sprites";
import { vercel } from "@computesdk/vercel";
import type { Provider } from "computesdk";
import { Duration, Layer } from "effect";
import { computeSandbox } from "../compute-sandbox.js";
import { SANDBOX_UNEXTENDED_LIFETIME, Sandbox } from "../sandbox.js";
import { SANDBOX_IDS } from "../vocabulary.js";
import { deploymentCredential } from "./vercel-credential.js";

const ROUTED_PORT = {
  VERCEL: 9400,
  SPRITES: 8080,
} as const;

const SANDBOX_PROVIDERS = {
  vercel: {
    open: (): Provider =>
      vercel(
        Object.assign(deploymentCredential(), {
          timeout: Duration.toMillis(SANDBOX_UNEXTENDED_LIFETIME),
          ports: [ROUTED_PORT.VERCEL],
          daemonSsePort: false as const,
        }),
      ),
    lifetime: SANDBOX_UNEXTENDED_LIFETIME,
    ids: SANDBOX_IDS.LABELED,
    vcpus: 2,
    routedPort: ROUTED_PORT.VERCEL,
  },
  sprites: {
    open: (): Provider => sprites({}),
    lifetime: undefined,
    ids: SANDBOX_IDS.LABELED,
    vcpus: 8,
    routedPort: ROUTED_PORT.SPRITES,
  },
} as const;

export type SandboxProviderKey = keyof typeof SANDBOX_PROVIDERS;

export const ACTIVE_SANDBOX_PROVIDER: SandboxProviderKey = "sprites";

export const ACTIVE_SANDBOX_VCPUS: number = SANDBOX_PROVIDERS[ACTIVE_SANDBOX_PROVIDER].vcpus;

export const ACTIVE_SANDBOX_ROUTED_PORT: number =
  SANDBOX_PROVIDERS[ACTIVE_SANDBOX_PROVIDER].routedPort;

export function activeSandboxLayer(): Layer.Layer<Sandbox> {
  const entry: (typeof SANDBOX_PROVIDERS)[SandboxProviderKey] =
    SANDBOX_PROVIDERS[ACTIVE_SANDBOX_PROVIDER];

  return Layer.sync(Sandbox, () =>
    computeSandbox(entry.open(), {
      name: ACTIVE_SANDBOX_PROVIDER,
      lifetime: entry.lifetime,
      ids: entry.ids,
      vcpus: entry.vcpus,
    }),
  );
}
