import {
  DEFAULT_SANDBOX_PROVIDER,
  type DeviceArch,
  type SandboxProviderKey,
  type SandboxVcpus,
} from "@repo/wire";
import type { Provider } from "computesdk";
import {
  Cache,
  Config,
  Context,
  Duration,
  Effect,
  Layer,
  Schema,
  SchemaTransformation,
} from "effect";
import {
  type ComputeSandboxConfig,
  capabilitiesOf,
  computeSandbox,
  type SandboxFileBytes,
  type SandboxSessionReader,
  type SandboxSnapshotExpiry,
  type SandboxVcpusReader,
  type SandboxVolumeReader,
  type SnapshotCreatedReader,
  type SnapshotProgressReader,
  type SnapshotSourceReader,
} from "./compute-sandbox.js";
import type { NativeCommands } from "./native-commands.js";
import type { SandboxService } from "./sandbox.js";
import { SHELL_TIER_COMMANDS } from "./shell-tier-commands.js";
import {
  PUT_AWAY,
  type PutAway,
  SANDBOX_CAPABILITY,
  type SandboxCapability,
  type SandboxIds,
  type SandboxPortAuth,
  SandboxUnavailable,
  SandboxUnsupported,
} from "./vocabulary.js";

export const SANDBOX_PLACEMENT = {
  CLOUD: "cloud",
  DEVICE: "device",
} as const;

export interface CloudPlacement {
  readonly kind: typeof SANDBOX_PLACEMENT.CLOUD;
  readonly provider: SandboxProviderKey;
  readonly organizationId: string;
}

export interface DevicePlacement {
  readonly kind: typeof SANDBOX_PLACEMENT.DEVICE;
  readonly provider: SandboxProviderKey;
  readonly userId: string;
  readonly deviceId: string;
}

export type SandboxPlacement = CloudPlacement | DevicePlacement;

export interface SandboxProviderDeclared {
  readonly ports: readonly number[];
  readonly portAuth: SandboxPortAuth;
  readonly billed: boolean;
}

interface SandboxEntryTerms {
  readonly key: SandboxProviderKey;
  readonly declared: SandboxProviderDeclared;
  readonly arch: (placement: SandboxPlacement) => DeviceArch;
  readonly cloudPlaceable: boolean;
  readonly putAway?: PutAway;
  readonly snapshotExpiry: SandboxSnapshotExpiry | undefined;
  readonly volumeStands?: SandboxVolumeReader;
}

export interface SandboxProviderEntry extends SandboxEntryTerms {
  readonly open: (placement: SandboxPlacement) => Provider;
  readonly ids: SandboxIds;
  readonly vcpus: SandboxVcpus;
  readonly files: SandboxFileBytes;
  readonly commands?: NativeCommands;
  readonly sessionOf?: SandboxSessionReader;
  readonly sessionStartedAt?: ComputeSandboxConfig["sessionStartedAt"];
  readonly snapshotCreated?: SnapshotCreatedReader;
  readonly snapshotSourceOf?: SnapshotSourceReader;
  readonly snapshotProgressOf?: SnapshotProgressReader;
  readonly vcpusOf?: SandboxVcpusReader;
}

export interface SandboxServiceEntry extends SandboxEntryTerms {
  readonly service: SandboxService;
}

export type SandboxRegistryEntry = SandboxProviderEntry | SandboxServiceEntry;

export interface SandboxRegistryService {
  readonly deploymentDefault: SandboxProviderKey;
  readonly namespace: string;
  readonly cloudProviders: readonly SandboxProviderKey[];
  readonly entry: (provider: SandboxProviderKey) => SandboxRegistryEntry | undefined;
  readonly cloud: (
    provider: SandboxProviderKey,
  ) => Effect.Effect<SandboxService, SandboxUnavailable>;
  readonly open: (placement: SandboxPlacement) => Effect.Effect<SandboxService, SandboxUnavailable>;
}

export class SandboxRegistry extends Context.Service<SandboxRegistry, SandboxRegistryService>()(
  "@repo/sandbox/SandboxRegistry",
) {}

export interface SandboxLifetimeCap {
  readonly lifetime: Duration.Duration;
  readonly snapshotExpiry: Duration.Duration;
}

export interface SandboxRegistryOptions {
  readonly deploymentDefault: SandboxProviderKey;
  readonly unextendedCap: Duration.Duration;
  readonly cap?: SandboxLifetimeCap | undefined;
}

export type SandboxRegistryLayerOptions = Omit<SandboxRegistryOptions, "deploymentDefault">;

const DEPLOYMENT_PROVIDER_CONFIG = "SANDBOX_PROVIDER";

const DEVICE_SANDBOXES = {
  CAPACITY: 1024,
  KEPT_FOR: Duration.hours(1),
} as const;

function unregistered(provider: SandboxProviderKey): SandboxUnavailable {
  return new SandboxUnavailable({
    retryable: false,
    detail: `this deployment runs no ${provider} sandboxes`,
  });
}

function deviceOnly(provider: SandboxProviderKey): SandboxUnavailable {
  return new SandboxUnavailable({
    retryable: false,
    detail: `${provider} sandboxes run only on a device`,
  });
}

function cappedLifetime(
  lifetime: Duration.Duration,
  cap: SandboxLifetimeCap | undefined,
): Duration.Duration {
  return cap === undefined ? lifetime : Duration.min(lifetime, cap.lifetime);
}

function cappedSnapshotExpiry(
  expiry: SandboxSnapshotExpiry | undefined,
  cap: SandboxLifetimeCap | undefined,
): SandboxSnapshotExpiry | undefined {
  if (expiry === undefined || cap === undefined) return expiry;

  return { ...expiry, after: Duration.min(expiry.after, cap.snapshotExpiry) };
}

function openedOver(
  entry: SandboxRegistryEntry,
  placement: SandboxPlacement,
  options: SandboxRegistryOptions,
): SandboxService {
  if ("service" in entry) return entry.service;

  return computeSandbox(entry.open(placement), {
    name: entry.key,
    lifetime: cappedLifetime(options.unextendedCap, options.cap),
    lifetimeCap: options.cap?.lifetime,
    ids: entry.ids,
    vcpus: entry.vcpus,
    sessionOf: entry.sessionOf,
    sessionStartedAt: entry.sessionStartedAt,
    snapshotCreated: entry.snapshotCreated,
    vcpusOf: entry.vcpusOf,
    files: entry.files,
    commands: entry.commands,
    snapshotSourceOf: entry.snapshotSourceOf,
    snapshotProgressOf: entry.snapshotProgressOf,
    putAway: entry.putAway,
    portAuth: entry.declared.portAuth,
    snapshotExpiry: cappedSnapshotExpiry(entry.snapshotExpiry, options.cap),
    volumeStands: entry.volumeStands,
  });
}

export const sandboxRegistry = Effect.fnUntraced(function* (
  entries: readonly SandboxRegistryEntry[],
  options: SandboxRegistryOptions,
) {
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));
  const clouds = new Map<SandboxProviderKey, SandboxService>();

  const devices = yield* Cache.make({
    capacity: DEVICE_SANDBOXES.CAPACITY,
    timeToLive: DEVICE_SANDBOXES.KEPT_FOR,
    lookup: ({ entry, placement }: { entry: SandboxRegistryEntry; placement: DevicePlacement }) =>
      Effect.sync(() => openedOver(entry, placement, options)),
  });

  const entryOf = (provider: SandboxProviderKey) =>
    Effect.suspend(() => {
      const entry = byKey.get(provider);

      return entry === undefined ? Effect.fail(unregistered(provider)) : Effect.succeed(entry);
    });

  const cloudOf = (entry: SandboxRegistryEntry, placement: CloudPlacement) => {
    const standing = clouds.get(entry.key);

    if (standing !== undefined) return standing;
    const made = openedOver(entry, placement, options);
    clouds.set(entry.key, made);

    return made;
  };

  const open = (placement: SandboxPlacement) =>
    Effect.flatMap(entryOf(placement.provider), (entry) => {
      if (placement.kind === SANDBOX_PLACEMENT.DEVICE) {
        return Cache.get(devices, { entry, placement });
      }

      return entry.cloudPlaceable
        ? Effect.sync(() => cloudOf(entry, placement))
        : Effect.fail(deviceOnly(entry.key));
    });

  return {
    deploymentDefault: options.deploymentDefault,
    namespace: "",
    cloudProviders: entries.flatMap((entry) => (entry.cloudPlaceable ? [entry.key] : [])),
    entry: (provider) => byKey.get(provider),
    cloud: (provider) => open({ kind: SANDBOX_PLACEMENT.CLOUD, provider, organizationId: "" }),
    open,
  } satisfies SandboxRegistryService;
});

export function guardedSandboxRegistry(
  registry: SandboxRegistryService,
  namespace: string,
  guarded: (sandbox: SandboxService) => SandboxService,
): SandboxRegistryService {
  const guardedOf = (provider: SandboxProviderKey) => (sandbox: SandboxService) => {
    const entry = registry.entry(provider);

    return entry !== undefined && "service" in entry ? sandbox : guarded(sandbox);
  };

  return {
    ...registry,
    namespace,
    cloud: (provider) => Effect.map(registry.cloud(provider), guardedOf(provider)),
    open: (placement) => Effect.map(registry.open(placement), guardedOf(placement.provider)),
  };
}

function probedPlacement(entry: SandboxProviderEntry): SandboxPlacement {
  return entry.cloudPlaceable
    ? { kind: SANDBOX_PLACEMENT.CLOUD, provider: entry.key, organizationId: "" }
    : {
        kind: SANDBOX_PLACEMENT.DEVICE,
        provider: entry.key,
        userId: "",
        deviceId: "",
      };
}

const PREFERENCE_NEEDS = {
  [PUT_AWAY.SNAPSHOT]: SANDBOX_CAPABILITY.SNAPSHOT,
  [PUT_AWAY.PAUSE]: SANDBOX_CAPABILITY.PAUSE,
} as const satisfies Record<PutAway, SandboxCapability>;

function preferenceRefused(entry: SandboxProviderEntry): SandboxUnsupported | undefined {
  if (entry.putAway === undefined) return undefined;
  const capability = PREFERENCE_NEEDS[entry.putAway];

  return capabilitiesOf(
    entry.open(probedPlacement(entry)),
    (entry.commands ?? SHELL_TIER_COMMANDS).stdin,
  )[capability]
    ? undefined
    : new SandboxUnsupported({ capability, provider: entry.key });
}

export function putAwayChecked(
  entries: readonly SandboxRegistryEntry[],
): Effect.Effect<readonly SandboxRegistryEntry[], SandboxUnsupported> {
  const refused = entries
    .map((entry) => ("service" in entry ? undefined : preferenceRefused(entry)))
    .find((each) => each !== undefined);

  return refused === undefined ? Effect.succeed(entries) : Effect.fail(refused);
}

function deploymentProviderConfig(
  entries: readonly SandboxRegistryEntry[],
): Config.Config<SandboxProviderKey> {
  const placeable = entries.flatMap((entry) => (entry.cloudPlaceable ? [entry.key] : []));

  return Config.schema(
    Schema.Trim.pipe(
      Schema.decodeTo(Schema.Literals(placeable), SchemaTransformation.passthroughSupertype()),
    ),
    DEPLOYMENT_PROVIDER_CONFIG,
  ).pipe(Config.withDefault(DEFAULT_SANDBOX_PROVIDER));
}

export function sandboxRegistryLayer<E, R>(
  entries: Effect.Effect<readonly SandboxRegistryEntry[], E, R>,
  options: SandboxRegistryLayerOptions,
): Layer.Layer<SandboxRegistry, E | SandboxUnsupported | Config.ConfigError, R> {
  return Layer.effect(
    SandboxRegistry,
    Effect.gen(function* () {
      const built = yield* Effect.flatMap(entries, putAwayChecked);
      const deploymentDefault = yield* deploymentProviderConfig(built);

      return yield* sandboxRegistry(built, { ...options, deploymentDefault });
    }),
  );
}
