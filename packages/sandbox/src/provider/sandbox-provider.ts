import { instabox } from "@computesdk/instabox";
import { sail } from "@computesdk/sail";
import { vercel } from "@computesdk/vercel";
import { DEVICE_ARCH, SANDBOX_PROVIDER, SANDBOX_VCPUS } from "@repo/wire";
import { Drive, DriveAPIError } from "@vercel/sandbox";
import { Duration, Effect } from "effect";
import type { SandboxProviderEntry } from "../registry.js";
import { SANDBOX_UNEXTENDED_LIFETIME } from "../sandbox.js";
import {
  SANDBOX_IDS,
  SANDBOX_PORT_AUTH,
  SANDBOX_ROUTED_PORT,
  type SandboxCapabilities,
} from "../vocabulary.js";
import { instaboxFileBytes, sailFileBytes, vercelFileBytes } from "./file-bytes.js";
import {
  instaboxSnapshotProgressOf,
  sailSnapshotProgressOf,
  vercelSnapshotProgressOf,
  vercelSnapshotSourceOf,
} from "./snapshot-progress.js";
import { SAIL_SNAPSHOT_EXPIRY, VERCEL_SNAPSHOT_EXPIRY } from "./snapshots.js";
import { vercelSessionOf, vercelSnapshotCreated } from "./states.js";
import { instaboxVcpusOf, sailVcpusOf, vercelVcpusOf } from "./vcpus.js";

const VERCEL_CAPABILITIES: SandboxCapabilities = {
  extendTimeout: false,
  snapshot: true,
  snapshotKeepsSource: false,
  snapshotEventual: false,
  sizes: true,
  pause: true,
  stdin: true,
  volumes: true,
};

const SAIL_CAPABILITIES: SandboxCapabilities = {
  extendTimeout: false,
  snapshot: true,
  snapshotKeepsSource: true,
  snapshotEventual: false,
  sizes: true,
  pause: true,
  stdin: true,
  volumes: true,
};

const INSTABOX_CAPABILITIES: SandboxCapabilities = {
  extendTimeout: false,
  snapshot: true,
  snapshotKeepsSource: true,
  snapshotEventual: true,
  sizes: false,
  pause: true,
  stdin: true,
  volumes: false,
};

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
    vercel({
      timeout: Duration.toMillis(SANDBOX_UNEXTENDED_LIFETIME),
      ports: [SANDBOX_ROUTED_PORT],
      daemonSsePort: false,
    }),
  lifetime: SANDBOX_UNEXTENDED_LIFETIME,
  ids: SANDBOX_IDS.LABELED,
  vcpus: SANDBOX_VCPUS.TWO,
  capabilities: VERCEL_CAPABILITIES,
  files: vercelFileBytes,
  sessionOf: vercelSessionOf,
  snapshotCreated: vercelSnapshotCreated,
  vcpusOf: vercelVcpusOf,
  snapshotSourceOf: vercelSnapshotSourceOf,
  snapshotProgressOf: vercelSnapshotProgressOf,
  declared: {
    ports: [SANDBOX_ROUTED_PORT],
    portAuth: SANDBOX_PORT_AUTH.NONE,
    billed: true,
  },
  arch: () => DEVICE_ARCH.X64,
  cloudPlaceable: true,
  snapshotExpiry: VERCEL_SNAPSHOT_EXPIRY,
  volumeStands: vercelDriveStands,
};

const SAIL_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.SAIL,
  open: () => sail({}),
  lifetime: undefined,
  ids: SANDBOX_IDS.OPAQUE,
  vcpus: SANDBOX_VCPUS.TWO,
  capabilities: SAIL_CAPABILITIES,
  files: sailFileBytes,
  vcpusOf: sailVcpusOf,
  snapshotProgressOf: sailSnapshotProgressOf,
  declared: {
    ports: [SANDBOX_ROUTED_PORT],
    portAuth: SANDBOX_PORT_AUTH.SOURCE_ALLOWLIST,
    billed: true,
  },
  arch: () => DEVICE_ARCH.X64,
  cloudPlaceable: true,
  snapshotExpiry: SAIL_SNAPSHOT_EXPIRY,
};

const INSTABOX_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.INSTABOX,
  open: () => instabox({ vault: false }),
  lifetime: undefined,
  ids: SANDBOX_IDS.OPAQUE,
  vcpus: SANDBOX_VCPUS.FOUR,
  capabilities: INSTABOX_CAPABILITIES,
  files: instaboxFileBytes,
  vcpusOf: instaboxVcpusOf,
  snapshotProgressOf: instaboxSnapshotProgressOf,
  declared: {
    ports: [SANDBOX_ROUTED_PORT],
    portAuth: SANDBOX_PORT_AUTH.TOKEN_RETURNED_ONCE,
    billed: true,
  },
  arch: () => DEVICE_ARCH.X64,
  cloudPlaceable: true,
  snapshotExpiry: undefined,
};

export const cloudSandboxEntries: Effect.Effect<readonly SandboxProviderEntry[]> = Effect.succeed([
  VERCEL_SANDBOX_ENTRY,
  SAIL_SANDBOX_ENTRY,
  INSTABOX_SANDBOX_ENTRY,
]);
