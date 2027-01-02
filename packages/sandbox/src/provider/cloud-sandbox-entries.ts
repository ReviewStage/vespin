import { instabox } from "@computesdk/instabox";
import { sail } from "@computesdk/sail";
import { vercel } from "@computesdk/vercel";
import { DEVICE_ARCH, SANDBOX_PROVIDER, SANDBOX_VCPUS } from "@repo/wire";
import { Drive, DriveAPIError } from "@vercel/sandbox";
import type { CreateInstanceOptions, Provider } from "computesdk";
import { Config, Duration, Effect, Option, Redacted, Schema } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import type { SandboxProviderEntry } from "../registry.js";
import { SANDBOX_IDS, SANDBOX_PORT_AUTH, SANDBOX_ROUTED_PORT } from "../vocabulary.js";
import { instaboxProvider } from "./instabox-provider.js";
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
import { type VercelProviderConfig, vercelProvider } from "./vercel-provider.js";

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
  pausedSavedAfter: Duration.minutes(30),
  open: instaboxOpened,
  ids: SANDBOX_IDS.OPAQUE,
  vcpus: SANDBOX_VCPUS.FOUR,
  vcpusOf: instaboxVcpusOf,
  endsByOf: instaboxEndsByOf,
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

export const NATIVE_PERCENT_CONFIG = {
  VERCEL: "SANDBOX_NATIVE_VERCEL_PERCENT",
  INSTABOX: "SANDBOX_NATIVE_INSTABOX_PERCENT",
} as const;

const PercentSchema = Schema.NumberFromString.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 0, maximum: 100 }),
);

const nativePercent = (name: string) =>
  Config.schema(PercentSchema, name).pipe(Config.withDefault(0));

const named = (name: string) =>
  Config.option(Config.Redacted(name)).pipe(
    Effect.map(Option.filter((value) => Redacted.value(value).trim().length > 0)),
  );

const vercelAccess: Effect.Effect<VercelProviderConfig, Config.ConfigError> = Effect.gen(
  function* () {
    const token = yield* named("VERCEL_TOKEN");
    const teamId = yield* named("VERCEL_TEAM_ID");
    const projectId = yield* named("VERCEL_PROJECT_ID");

    return Option.match(Option.all({ token, teamId, projectId }), {
      onNone: () => ({}),
      onSome: (held) => ({
        credentials: {
          token: held.token,
          teamId: Redacted.value(held.teamId),
          projectId: Redacted.value(held.projectId),
        },
      }),
    });
  },
);

export const cloudSandboxEntries: Effect.Effect<
  readonly SandboxProviderEntry[],
  Config.ConfigError
> = Effect.gen(function* () {
  const vercelConfig = yield* vercelAccess;
  const client = yield* HttpClient.HttpClient;
  const instaboxKey = yield* named("INSTABOX_API_KEY");

  const vercelEntry: SandboxProviderEntry = {
    ...VERCEL_SANDBOX_ENTRY,
    native: {
      percent: yield* nativePercent(NATIVE_PERCENT_CONFIG.VERCEL),
      open: () => vercelProvider(vercelConfig),
    },
  };

  if (Option.isNone(instaboxKey)) return [vercelEntry, SAIL_SANDBOX_ENTRY];

  const instaboxEntry: SandboxProviderEntry = {
    ...INSTABOX_SANDBOX_ENTRY,
    native: {
      percent: yield* nativePercent(NATIVE_PERCENT_CONFIG.INSTABOX),
      open: (lifetime) => instaboxProvider({ apiKey: instaboxKey.value, client, lifetime }),
    },
  };

  return [vercelEntry, SAIL_SANDBOX_ENTRY, instaboxEntry];
}).pipe(Effect.provide(FetchHttpClient.layer));
