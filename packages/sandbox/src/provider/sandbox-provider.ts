import { sail } from "@computesdk/sail";
import { vercel } from "@computesdk/vercel";
import type { Provider } from "computesdk";
import { Duration, Layer } from "effect";
import { computeSandbox } from "../compute-sandbox.js";
import { SANDBOX_UNEXTENDED_LIFETIME, Sandbox, type SandboxService } from "../sandbox.js";
import { SANDBOX_IDS, SANDBOX_ROUTED_PORT } from "../vocabulary.js";
import { sailRefusal, vercelRefusal } from "./refusals.js";
import { sailStateOf } from "./states.js";
import { deploymentCredential } from "./vercel-credential.js";

interface VercelCredential {
  readonly token: string;
  readonly teamId: string;
  readonly projectId: string;
}

function vercelWith(credential: VercelCredential): Provider {
  return vercel(
    Object.assign(credential, {
      timeout: Duration.toMillis(SANDBOX_UNEXTENDED_LIFETIME),
      ports: [SANDBOX_ROUTED_PORT],
      daemonSsePort: false as const,
    }),
  );
}

const SANDBOX_PROVIDERS = {
  vercel: {
    open: (): Provider => vercelWith(deploymentCredential()),
    credentialed: (token: string): Provider => {
      const deployment = deploymentCredential();

      return vercelWith({ token, teamId: deployment.teamId, projectId: deployment.projectId });
    },
    lifetime: SANDBOX_UNEXTENDED_LIFETIME,
    ids: SANDBOX_IDS.LABELED,
    vcpus: 2,
    tags: false,
    restoreEnv: true,
    classify: vercelRefusal,
    stateOf: undefined,
  },
  sail: {
    open: (): Provider => sail({}),
    credentialed: (apiKey: string): Provider => sail({ apiKey }),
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

export const ACTIVE_SANDBOX_PROVIDER: SandboxProviderKey = "sail";

export const ACTIVE_SANDBOX_VCPUS: number = SANDBOX_PROVIDERS[ACTIVE_SANDBOX_PROVIDER].vcpus;

type SandboxProviderEntry = (typeof SANDBOX_PROVIDERS)[SandboxProviderKey];

function sandboxOver(
  entry: SandboxProviderEntry,
  provider: Provider,
  unextendedCap: Duration.Duration,
): SandboxService {
  return computeSandbox(provider, {
    name: ACTIVE_SANDBOX_PROVIDER,
    lifetime: entry.lifetime ?? unextendedCap,
    ids: entry.ids,
    vcpus: entry.vcpus,
    tags: entry.tags,
    restoreEnv: entry.restoreEnv,
    classify: entry.classify,
    stateOf: entry.stateOf,
  });
}

export function activeSandboxLayer(unextendedCap: Duration.Duration): Layer.Layer<Sandbox> {
  const entry: SandboxProviderEntry = SANDBOX_PROVIDERS[ACTIVE_SANDBOX_PROVIDER];

  return Layer.sync(Sandbox, () => sandboxOver(entry, entry.open(), unextendedCap));
}

export function activeSandboxProvider(): Provider {
  return SANDBOX_PROVIDERS[ACTIVE_SANDBOX_PROVIDER].open();
}

export function activeSandboxWith(
  credential: string,
  unextendedCap: Duration.Duration,
): SandboxService {
  const entry: SandboxProviderEntry = SANDBOX_PROVIDERS[ACTIVE_SANDBOX_PROVIDER];

  return sandboxOver(entry, entry.credentialed(credential), unextendedCap);
}
