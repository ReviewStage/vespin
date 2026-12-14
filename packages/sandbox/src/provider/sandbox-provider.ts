import { instabox } from "@computesdk/instabox";
import { sail } from "@computesdk/sail";
import { vercel } from "@computesdk/vercel";
import { DEVICE_ARCH, SANDBOX_PROVIDER, SANDBOX_VCPUS } from "@repo/wire";
import { Drive, DriveAPIError } from "@vercel/sandbox";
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
import { SAIL_SNAPSHOT_EXPIRY, VERCEL_SNAPSHOT_EXPIRY } from "./snapshots.js";
import { vercelSessionOf, vercelSessionStartedAt, vercelSnapshotCreated } from "./states.js";
import { instaboxVcpusOf, sailVcpusOf, vercelVcpusOf } from "./vcpus.js";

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
      ports: [SANDBOX_ROUTED_PORT],
      daemonSsePort: false,
    }),
  ids: SANDBOX_IDS.LABELED,
  vcpus: SANDBOX_VCPUS.TWO,
  sessionOf: vercelSessionOf,
  sessionStartedAt: vercelSessionStartedAt,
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
  snapshotExpiry: VERCEL_SNAPSHOT_EXPIRY,
  volumeStands: vercelDriveStands,
};

const SAIL_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.SAIL,
  open: () => sail({}),
  ids: SANDBOX_IDS.OPAQUE,
  vcpus: SANDBOX_VCPUS.TWO,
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
  snapshotExpiry: SAIL_SNAPSHOT_EXPIRY,
};

const INSTABOX_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.INSTABOX,
  open: () => instabox({ vault: false }),
  ids: SANDBOX_IDS.OPAQUE,
  vcpus: SANDBOX_VCPUS.FOUR,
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
  snapshotExpiry: undefined,
};

export const cloudSandboxEntries: Effect.Effect<readonly SandboxProviderEntry[]> = Effect.succeed([
  VERCEL_SANDBOX_ENTRY,
  SAIL_SANDBOX_ENTRY,
  INSTABOX_SANDBOX_ENTRY,
]);
