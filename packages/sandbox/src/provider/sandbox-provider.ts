import { instabox } from "@computesdk/instabox";
import { sail } from "@computesdk/sail";
import { vercel } from "@computesdk/vercel";
import {
  DEVICE_ARCH,
  SANDBOX_PROVIDER,
  type SandboxProviderKey,
  sandboxProviderOf,
} from "@repo/wire";
import { Drive, DriveAPIError } from "@vercel/sandbox";
import { Duration, Effect } from "effect";
import type { SandboxProviderEntry } from "../registry.js";
import { SANDBOX_UNEXTENDED_LIFETIME } from "../sandbox.js";
import { SANDBOX_IDS, SANDBOX_ROUTED_PORT } from "../vocabulary.js";
import { instaboxRefusal, sailRefusal, vercelRefusal } from "./refusals.js";
import { instaboxStateOf, sailStateOf } from "./states.js";
import { deploymentCredential } from "./vercel-credential.js";

const DEPLOYMENT_PROVIDER_ENVIRONMENT = "SANDBOX_PROVIDER";

const NOT_FOUND_STATUS = 404;

function vercelDriveStands(name: string): Promise<boolean> {
  return Drive.get({ name }).then(
    () => true,
    (cause: unknown) => {
      if (cause instanceof DriveAPIError && cause.response.status === NOT_FOUND_STATUS) {
        return false;
      }

      throw cause;
    },
  );
}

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
  declared: { ports: [SANDBOX_ROUTED_PORT], billed: true },
  arch: () => DEVICE_ARCH.X64,
  cloudPlaceable: true,
  volumeStands: vercelDriveStands,
};

const SAIL_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.SAIL,
  open: () => sail({}),
  lifetime: undefined,
  ids: SANDBOX_IDS.OPAQUE,
  vcpus: 2,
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
  vcpus: 4,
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

export function deploymentSandboxProvider(
  environment: Readonly<Record<string, string | undefined>>,
): SandboxProviderKey | undefined {
  return sandboxProviderOf(environment[DEPLOYMENT_PROVIDER_ENVIRONMENT]);
}
