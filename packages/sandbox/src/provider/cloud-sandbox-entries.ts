import { instabox } from "@computesdk/instabox";
import { sail } from "@computesdk/sail";
import { vercel } from "@computesdk/vercel";
import { DEVICE_ARCH, SANDBOX_PROVIDER, SANDBOX_VCPUS } from "@repo/wire";
import { Drive, DriveAPIError } from "@vercel/sandbox";
import type { CreateInstanceOptions, Provider } from "computesdk";
import { Config, Duration, Effect, Option, Redacted } from "effect";
import type { SandboxProviderEntry } from "../registry.js";
import { SANDBOX_IDS, SANDBOX_PORT_AUTH, SANDBOX_ROUTED_PORT } from "../vocabulary.js";
import { instaboxFound } from "./instabox-states.js";
import {
  instaboxSnapshotProgressOf,
  sailSnapshotProgressOf,
  vercelSnapshotProgressOf,
  vercelSnapshotSourceOf,
} from "./snapshot-progress.js";
import { SAIL_SNAPSHOT_EXPIRY, VERCEL_SNAPSHOT_EXPIRY } from "./snapshots.js";
import {
  instaboxEndsByOf,
  vercelEndsByOf,
  vercelSessionOf,
  vercelSnapshotCreated,
} from "./states.js";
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

const VERCEL_KEEP_LAST_SNAPSHOTS = {
  count: 1,
  expiration: Duration.toMillis(Duration.days(8)),
  deleteEvicted: true,
} as const;

function vercelOpened(): Provider {
  const provider = vercel({
    ports: [SANDBOX_ROUTED_PORT],
    daemonSsePort: false,
  });

  const create = provider.instances.create.bind(provider.instances);

  provider.instances.create = (options?: CreateInstanceOptions) =>
    create(
      options?.persistent === true
        ? { keepLastSnapshots: VERCEL_KEEP_LAST_SNAPSHOTS, ...options }
        : options,
    );

  return provider;
}

const VERCEL_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.VERCEL,
  open: vercelOpened,
  ids: SANDBOX_IDS.LABELED,
  vcpus: SANDBOX_VCPUS.TWO,
  sessionOf: vercelSessionOf,
  endsByOf: vercelEndsByOf,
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
  ids: SANDBOX_IDS.OPAQUE,
  vcpus: SANDBOX_VCPUS.TWO,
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

const INSTABOX_ARCHIVE = {
  SHORTEST: Duration.minutes(1),
  LONGEST: Duration.hours(24),
} as const;

const instaboxArchiveMs = (timeout: number) =>
  Math.min(
    Math.max(timeout, Duration.toMillis(INSTABOX_ARCHIVE.SHORTEST)),
    Duration.toMillis(INSTABOX_ARCHIVE.LONGEST),
  );

function instaboxOpened(): Provider {
  const provider = instabox({ vault: false, autoSuspendMs: 0 });
  const create = provider.instances.create.bind(provider.instances);

  provider.instances.create = ({ timeout, ...options }: CreateInstanceOptions = {}) =>
    create(
      timeout === undefined || timeout === Infinity
        ? options
        : { ...options, timeout: instaboxArchiveMs(timeout) },
    );

  return provider;
}

const INSTABOX_SANDBOX_ENTRY: SandboxProviderEntry = {
  key: SANDBOX_PROVIDER.INSTABOX,
  open: instaboxOpened,
  ids: SANDBOX_IDS.OPAQUE,
  vcpus: SANDBOX_VCPUS.FOUR,
  vcpusOf: instaboxVcpusOf,
  endsByOf: instaboxEndsByOf,
  found: instaboxFound,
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

const INSTABOX_API_KEY_CONFIG = "INSTABOX_API_KEY";

const instaboxConfigured = Effect.map(
  Config.option(Config.Redacted(INSTABOX_API_KEY_CONFIG)),
  Option.match({
    onNone: () => false,
    onSome: (key) => Redacted.value(key).trim().length > 0,
  }),
).pipe(Effect.orElseSucceed(() => false));

export const cloudSandboxEntries: Effect.Effect<readonly SandboxProviderEntry[]> = Effect.map(
  instaboxConfigured,
  (hasInstabox) =>
    hasInstabox
      ? [VERCEL_SANDBOX_ENTRY, SAIL_SANDBOX_ENTRY, INSTABOX_SANDBOX_ENTRY]
      : [VERCEL_SANDBOX_ENTRY, SAIL_SANDBOX_ENTRY],
);
