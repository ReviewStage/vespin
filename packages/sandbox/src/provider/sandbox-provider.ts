import { instabox } from "@computesdk/instabox";
import { sail } from "@computesdk/sail";
import { vercel } from "@computesdk/vercel";
import {
  DEVICE_ARCH,
  SANDBOX_PROVIDER,
  type SandboxProviderKey,
  sandboxProviderOf,
} from "@repo/wire";
import { Effect } from "effect";
import type { SandboxProviderEntry } from "../registry.js";
import { SANDBOX_IDS, SANDBOX_PORT_AUTH, SANDBOX_ROUTED_PORT } from "../vocabulary.js";
import { instaboxFileBytes, sailFileBytes, vercelFileBytes } from "./file-bytes.js";
import {
  instaboxSnapshotProgressOf,
  sailSnapshotProgressOf,
  vercelSnapshotProgressOf,
  vercelSnapshotSourceOf,
} from "./snapshot-progress.js";
import { vercelSessionOf, vercelSnapshotCreated } from "./states.js";
import { instaboxVcpusOf, sailVcpusOf, vercelVcpusOf } from "./vcpus.js";

const DEPLOYMENT_PROVIDER_ENVIRONMENT = "SANDBOX_PROVIDER";

const VERCEL_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.VERCEL,
  open: () =>
    vercel({
      ports: [SANDBOX_ROUTED_PORT],
      daemonSsePort: false,
    }),
  ids: SANDBOX_IDS.LABELED,
  vcpus: 2,
  sessionOf: vercelSessionOf,
  snapshotCreated: vercelSnapshotCreated,
  vcpusOf: vercelVcpusOf,
  files: vercelFileBytes,
  snapshotSourceOf: vercelSnapshotSourceOf,
  snapshotProgressOf: vercelSnapshotProgressOf,
  declared: {
    ports: [SANDBOX_ROUTED_PORT],
    portAuth: SANDBOX_PORT_AUTH.NONE,
    billed: true,
  },
  arch: () => DEVICE_ARCH.X64,
  cloudPlaceable: true,
};

const SAIL_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.SAIL,
  open: () => sail({}),
  ids: SANDBOX_IDS.OPAQUE,
  vcpus: 2,
  vcpusOf: sailVcpusOf,
  files: sailFileBytes,
  snapshotProgressOf: sailSnapshotProgressOf,
  declared: {
    ports: [SANDBOX_ROUTED_PORT],
    portAuth: SANDBOX_PORT_AUTH.SOURCE_ALLOWLIST,
    billed: true,
  },
  arch: () => DEVICE_ARCH.X64,
  cloudPlaceable: true,
};

const INSTABOX_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.INSTABOX,
  open: () => instabox({ vault: false }),
  ids: SANDBOX_IDS.OPAQUE,
  vcpus: 4,
  vcpusOf: instaboxVcpusOf,
  files: instaboxFileBytes,
  snapshotProgressOf: instaboxSnapshotProgressOf,
  declared: {
    ports: [SANDBOX_ROUTED_PORT],
    portAuth: SANDBOX_PORT_AUTH.TOKEN_RETURNED_ONCE,
    billed: true,
  },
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
